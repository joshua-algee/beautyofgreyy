<?php
/**
 * Automatic publishing, WordPress's half (docs/publishing.md): notice that the
 * public website changed, record it, and show how the update is going.
 *
 * Nothing here contacts GitHub or knows its token. A separate container
 * (wordpress/publisher/publisher.php) reads BOG_PUBLISH_CHANGE, does the rest
 * and answers in BOG_PUBLISH_STATUS. So saving never waits for GitHub, and a
 * break-in here cannot reach the token.
 */

defined( 'ABSPATH' ) || exit;

const BOG_PUBLISH_CHANGE = 'bog_publish_change'; // written here
const BOG_PUBLISH_STATUS = 'bog_publish_status'; // written by the publisher

/** Attachment and entry details that can show on the website. */
const BOG_PUBLISH_META = array( '_thumbnail_id', '_wp_attachment_image_alt', '_wp_attached_file', '_wp_attachment_metadata' );

/**
 * A hash of everything the site build reads from here: published galleries that
 * have photos, their covers, and page photos. Same content, same hash, so
 * autosaves, drafts, unused photos and unchanged saves never cause an update,
 * and no kind of edit has to be listed one by one.
 */
function bog_publish_fingerprint(): string {
	$content = array();
	// What the website shows of a photo; the rest (ID, file name) never leaves WordPress.
	$public = fn( ?array $photo ) => $photo ? array_intersect_key( $photo, array_flip( array( 'mime', 'sha256', 'alt', 'caption' ) ) ) : null;
	$posts  = get_posts(
		array(
			'post_type'   => array( 'bog_gallery', 'bog_slot' ),
			'post_status' => 'publish',
			'numberposts' => -1,
			'orderby'     => 'ID',
			'order'       => 'ASC',
		)
	);
	foreach ( $posts as $post ) {
		if ( bog_is_password_protected( $post->ID ) ) {
			continue;
		}
		$photos = array();
		if ( 'bog_gallery' === $post->post_type ) {
			_prime_post_caches( array_column( bog_gallery_items( $post->post_content ), 'id' ), false );
			$photos = array_map( $public, bog_gallery_photos( $post->post_content ) );
			if ( ! $photos ) {
				continue; // an empty gallery is not on the website
			}
		}
		$content[] = array( $post->post_type, $post->post_name, $photos, $public( bog_featured_photo( $post->ID ) ) );
	}
	return hash( 'sha256', (string) wp_json_encode( $content ) );
}

/** One of the two records, straight from the database: another process writes there too. */
function bog_publish_record( string $name ): array {
	global $wpdb;
	$raw  = $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $name ) );
	$data = null === $raw ? null : json_decode( $raw, true );
	return is_array( $data ) ? $data : array();
}

/**
 * Records a change if the public content differs from the last record, or
 * always with `$force`. Each change gets a new random ID, so the publisher only
 * has to compare IDs. Before the first record, it only notes the current state.
 */
function bog_publish_detect( bool $force = false ): void {
	global $wpdb;
	// Simultaneous saves take turns, and each looks at the content afresh, so the
	// last one always records the final state.
	$locked = '1' === (string) $wpdb->get_var( "SELECT GET_LOCK('bog_publish_change', 10)" );
	wp_cache_flush_runtime();
	$old  = bog_publish_record( BOG_PUBLISH_CHANGE );
	$hash = bog_publish_fingerprint();
	$new  = array(
		'id'          => $old['id'] ?? '',
		'at'          => $old['at'] ?? 0,
		'hash'        => $hash,
		'environment' => wp_get_environment_type(),
	);
	// Without its turn it cannot tell, so it records a change: one update too many is harmless.
	if ( $force || ! $locked || ( $old && ( $old['hash'] ?? '' ) !== $hash ) ) {
		$new['id'] = bin2hex( random_bytes( 8 ) );
		$new['at'] = time();
	}
	if ( $new !== $old ) {
		update_option( BOG_PUBLISH_CHANGE, wp_json_encode( $new ), false );
	}
	if ( $locked ) {
		$wpdb->query( "SELECT RELEASE_LOCK('bog_publish_change')" );
	}
}

/**
 * Something that might show on the website was touched. The comparison waits
 * until the end of the request, when the entry and all its details are saved
 * and the browser has its answer.
 */
function bog_publish_touch(): void {
	static $scheduled = false;
	if ( ! $scheduled ) {
		$scheduled = true;
		add_action( 'shutdown', fn() => bog_publish_detect(), 20 );
	}
}

add_action( 'save_post_bog_gallery', 'bog_publish_touch', 10, 0 );
add_action( 'save_post_bog_slot', 'bog_publish_touch', 10, 0 );
add_action( 'deleted_post', 'bog_publish_touch', 10, 0 );
add_action( 'attachment_updated', 'bog_publish_touch', 10, 0 );
foreach ( array( 'added_post_meta', 'updated_post_meta', 'deleted_post_meta' ) as $bog_hook ) {
	add_action(
		$bog_hook,
		function ( $meta_id, $post_id, $key ) {
			if ( in_array( $key, BOG_PUBLISH_META, true ) ) {
				bog_publish_touch();
			}
		},
		10,
		3
	);
}
unset( $bog_hook );

/**
 * What to tell the photographer. "live" only when GitHub confirmed that this
 * very change was deployed.
 *
 * @return array{state:string, message:string, retry:bool}
 */
function bog_publish_state(): array {
	$change = bog_publish_record( BOG_PUBLISH_CHANGE );
	$status = bog_publish_record( BOG_PUBLISH_STATUS );
	$id     = (string) ( $change['id'] ?? '' );
	$phase  = $status['phase'] ?? 'idle';
	$say    = fn( string $state, string $message ) => array(
		'state'   => $state,
		'message' => $message,
		'retry'   => 'failed' === $state,
	);
	if ( empty( $status['enabled'] ) ) {
		return $say( 'off', 'Saved changes appear on the website after its next update.' );
	}
	if ( '' === $id ) {
		return $say( 'ready', 'The website updates by itself after you save.' );
	}
	if ( ( $status['live_id'] ?? '' ) === $id ) {
		return $say( 'live', 'Website successfully updated on ' . wp_date( 'F j \a\t g:i a', (int) ( $status['live_at'] ?? 0 ) ) . '.' );
	}
	if ( time() - (int) ( $status['checked_at'] ?? 0 ) > 10 * MINUTE_IN_SECONDS ) {
		return $say( 'paused', 'Changes saved. Website updates are paused right now and will continue by themselves.' );
	}
	if ( ( $status['id'] ?? '' ) !== $id ) {
		return $say(
			'scheduled',
			'requested' === $phase
				? 'Changes saved. A website update is already under way; another one with your latest changes will follow.'
				: 'Changes saved. Website update scheduled.'
		);
	}
	return match ( $phase ) {
		'requested'         => $say( 'requested', 'Changes saved. Website update requested. It usually takes about 10 minutes.' ),
		'retrying'          => $say( 'retrying', 'Changes saved. The website update is taking longer than usual and will be tried again by itself.' ),
		'failed', 'blocked' => $say( 'failed', 'Website update failed. Your changes are saved. The website still shows the version from before. If trying again does not help, tell your web developer.' ),
		default             => $say( 'scheduled', 'Changes saved. Website update scheduled.' ),
	};
}

/** Technical status, for administrators only. */
function bog_publish_detail(): string {
	$status = bog_publish_record( BOG_PUBLISH_STATUS );
	if ( ! $status ) {
		return 'The publisher has never run (docs/publishing.md).';
	}
	$time  = fn( string $key ) => empty( $status[ $key ] ) ? 'never' : gmdate( 'Y-m-d H:i', (int) $status[ $key ] ) . ' UTC';
	$parts = array(
		'Phase: ' . ( $status['phase'] ?? '' ),
		'last checked: ' . $time( 'checked_at' ),
		'last deployed: ' . $time( 'live_at' ),
	);
	if ( ! empty( $status['error'] ) ) {
		$parts[] = 'reason: ' . $status['error'] . ( empty( $status['http'] ) ? '' : ' (HTTP ' . (int) $status['http'] . ')' );
	}
	if ( ! empty( $status['run_id'] ) ) {
		$parts[] = 'Actions run: ' . (int) $status['run_id'];
	}
	if ( ! empty( $status['token_expires'] ) ) {
		$parts[] = 'token expires: ' . $time( 'token_expires' );
	}
	return implode( ', ', $parts ) . '.';
}

function bog_publish_response(): array {
	return bog_publish_state() + ( current_user_can( 'manage_options' ) ? array( 'detail' => bog_publish_detail() ) : array() );
}

add_action(
	'rest_api_init',
	function () {
		$allowed = fn() => current_user_can( 'edit_bog_sections' );
		register_rest_route(
			'bog/v1',
			'/publishing',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => 'bog_publish_response',
					'permission_callback' => $allowed,
				),
				array(
					'methods'             => 'POST', // "Try again"
					'callback'            => function () {
						if ( bog_publish_state()['retry'] ) {
							bog_publish_detect( true );
						}
						return bog_publish_response();
					},
					'permission_callback' => $allowed,
				),
			)
		);
	}
);

/* Dashboard: the same small box on the dashboard, galleries and page photos. */

function bog_publish_box(): void {
	$now = bog_publish_response();
	printf(
		'<div class="bog-publishing"><p role="status">%s</p><p%s><button type="button" class="button">Try again</button></p>%s</div>',
		esc_html( $now['message'] ),
		$now['retry'] ? '' : ' hidden',
		isset( $now['detail'] ) ? '<p class="description">For the developer: <span class="bog-publishing-detail">' . esc_html( $now['detail'] ) . '</span></p>' : ''
	);
}

add_action(
	'add_meta_boxes',
	function () {
		add_meta_box( 'bog_publishing', 'Website update', 'bog_publish_box', array( 'bog_gallery', 'bog_slot' ), 'side', 'high' );
	}
);

add_action(
	'admin_enqueue_scripts',
	function () {
		$screen = get_current_screen();
		if ( $screen && current_user_can( 'edit_bog_sections' ) && in_array( $screen->id, array( 'dashboard', 'bog_gallery', 'bog_slot' ), true ) ) {
			wp_enqueue_script( 'bog-publishing', plugins_url( 'assets/publishing.js', __DIR__ ), array( 'wp-api-fetch' ), BOG_CMS_VERSION, true );
		}
	}
);

/** `wp bog publish`: ask for an update even if nothing changed. */
if ( defined( 'WP_CLI' ) && WP_CLI ) {
	WP_CLI::add_command(
		'bog publish',
		function () {
			bog_publish_detect( true );
			WP_CLI::success( 'Update recorded. The publisher sends it after the usual quiet period, if it is switched on.' );
		}
	);
}
