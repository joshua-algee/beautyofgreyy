<?php
/**
 * Content model: six fixed portfolio galleries and four fixed page-photo
 * slots, their public REST fields, and the alt-text rule.
 */

defined( 'ABSPATH' ) || exit;

const BOG_GALLERIES = array(
	'portraits'  => 'Portraits',
	'couples'    => 'Couples',
	'lifestyle'  => 'Lifestyle',
	'graduation' => 'Graduation',
	'creative'   => 'Creative',
	'events'     => 'Events',
);

const BOG_SLOTS = array(
	'hero'               => array( 'Homepage hero', 'The large photo beside the headline at the top of the homepage. A tall (portrait) photo works best, about 4:5.' ),
	'about'              => array( 'About portrait', 'Your portrait on the About page and in the homepage introduction. Tall (portrait), about 4:5. Give it alt text, for example "Miranda smiling, holding her camera".' ),
	'portrait-service'   => array( 'Portrait sessions photo', 'The large photo in the homepage sessions section, beside the portrait pricing link. Wide (landscape), about 5:4.' ),
	'commercial-service' => array( 'Commercial photo', 'Not shown on the website while commercial photography is switched off. Keep it for later: it returns to the homepage when commercial work does. Wide (landscape), about 5:4.' ),
);

const BOG_EMPTY_GALLERY = '<!-- wp:gallery {"linkTo":"none"} -->' . "\n" .
	'<figure class="wp-block-gallery has-nested-images columns-default is-cropped"></figure>' . "\n" .
	'<!-- /wp:gallery -->';

add_action( 'init', 'bog_register_types' );

function bog_register_types(): void {
	$common = array(
		'public'          => false,
		'show_ui'         => true,
		'show_in_menu'    => true,
		'show_in_rest'    => true,
		'capability_type' => array( 'bog_section', 'bog_sections' ),
		'map_meta_cap'    => true,
		// The entries are fixed: nobody (not even an admin) creates or deletes them.
		'capabilities'    => array( 'create_posts' => 'do_not_allow' ),
	);

	register_post_type(
		'bog_gallery',
		$common + array(
			'labels'        => array(
				'name'                  => 'Portfolio galleries',
				'singular_name'         => 'Portfolio gallery',
				'menu_name'             => 'Portfolio galleries',
				'all_items'             => 'All galleries',
				'edit_item'             => 'Edit gallery',
				'featured_image'        => 'Cover photo',
				'set_featured_image'    => 'Choose cover photo',
				'remove_featured_image' => 'Remove cover photo',
				'use_featured_image'    => 'Use as cover photo',
			),
			'rest_base'     => 'bog-galleries',
			'menu_icon'     => 'dashicons-format-gallery',
			'menu_position' => 5,
			'supports'      => array( 'title', 'editor', 'thumbnail' ),
			'template'      => array( array( 'core/gallery', array( 'linkTo' => 'none' ) ) ),
		)
	);

	register_post_type(
		'bog_slot',
		$common + array(
			'labels'        => array(
				'name'                  => 'Page photos',
				'singular_name'         => 'Page photo',
				'menu_name'             => 'Page photos',
				'all_items'             => 'All page photos',
				'edit_item'             => 'Change page photo',
				'featured_image'        => 'Photo',
				'set_featured_image'    => 'Choose photo',
				'remove_featured_image' => 'Remove photo',
				'use_featured_image'    => 'Use this photo',
			),
			'rest_base'     => 'bog-slots',
			'menu_icon'     => 'dashicons-format-image',
			'menu_position' => 6,
			'supports'      => array( 'thumbnail' ),
		)
	);
}

/**
 * Titles are shown so the editor reads "Couples", not "No title", but the
 * names are fixed (the website's own labels): any edit is reset on save.
 */
add_filter(
	'wp_insert_post_data',
	function ( $data, $postarr ) {
		// Slugs are the keys the website uses: an existing entry keeps its own.
		if ( in_array( $data['post_type'], array( 'bog_gallery', 'bog_slot' ), true ) && ! empty( $postarr['ID'] ) ) {
			$data['post_name'] = get_post_field( 'post_name', (int) $postarr['ID'], 'raw' );
		}
		$fixed = 'bog_gallery' === $data['post_type'] ? ( BOG_GALLERIES[ $data['post_name'] ] ?? null )
			: ( 'bog_slot' === $data['post_type'] ? ( BOG_SLOTS[ $data['post_name'] ][0] ?? null ) : null );
		if ( $fixed ) {
			$data['post_title'] = $fixed;
		}
		return $data;
	},
	10,
	2
);

/**
 * The post-type template only applies to new posts, so a gallery whose
 * content was emptied would open blank. Give the editor an empty Gallery
 * block whenever the content has none.
 */
add_filter(
	'rest_prepare_bog_gallery',
	function ( $response, $post, $request ) {
		if ( 'edit' !== $request['context'] || has_block( 'core/gallery', $post ) ) {
			return $response;
		}
		$data = $response->get_data();
		if ( isset( $data['content']['raw'] ) ) {
			$data['content']['raw'] = BOG_EMPTY_GALLERY . $data['content']['raw'];
			$response->set_data( $data );
		}
		return $response;
	},
	10,
	3
);

/** Galleries only offer the blocks the site renders. */
add_filter(
	'allowed_block_types_all',
	function ( $allowed, $context ) {
		if ( ! empty( $context->post ) && 'bog_gallery' === $context->post->post_type ) {
			return array( 'core/gallery', 'core/image' );
		}
		return $allowed;
	},
	10,
	2
);

/** Creates the fixed entries and syncs role capabilities. Idempotent. */
function bog_install(): void {
	bog_register_types();
	bog_sync_roles();
	foreach ( BOG_GALLERIES as $slug => $label ) {
		bog_ensure_entry( 'bog_gallery', $slug, $label, BOG_EMPTY_GALLERY );
	}
	foreach ( BOG_SLOTS as $slug => $slot ) {
		bog_ensure_entry( 'bog_slot', $slug, $slot[0], '' );
	}
	bog_protect_uploads_dir();
	bog_publish_detect(); // the starting point later changes are compared with
	update_option( 'bog_cms_version', BOG_CMS_VERSION );
}

add_action(
	'init',
	function () {
		if ( get_option( 'bog_cms_version' ) !== BOG_CMS_VERSION ) {
			bog_install();
		}
	},
	20
);

function bog_ensure_entry( string $type, string $slug, string $title, string $content ): void {
	if ( bog_entry_id( $type, $slug ) ) {
		return;
	}
	wp_insert_post(
		array(
			'post_type'    => $type,
			'post_name'    => $slug,
			'post_title'   => $title,
			'post_content' => $content,
			'post_status'  => 'publish',
		)
	);
}

function bog_entry_id( string $type, string $slug ): int {
	$ids = get_posts(
		array(
			'post_type'   => $type,
			'name'        => $slug,
			'post_status' => 'any',
			'numberposts' => 1,
			'fields'      => 'ids',
		)
	);
	return $ids ? (int) $ids[0] : 0;
}

/** Text without markup or runs of whitespace. */
function bog_plain( string $s ): string {
	$s = html_entity_decode( wp_strip_all_tags( $s ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	return trim( preg_replace( '/\s+/u', ' ', $s ) );
}

/**
 * Image blocks in document order (inside galleries or on their own), with the
 * alt text and caption typed in the block.
 *
 * @return array<int, array{id:int, alt:string, caption:string}>
 */
function bog_gallery_items( string $content ): array {
	$items = array();
	$walk  = function ( array $blocks ) use ( &$walk, &$items ) {
		foreach ( $blocks as $block ) {
			if ( 'core/image' === $block['blockName'] && ! empty( $block['attrs']['id'] ) ) {
				$html = (string) ( $block['innerHTML'] ?? '' );
				$tags = new WP_HTML_Tag_Processor( $html );
				$alt  = $tags->next_tag( 'img' ) ? (string) $tags->get_attribute( 'alt' ) : '';
				$cap  = preg_match( '#<figcaption[^>]*>(.*?)</figcaption>#is', $html, $m ) ? $m[1] : '';
				$items[] = array(
					'id'      => (int) $block['attrs']['id'],
					'alt'     => bog_plain( $alt ),
					'caption' => bog_plain( $cap ),
				);
			}
			if ( ! empty( $block['innerBlocks'] ) ) {
				$walk( $block['innerBlocks'] );
			}
		}
	};
	$walk( parse_blocks( $content ) );
	return $items;
}

/** Size and SHA-256 of the original file, cached until the file changes. */
function bog_file_info( int $id, string $path ): ?array {
	clearstatcache( true, $path );
	$key    = filesize( $path ) . ':' . filemtime( $path );
	$cached = get_post_meta( $id, '_bog_file_info', true );
	if ( is_array( $cached ) && ( $cached['key'] ?? '' ) === $key ) {
		return $cached;
	}
	$size = wp_getimagesize( $path );
	if ( ! $size ) {
		return null;
	}
	$info = array(
		'key'    => $key,
		'sha256' => hash_file( 'sha256', $path ),
		'width'  => (int) $size[0],
		'height' => (int) $size[1],
	);
	update_post_meta( $id, '_bog_file_info', $info );
	return $info;
}

/**
 * Public description of one photo. Block-level alt/caption win; otherwise the
 * Media Library values are used. Missing or broken attachments return null.
 */
function bog_photo( int $id, string $alt = '', string $caption = '' ): ?array {
	if ( $id <= 0 || ! wp_attachment_is_image( $id ) ) {
		return null;
	}
	$path = wp_get_original_image_path( $id );
	if ( ! $path || ! is_readable( $path ) ) {
		return null;
	}
	$info = bog_file_info( $id, $path );
	if ( ! $info ) {
		return null;
	}
	return array(
		'id'       => $id,
		'src'      => wp_get_original_image_url( $id ),
		'filename' => wp_basename( $path ),
		'mime'     => get_post_mime_type( $id ),
		'width'    => $info['width'],
		'height'   => $info['height'],
		'sha256'   => $info['sha256'],
		'alt'      => '' !== $alt ? $alt : bog_plain( (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) ),
		'caption'  => '' !== $caption ? $caption : bog_plain( (string) wp_get_attachment_caption( $id ) ),
	);
}

function bog_gallery_photos( string $content ): array {
	$photos = array();
	foreach ( bog_gallery_items( $content ) as $item ) {
		$photo = bog_photo( $item['id'], $item['alt'], $item['caption'] );
		if ( $photo ) {
			$photos[] = $photo;
		}
	}
	return $photos;
}

function bog_featured_photo( int $post_id ): ?array {
	$id = (int) get_post_thumbnail_id( $post_id );
	return $id ? bog_photo( $id ) : null;
}

/**
 * A gallery or page photo with a password is never public. WordPress still
 * lists it as published, and these fields read the content directly, so the
 * build would otherwise publish it. Checked on the stored password, not the
 * visitor's cookie, so the answer never depends on who asks.
 */
function bog_is_password_protected( int $post_id ): bool {
	return '' !== (string) get_post_field( 'post_password', $post_id );
}

add_action(
	'rest_api_init',
	function () {
		$schema = array(
			'readonly' => true,
			'context'  => array( 'view', 'edit' ),
		);
		register_rest_field(
			'bog_gallery',
			'bog_photos',
			array(
				'get_callback' => fn( $post ) => bog_is_password_protected( (int) $post['id'] ) ? array() : bog_gallery_photos( (string) get_post_field( 'post_content', $post['id'] ) ),
				'schema'       => $schema + array( 'type' => 'array' ),
			)
		);
		register_rest_field(
			'bog_gallery',
			'bog_cover',
			array(
				'get_callback' => fn( $post ) => bog_is_password_protected( (int) $post['id'] ) ? null : bog_featured_photo( (int) $post['id'] ),
				'schema'       => $schema + array( 'type' => array( 'object', 'null' ) ),
			)
		);
		register_rest_field(
			'bog_slot',
			'bog_photo',
			array(
				'get_callback' => fn( $post ) => bog_is_password_protected( (int) $post['id'] ) ? null : bog_featured_photo( (int) $post['id'] ),
				'schema'       => $schema + array( 'type' => array( 'object', 'null' ) ),
			)
		);
	}
);

/** File names of photos in this content that have no alt text anywhere. */
function bog_photos_missing_alt( string $content ): array {
	$missing = array();
	foreach ( bog_gallery_photos( $content ) as $photo ) {
		if ( '' === $photo['alt'] ) {
			$missing[] = $photo['filename'];
		}
	}
	return $missing;
}

/**
 * A published gallery may not contain a photo without alt text. The block
 * editor shows this message and keeps the unsaved changes.
 */
add_filter(
	'rest_pre_insert_bog_gallery',
	function ( $prepared, $request ) {
		$existing = ! empty( $prepared->ID ) ? get_post( $prepared->ID ) : null;
		$status   = $prepared->post_status ?? ( $existing ? $existing->post_status : 'draft' );
		if ( 'publish' !== $status ) {
			return $prepared;
		}
		$content = $prepared->post_content ?? ( $existing ? $existing->post_content : '' );
		$missing = bog_photos_missing_alt( (string) $content );
		if ( $missing ) {
			return new WP_Error(
				'bog_missing_alt',
				sprintf(
					'Every photo needs alt text before the gallery can be saved. Missing on: %s. Click each photo, fill in "Alternative text" in the settings on the right, then save again.',
					implode( ', ', $missing )
				),
				array( 'status' => 400 )
			);
		}
		return $prepared;
	},
	10,
	2
);

/** Remembers which attachments a gallery uses (for deletion protection). */
add_action(
	'save_post_bog_gallery',
	function ( int $post_id ) {
		delete_post_meta( $post_id, '_bog_photo_ids' );
		$ids = array_unique( array_column( bog_gallery_items( (string) get_post_field( 'post_content', $post_id ) ), 'id' ) );
		foreach ( $ids as $id ) {
			add_post_meta( $post_id, '_bog_photo_ids', (int) $id );
		}
	}
);
