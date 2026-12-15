<?php
/**
 * Headless hardening: WordPress only serves the dashboard and the REST API.
 * Anonymous visitors get the published galleries/slots and nothing else.
 */

defined( 'ABSPATH' ) || exit;

/** Media and user listings need a login (the site build does not use them). */
add_filter(
	'rest_pre_dispatch',
	function ( $result, $server, $request ) {
		if ( null !== $result || is_user_logged_in() ) {
			return $result;
		}
		if ( preg_match( '#^/wp/v2/(users|media|comments|search|block-renderer)(/|$)#', $request->get_route() ) ) {
			return new WP_Error( 'rest_forbidden', 'Sign in to use this endpoint.', array( 'status' => 401 ) );
		}
		return $result;
	},
	10,
	3
);

/** No public theme, feeds, author archives or sitemaps. */
add_action(
	'template_redirect',
	function () {
		status_header( 404 );
		nocache_headers();
		header( 'X-Robots-Tag: noindex, nofollow' );
		header( 'Content-Type: text/plain; charset=utf-8' );
		echo 'Not found. This address only manages photos for the Beautyofgreyy Photography website.';
		exit;
	},
	0
);
add_filter( 'wp_sitemaps_enabled', '__return_false' );
add_filter( 'xmlrpc_enabled', '__return_false' );
add_filter( 'xmlrpc_methods', '__return_empty_array' );

/** Keeps the uploads folder from being browsed as a directory listing. */
function bog_protect_uploads_dir(): void {
	$dir = wp_get_upload_dir()['basedir'] ?? '';
	if ( $dir && is_dir( $dir ) && ! file_exists( "$dir/index.php" ) ) {
		file_put_contents( "$dir/index.php", "<?php\nhttp_response_code( 403 );\n" );
	}
}
add_action( 'admin_init', 'bog_protect_uploads_dir' );
