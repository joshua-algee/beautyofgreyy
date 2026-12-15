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

add_filter( 'upload_mimes', fn() => BOG_UPLOAD_TYPES, 99 );
add_filter( 'wp_handle_upload_prefilter', 'bog_sanitize_upload' );
add_filter( 'wp_handle_sideload_prefilter', 'bog_sanitize_upload' );

// Resized copies are made from the already-cleaned original, so WordPress's
// own stripping is redundant, and with ImageMagick 7 it also drops the PNG
// colour profile. Copies inherit exactly what the clean original has.
add_filter( 'image_strip_meta', '__return_false' );

function bog_sanitize_upload( array $file ): array {
	if ( ! empty( $file['error'] ) ) {
		return $file;
	}
	$check = wp_check_filetype_and_ext( $file['tmp_name'], $file['name'] );
	if ( ! in_array( $check['type'] ?? '', BOG_UPLOAD_TYPES, true ) ) {
		$file['error'] = 'Only photos can be uploaded (JPEG, PNG or WebP).';
		return $file;
	}
	if ( ! extension_loaded( 'imagick' ) ) {
		// Fail closed: never publish a file that could not be cleaned.
		$file['error'] = 'Uploads are paused: the server cannot remove private camera data (the Imagick PHP extension is missing).';
		return $file;
	}
	try {
		bog_strip_metadata( $file['tmp_name'] );
		clearstatcache( true, $file['tmp_name'] );
		$file['size'] = filesize( $file['tmp_name'] );
	} catch ( Throwable $e ) {
		$file['error'] = 'This photo could not be read. Export it again as a JPEG and try once more.';
	}
	return $file;
}

/**
 * Applies the EXIF orientation to the pixels, then removes EXIF (incl. GPS),
 * IPTC, XMP and comments. Keeps only the ICC colour profile.
 */
function bog_strip_metadata( string $path ): void {
	$im = new Imagick( $path );
	if ( $im->getNumberImages() > 1 ) {
		throw new RuntimeException( 'Animated or multi-page images are not supported.' );
	}
	$format = strtoupper( $im->getImageFormat() );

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
	$im->clear();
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
		$source = new Imagick( $original );
		$icc    = $source->getImageProfiles( 'icc', true )['icc'] ?? null;
		$source->clear();
		if ( ! $icc ) {
			return $meta;
		}
		$dir = dirname( (string) get_attached_file( $id ) );
		foreach ( $meta['sizes'] as $size ) {
			$path = $dir . '/' . $size['file'];
			if ( is_file( $path ) ) {
				$copy = new Imagick( $path );
				$copy->profileImage( 'icc', $icc );
				$copy->setOption( 'png:exclude-chunks', 'EXIF,date,tEXt,iTXt' );
				$copy->writeImage( 'PNG:' . $path );
				$copy->clear();
			}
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
