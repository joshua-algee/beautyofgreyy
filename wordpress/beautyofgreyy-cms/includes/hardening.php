<?php
/**
 * Headless hardening: WordPress only serves the dashboard and the REST API.
 * Anonymous visitors get the published galleries/slots and nothing else.
 */

defined( 'ABSPATH' ) || exit;

/** Media, user and oEmbed routes need a login (the site build uses none of them). */
add_filter(
	'rest_pre_dispatch',
	function ( $result, $server, $request ) {
		if ( null !== $result || is_user_logged_in() ) {
			return $result;
		}
		// Case-insensitive: WordPress matches /wp/v2/USERS to the users route too.
		$route = strtolower( (string) $request->get_route() );
		if ( preg_match( '#^/+wp/v2/+(users|media|comments|search|block-renderer)(/|$)#i', $route ) || preg_match( '#^/+oembed(/|$)#i', $route ) ) {
			return new WP_Error( 'rest_forbidden', 'Sign in to use this endpoint.', array( 'status' => 401 ) );
		}
		return $result;
	},
	10,
	3
);

/**
 * Application passwords are long-lived REST credentials that survive a password
 * change and bypass login throttling and two-factor. The public site build
 * needs none (it reads anonymously), so they exist only on a local environment
 * that opts in twice: WP_ENVIRONMENT_TYPE is "local" AND wp-config.php defines
 * BOG_ALLOW_APP_PASSWORDS as true (npm run wp:setup does both for the
 * Docker stacks). Neither alone enables them, and "production" (WordPress's
 * default when unset) never does.
 */
function bog_app_passwords_allowed( string $environment, bool $flag ): bool {
	return $flag && 'local' === $environment;
}

function bog_filter_app_passwords( $available ) {
	$flag = defined( 'BOG_ALLOW_APP_PASSWORDS' ) && true === BOG_ALLOW_APP_PASSWORDS;
	return bog_app_passwords_allowed( wp_get_environment_type(), $flag ) ? $available : false;
}
add_filter( 'wp_is_application_passwords_available', 'bog_filter_app_passwords' );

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

/**
 * Keeps upload folders from being browsed as directory listings, whatever the
 * web server's own setting: a 403 index.php in the uploads root and in every
 * year/month folder as it receives its first upload. (Works on Apache and
 * nginx; an "Options -Indexes" .htaccess could 500 on hosts that forbid it.)
 */
function bog_protect_uploads_dir( string $dir = '' ): void {
	$base = wp_get_upload_dir()['basedir'] ?? '';
	$dir  = $dir ?: $base;
	while ( $base && $dir && is_dir( $dir ) && str_starts_with( wp_normalize_path( $dir ), wp_normalize_path( $base ) ) ) {
		if ( ! file_exists( "$dir/index.php" ) ) {
			file_put_contents( "$dir/index.php", "<?php\nhttp_response_code( 403 );\n" );
		}
		if ( wp_normalize_path( $dir ) === wp_normalize_path( $base ) ) {
			break;
		}
		$dir = dirname( $dir );
	}
}
add_action( 'admin_init', fn() => bog_protect_uploads_dir() );
add_filter(
	'wp_handle_upload',
	function ( $upload ) {
		if ( ! empty( $upload['file'] ) ) {
			bog_protect_uploads_dir( dirname( $upload['file'] ) );
		}
		return $upload;
	}
);
