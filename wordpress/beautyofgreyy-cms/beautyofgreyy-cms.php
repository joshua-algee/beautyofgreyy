<?php
/**
 * Plugin Name: Beautyofgreyy CMS
 * Description: Headless photo management for beautyofgreyy.com: portfolio galleries, page photos, a restricted Photo Manager role, upload privacy, deletion protection and automatic website updates.
 * Version: 1.1.0
 * Requires at least: 6.5
 * Requires PHP: 8.1
 * License: ISC
 */

defined( 'ABSPATH' ) || exit;

// Bump when roles or fixed entries change; bog_install() then re-runs once.
const BOG_CMS_VERSION = '1.1.0';

require_once __DIR__ . '/includes/role.php';
require_once __DIR__ . '/includes/content.php';
require_once __DIR__ . '/includes/admin.php';
require_once __DIR__ . '/includes/privacy.php';
require_once __DIR__ . '/includes/deletion.php';
require_once __DIR__ . '/includes/hardening.php';
require_once __DIR__ . '/includes/publishing.php';

register_activation_hook( __FILE__, 'bog_install' );

if ( defined( 'WP_CLI' ) && WP_CLI ) {
	WP_CLI::add_command(
		'bog install',
		function () {
			bog_install();
			WP_CLI::success( 'Beautyofgreyy CMS content and role are in place.' );
		}
	);
}
