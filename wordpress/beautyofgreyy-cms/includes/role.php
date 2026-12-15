<?php
/**
 * The restricted "Photo Manager" role. Everything is enforced through WordPress
 * capabilities, so the REST API, admin screens and AJAX all apply the same rules.
 */

defined( 'ABSPATH' ) || exit;

const BOG_ROLE = 'bog_photo_manager';

/** Edit and publish galleries/slots; never create or delete them. */
const BOG_SECTION_CAPS = array(
	'edit_bog_sections',
	'edit_others_bog_sections',
	'edit_published_bog_sections',
	'publish_bog_sections',
);

const BOG_ROLE_CAPS = array(
	'read',
	'upload_files',
	'bog_edit_media',   // edit alt text/captions of any photo
	'bog_delete_media', // delete photos that nothing uses
	...BOG_SECTION_CAPS,
);

function bog_sync_roles(): void {
	$role = get_role( BOG_ROLE ) ?: add_role( BOG_ROLE, 'Photo Manager' );
	foreach ( array_keys( $role->capabilities ) as $cap ) {
		if ( ! in_array( $cap, BOG_ROLE_CAPS, true ) ) {
			$role->remove_cap( $cap );
		}
	}
	foreach ( BOG_ROLE_CAPS as $cap ) {
		$role->add_cap( $cap );
	}
	$admin = get_role( 'administrator' );
	if ( $admin ) {
		foreach ( BOG_SECTION_CAPS as $cap ) {
			$admin->add_cap( $cap );
		}
	}
}

/**
 * Without this, the Photo Manager gets "Sorry, you are not allowed to access
 * this page" on the gallery and page-photo lists. Their menus hold a single
 * item ("Add New" is not allowed), so core drops the submenu
 * (wp-admin/includes/menu.php); the page then has no menu parent, and
 * user_can_access_admin_page() falls back to matching the bare "edit.php"
 * against the Posts submenu items this user may not open
 * ($_wp_submenu_nopriv['edit.php']). Removing the Posts menu and those stale
 * entries for such users clears that false match. It grants nothing: edit.php
 * still checks edit_posts for blog posts (covered by tests-wp).
 */
add_action(
	'admin_menu',
	function () {
		global $submenu, $_wp_submenu_nopriv;
		if ( ! current_user_can( 'edit_posts' ) ) {
			remove_menu_page( 'edit.php' );
			unset( $submenu['edit.php'], $_wp_submenu_nopriv['edit.php'] );
		}
	},
	999
);

/**
 * Photos (attachments) normally use blog-post capabilities. Photo Managers get
 * photo-only capabilities instead, so they never need access to posts.
 */
add_filter(
	'map_meta_cap',
	function ( $caps, $cap, $user_id, $args ) {
		if ( ! in_array( $cap, array( 'edit_post', 'delete_post' ), true ) || empty( $args[0] ) ) {
			return $caps;
		}
		$post = get_post( (int) $args[0] );
		if ( ! $post || 'attachment' !== $post->post_type ) {
			return $caps;
		}
		$user = get_userdata( $user_id );
		if ( $user && in_array( BOG_ROLE, (array) $user->roles, true ) ) {
			return array( 'edit_post' === $cap ? 'bog_edit_media' : 'bog_delete_media' );
		}
		return $caps;
	},
	10,
	4
);
