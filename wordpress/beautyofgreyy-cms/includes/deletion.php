<?php
/**
 * A photo used by any gallery (photo or cover) or page photo, in any status,
 * cannot be deleted. Enforced twice: as a capability (REST, admin, AJAX all
 * check it, and the Delete links disappear) and in wp_delete_attachment()
 * itself, which also covers code paths that skip capability checks.
 */

defined( 'ABSPATH' ) || exit;

/** @return string[] Titles of the galleries/slots that use this attachment. */
function bog_attachment_usage( int $id, bool $reset = false ): array {
	static $cache = array();
	if ( $reset ) {
		$cache = array();
		return array();
	}
	if ( isset( $cache[ $id ] ) ) {
		return $cache[ $id ];
	}
	// A direct query on purpose: WP_Query hides drafts from users who cannot
	// edit others' posts, and this answer must not depend on who is asking.
	global $wpdb;
	$titles = $wpdb->get_col(
		$wpdb->prepare(
			"SELECT DISTINCT p.post_title FROM {$wpdb->posts} p
			INNER JOIN {$wpdb->postmeta} m ON m.post_id = p.ID
			WHERE p.post_type IN ('bog_gallery', 'bog_slot')
			AND p.post_status NOT IN ('trash', 'auto-draft', 'inherit')
			AND m.meta_key IN ('_thumbnail_id', '_bog_photo_ids')
			AND m.meta_value = %s
			ORDER BY p.post_title",
			(string) $id
		)
	);
	return $cache[ $id ] = array_map( 'strval', $titles );
}

/** Usage changes when a gallery or slot is saved; forget cached answers. */
add_action( 'save_post', fn() => bog_attachment_usage( 0, true ) );
add_action( 'updated_post_meta', fn() => bog_attachment_usage( 0, true ) );
add_action( 'added_post_meta', fn() => bog_attachment_usage( 0, true ) );

add_filter(
	'map_meta_cap',
	function ( $caps, $cap, $user_id, $args ) {
		if ( 'delete_post' !== $cap || empty( $args[0] ) ) {
			return $caps;
		}
		$post = get_post( (int) $args[0] );
		if ( $post && 'attachment' === $post->post_type && bog_attachment_usage( $post->ID ) ) {
			return array( 'do_not_allow' );
		}
		return $caps;
	},
	20,
	4
);

add_filter(
	'pre_delete_attachment',
	function ( $check, $post ) {
		return bog_attachment_usage( $post->ID ) ? false : $check;
	},
	10,
	2
);

/* Media Library: "Used in" and "Alt text" columns, and a note in the details. */

add_filter(
	'manage_media_columns',
	function ( $columns ) {
		$columns['bog_used_in'] = 'Used in';
		$columns['bog_alt']     = 'Alt text';
		return $columns;
	}
);

add_action(
	'manage_media_custom_column',
	function ( $column, $id ) {
		if ( 'bog_used_in' === $column ) {
			$usage = bog_attachment_usage( (int) $id );
			echo $usage ? esc_html( implode( ', ', $usage ) ) : '<span style="color:#646970">Not used (can be deleted)</span>';
		}
		if ( 'bog_alt' === $column ) {
			$alt = trim( (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) );
			echo '' !== $alt ? esc_html( $alt ) : '<strong style="color:#b32d2e">Missing</strong>';
		}
	},
	10,
	2
);

add_filter(
	'attachment_fields_to_edit',
	function ( $fields, $post ) {
		$usage = bog_attachment_usage( $post->ID );
		$fields['bog_used_in'] = array(
			'label' => 'Used in',
			'input' => 'html',
			'html'  => $usage
				? esc_html( implode( ', ', $usage ) ) . '<br><em>Remove it from these first if you want to delete it.</em>'
				: 'Not used on the website.',
		);
		return $fields;
	},
	10,
	2
);
