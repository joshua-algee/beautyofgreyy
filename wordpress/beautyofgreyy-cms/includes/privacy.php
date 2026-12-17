<?php
/**
 * Upload privacy. Camera files carry GPS coordinates, serial numbers and owner
 * names, and WordPress serves the original upload at a public URL. So every
 * upload is cleaned while it is still a temporary file, before WordPress moves
 * it into the public uploads folder and makes resized copies from it.
 */

defined( 'ABSPATH' ) || exit;

const BOG_UPLOAD_TYPES = array(
	'jpg|jpeg|jpe' => 'image/jpeg',
	'png'          => 'image/png',
	'webp'         => 'image/webp',
);

// Decoder to force for each accepted type, so ImageMagick never guesses from
// the file's own bytes (it would otherwise also open SVG, MVG, PostScript...).
const BOG_CODERS = array(
	'image/jpeg' => 'JPEG',
	'image/png'  => 'PNG',
	'image/webp' => 'WEBP',
);

// Limits that fit professional cameras (a 100 MP medium-format body is about
// 11,700 x 8,700) and stitched panoramas, but not decompression bombs. They
// match what the site build accepts (config/cms.js, config/cms-media.js), so an
// upload that is accepted here can never fail the build later.
const BOG_MAX_SIDE   = 20000;
const BOG_MAX_PIXELS = 110000000;
const BOG_MAX_BYTES  = 50 * 1024 * 1024;

add_filter( 'upload_mimes', fn() => BOG_UPLOAD_TYPES, 99 );
add_filter( 'wp_handle_upload_prefilter', 'bog_sanitize_upload' );
add_filter( 'wp_handle_sideload_prefilter', 'bog_sanitize_upload' );

// Resized copies are made from the already-cleaned original, so WordPress's
// own stripping is redundant, and with ImageMagick 7 it also drops the PNG
// colour profile. Copies inherit exactly what the clean original has.
add_filter( 'image_strip_meta', '__return_false' );

/*
 * Processing time. WordPress resizes every upload inside the request, and each
 * resize decodes and filters the full-size photo: measured at 60 MP, about 10 s
 * for the "-scaled" copy and 2 s for each of the six default sizes, 28 s in all
 * against PHP's 30 s limit (a 100 MP photo, the documented maximum, took
 * longer). The site only ever uses the cleaned original (bog_photo()), and
 * WordPress's own front end is not served, so make only what the Media Library
 * and editor show, and no 2560 px "-scaled" duplicate. A 60 MP upload then
 * takes well under 10 s.
 */
const BOG_IMAGE_SIZES = array( 'thumbnail', 'medium', 'large' );

add_filter( 'big_image_size_threshold', '__return_false' );
add_filter(
	'intermediate_image_sizes_advanced',
	fn( $sizes ) => array_intersect_key( (array) $sizes, array_flip( BOG_IMAGE_SIZES ) )
);

/** Refuses an upload and removes its temporary file. */
function bog_reject_upload( array $file, string $message ): array {
	if ( ! empty( $file['tmp_name'] ) && is_file( $file['tmp_name'] ) ) {
		@unlink( $file['tmp_name'] ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	}
	$file['error'] = $message;
	return $file;
}

/**
 * What the file really is, from its own header bytes: [ mime, width, height ],
 * or null if it is not a JPEG, PNG or WebP. Independent of the file name, the
 * browser's type and PHP's fileinfo extension. Reads the header only.
 */
function bog_sniff_image( string $path ): ?array {
	$info = @getimagesize( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	if ( ! is_array( $info ) || empty( $info['mime'] ) || ! in_array( $info['mime'], BOG_UPLOAD_TYPES, true ) ) {
		return null;
	}
	return array( $info['mime'], (int) $info[0], (int) $info[1] );
}

function bog_sanitize_upload( array $file ): array {
	if ( ! empty( $file['error'] ) ) {
		return $file;
	}
	$not_photo = 'Only photos can be uploaded (JPEG, PNG or WebP).';
	$check     = wp_check_filetype_and_ext( $file['tmp_name'], $file['name'] );
	if ( ! in_array( $check['type'] ?? '', BOG_UPLOAD_TYPES, true ) ) {
		return bog_reject_upload( $file, $not_photo );
	}
	$sniffed = bog_sniff_image( $file['tmp_name'] );
	if ( ! $sniffed || $sniffed[0] !== $check['type'] ) {
		return bog_reject_upload( $file, $not_photo );
	}
	[ $mime, $width, $height ] = $sniffed;
	if ( $width < 1 || $height < 1 || max( $width, $height ) > BOG_MAX_SIDE || $width * $height > BOG_MAX_PIXELS ) {
		return bog_reject_upload( $file, 'This photo is too large to process (limit: 20,000 pixels on the longest side and 110 megapixels). Export a smaller copy and try again.' );
	}
	if ( ! extension_loaded( 'imagick' ) ) {
		// Fail closed: never publish a file that could not be cleaned.
		return bog_reject_upload( $file, 'Uploads are paused: the server cannot remove private camera data (the Imagick PHP extension is missing).' );
	}
	try {
		$started = bog_cpu_seconds();
		bog_strip_metadata( $file['tmp_name'], $mime );
		if ( ! bog_fits_time_limit( bog_cpu_seconds() - $started ) ) {
			// Refuse now, with a message, instead of being killed halfway through
			// the resizing (an HTML "critical error" and a half-made library item).
			return bog_reject_upload( $file, 'This photo is too large for this server to finish processing within its time limit. Export a smaller copy and try again.' );
		}
		clearstatcache( true, $file['tmp_name'] );
		$file['size'] = filesize( $file['tmp_name'] );
		if ( $file['size'] > BOG_MAX_BYTES ) {
			return bog_reject_upload( $file, 'This photo is too large to process (limit: 50 MB after cleaning). Export a smaller copy and try again.' );
		}
	} catch ( Throwable $e ) {
		return bog_reject_upload( $file, 'This photo could not be read. Export it again as a JPEG and try once more.' );
	}
	return $file;
}

/** CPU seconds this process has used so far (wall clock if the host hides it). */
function bog_cpu_seconds(): float {
	$u = function_exists( 'getrusage' ) ? getrusage() : false;
	if ( ! $u ) {
		return microtime( true );
	}
	return $u['ru_utime.tv_sec'] + $u['ru_utime.tv_usec'] / 1e6 + $u['ru_stime.tv_sec'] + $u['ru_stime.tv_usec'] / 1e6;
}

/**
 * Whether the work still ahead fits PHP's time limit, judged from how long
 * cleaning this very photo took on this very server. The resizing WordPress does
 * next costs 2.8 to 4.4 times the cleaning (60 MP, any content, measured), so
 * 1 + 6 cleaning-times leaves margin. `$limit` 0 means PHP has no limit.
 */
function bog_fits_time_limit( float $clean_seconds, ?int $limit = null ): bool {
	// Compared in the unit PHP enforces: on Linux max_execution_time counts CPU
	// time across all threads, so callers pass CPU seconds (bog_cpu_seconds()).
	$limit ??= (int) ini_get( 'max_execution_time' );
	return $limit <= 0 || $clean_seconds * 7 <= $limit;
}

/**
 * Caps ImageMagick's memory and disk. (No time limit: ImageMagick 7 starts that
 * timer once per process, which would break later edits in a long-lived worker;
 * PHP's max_execution_time bounds a request.) Limits are per process and can
 * only be lowered below the server's policy.xml, never raised.
 */
function bog_limit_imagick(): void {
	Imagick::setResourceLimit( Imagick::RESOURCETYPE_MEMORY, 512 * 1024 * 1024 );
	Imagick::setResourceLimit( Imagick::RESOURCETYPE_MAP, 1024 * 1024 * 1024 );
	Imagick::setResourceLimit( Imagick::RESOURCETYPE_DISK, 4 * 1024 * 1024 * 1024 );
}

/**
 * Applies the EXIF orientation to the pixels, then removes EXIF (incl. GPS),
 * IPTC, XMP and comments. Keeps only the ICC colour profile.
 */
function bog_strip_metadata( string $path, string $mime ): void {
	bog_limit_imagick();
	$im = new Imagick();
	try {
		// Explicit coder: the decoder is the one for the validated type, never
		// whatever the file's bytes claim to be.
		$im->readImage( BOG_CODERS[ $mime ] . ':' . $path );
		bog_apply_clean( $im, $path, BOG_CODERS[ $mime ] );
	} finally {
		$im->clear();
	}
}

function bog_apply_clean( Imagick $im, string $path, string $format ): void {
	if ( $im->getNumberImages() > 1 ) {
		throw new RuntimeException( 'Animated or multi-page images are not supported.' );
	}
	if ( strtoupper( $im->getImageFormat() ) !== $format ) {
		throw new RuntimeException( 'The file is not the format it claims to be.' );
	}

	switch ( $im->getImageOrientation() ) {
		case Imagick::ORIENTATION_TOPRIGHT:
			$im->flopImage();
			break;
		case Imagick::ORIENTATION_BOTTOMRIGHT:
			$im->rotateImage( '#000', 180 );
			break;
		case Imagick::ORIENTATION_BOTTOMLEFT:
			$im->flipImage();
			break;
		case Imagick::ORIENTATION_LEFTTOP:
			$im->transposeImage();
			break;
		case Imagick::ORIENTATION_RIGHTTOP:
			$im->rotateImage( '#000', 90 );
			break;
		case Imagick::ORIENTATION_RIGHTBOTTOM:
			$im->transverseImage();
			break;
		case Imagick::ORIENTATION_LEFTBOTTOM:
			$im->rotateImage( '#000', -90 );
			break;
	}
	$im->setImageOrientation( Imagick::ORIENTATION_TOPLEFT );

	// Not stripImage(): ImageMagick 7 then refuses to re-attach the ICC profile.
	// Remove every embedded profile except ICC, then every parsed property
	// (ImageMagick copies EXIF fields into properties, and the PNG writer would
	// save them back as text chunks).
	foreach ( array_keys( $im->getImageProfiles( '*', true ) ) as $name ) {
		if ( ! in_array( strtolower( (string) $name ), array( 'icc', 'icm' ), true ) ) {
			$im->removeImageProfile( (string) $name );
		}
	}
	foreach ( array_keys( $im->getImageProperties( '*', true ) ) as $property ) {
		$im->deleteImageProperty( (string) $property );
	}
	$quality = (int) $im->getImageCompressionQuality();
	if ( 'JPEG' === $format || 'WEBP' === $format ) {
		// Re-encoding is unavoidable; keep it visually lossless.
		$im->setImageCompressionQuality( max( 92, min( 100, $quality ?: 92 ) ) );
	}
	if ( 'PNG' === $format ) {
		// Not zTXt: excluding it also drops the iCCP colour profile.
		$im->setOption( 'png:exclude-chunks', 'EXIF,date,tEXt,iTXt' );
	}
	$im->writeImage( $format . ':' . $path );
}

/**
 * WordPress writes PNG copies with every optional chunk excluded, which drops
 * the colour profile. Re-attach the clean original's ICC profile to each copy.
 */
add_filter(
	'wp_generate_attachment_metadata',
	function ( $meta, $id ) {
		if ( 'image/png' !== get_post_mime_type( $id ) || empty( $meta['sizes'] ) || ! extension_loaded( 'imagick' ) ) {
			return $meta;
		}
		$original = wp_get_original_image_path( $id );
		if ( ! $original ) {
			return $meta;
		}
		try {
			bog_limit_imagick();
			$source = new Imagick();
			try {
				$source->readImage( 'PNG:' . $original );
				$icc = $source->getImageProfiles( 'icc', true )['icc'] ?? null;
			} finally {
				$source->clear();
			}
			if ( ! $icc ) {
				return $meta;
			}
			$dir = dirname( (string) get_attached_file( $id ) );
			foreach ( $meta['sizes'] as $size ) {
				$path = $dir . '/' . $size['file'];
				if ( ! is_file( $path ) ) {
					continue;
				}
				$copy = new Imagick();
				try {
					$copy->readImage( 'PNG:' . $path );
					$copy->profileImage( 'icc', $icc );
					$copy->setOption( 'png:exclude-chunks', 'EXIF,date,tEXt,iTXt' );
					$copy->writeImage( 'PNG:' . $path );
				} finally {
					$copy->clear();
				}
			}
		} catch ( Throwable $e ) {
			// The upload is already clean; a copy only loses its colour profile.
			return $meta;
		}
		return $meta;
	},
	10,
	2
);

/** Camera details (model, lens, timestamps) are never republished by the API. */
add_filter(
	'rest_prepare_attachment',
	function ( $response ) {
		$data = $response->get_data();
		if ( isset( $data['media_details']['image_meta'] ) ) {
			unset( $data['media_details']['image_meta'] );
			$response->set_data( $data );
		}
		return $response;
	}
);
