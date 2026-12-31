<?php
/**
 * The website publisher (docs/publishing.md). Runs in its own container next to
 * WordPress and is the only thing that holds the GitHub token.
 *
 *   publisher.php            keep running: one step every few seconds
 *   publisher.php --once     one step, then exit
 *   publisher.php --health   exit 1 if publishing is stuck (Docker health check)
 *
 * WordPress (includes/publishing.php) writes "the public website changed" to one
 * database record; this script reads it, waits until the changes stop, starts
 * the deploy workflow and records what GitHub says in a second record, which the
 * dashboard shows. Each side writes only its own record, so neither can
 * overwrite the other's.
 *
 * On purpose it loads no WordPress code and treats the database as untrusted:
 * someone who breaks into WordPress can ask for a rebuild, but cannot read the
 * token or change what is deployed or where.
 */

declare( strict_types=1 );

// Fixed here: no setting, request or database value can change the destination.
const REPO     = 'joshua-algee/beautyofgreyy';
const WORKFLOW = 'deploy.yml';
const REF      = 'main';
const API      = 'https://api.github.com';

const CHANGE = 'bog_publish_change'; // written by WordPress
const STATUS = 'bog_publish_status'; // written here

const STEP_SECONDS      = 10;
const HEARTBEAT_SECONDS = 60;
const MAX_REQUESTS      = 8;        // tries per change while GitHub is unavailable (about 2 hours)
const MAX_RUNS          = 2;        // deployments per change when the build or its tests fail
const MAX_CANCELS       = 5;        // runs cancelled, usually replaced by a newer one
const RUN_RETRY_SECONDS = 300;
const RUN_TIMEOUT       = 3 * 3600; // longer than two runs in a row at every job's time limit
const MAX_WAIT          = 3600;
const PER_HOUR          = 12;       // deployments, whatever the database says

/** A setting is wrong: say which and stop, rather than guess. */
class ConfigError extends RuntimeException {}

function config(): array {
	$debounce = getenv( 'BOG_PUBLISH_DEBOUNCE_SECONDS' );
	$debounce = false === $debounce || '' === $debounce ? '60' : $debounce;
	if ( ! preg_match( '/^\d{1,4}$/', $debounce ) || (int) $debounce > 3600 ) {
		throw new ConfigError( 'BOG_PUBLISH_DEBOUNCE_SECONDS must be a whole number from 0 to 3600.' );
	}
	$test = (string) getenv( 'BOG_PUBLISH_TEST_API' );
	if ( '' !== $test && ! preg_match( '#^http://(host\.docker\.internal|localhost|127\.0\.0\.1):\d{1,5}$#D', $test ) ) {
		throw new ConfigError( 'BOG_PUBLISH_TEST_API is only for tests and must be a port on this computer.' );
	}
	$prefix = getenv( 'WORDPRESS_TABLE_PREFIX' ) ?: 'wp_';
	if ( ! preg_match( '/^\w+$/D', $prefix ) ) {
		throw new ConfigError( 'WORDPRESS_TABLE_PREFIX may only contain letters, digits and _.' );
	}
	return array(
		'enabled'  => 'true' === getenv( 'BOG_PUBLISH_ENABLED' ),
		'debounce' => (int) $debounce,
		'test_api' => $test,
		'token'    => getenv( 'BOG_PUBLISH_TOKEN_PATH' ) ?: '/run/secrets/bog_github_token',
		'table'    => $prefix . 'options',
	);
}

function say( string $message ): void {
	fwrite( STDERR, gmdate( 'Y-m-d\TH:i:s\Z' ) . ' ' . $message . "\n" );
}

/* The two records. */

function connect(): mysqli {
	mysqli_report( MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT );
	$db = mysqli_init();
	$db->options( MYSQLI_OPT_CONNECT_TIMEOUT, 5 );
	$db->real_connect(
		(string) getenv( 'WORDPRESS_DB_HOST' ),
		(string) getenv( 'WORDPRESS_DB_USER' ),
		(string) getenv( 'WORDPRESS_DB_PASSWORD' ),
		(string) getenv( 'WORDPRESS_DB_NAME' )
	);
	return $db;
}

/** JSON only: what WordPress stored is data, never PHP objects or code. */
function read_record( mysqli $db, array $config, string $name ): array {
	$row  = $db->execute_query( "SELECT option_value FROM `{$config['table']}` WHERE option_name = ?", array( $name ) )->fetch_row();
	$data = $row ? json_decode( (string) $row[0], true ) : null;
	return is_array( $data ) ? $data : array();
}

/** A change's ID, or '' if it is not one. */
function id( mixed $id ): string {
	return is_string( $id ) && preg_match( '/^[0-9a-z]{1,32}$/D', $id ) ? $id : '';
}

function read_change( mysqli $db, array $config ): array {
	$c = read_record( $db, $config, CHANGE );
	return array(
		'id'          => id( $c['id'] ?? '' ),
		'at'          => is_int( $c['at'] ?? null ) ? $c['at'] : 0,
		'environment' => is_string( $c['environment'] ?? null ) ? $c['environment'] : '',
	);
}

/** Our own record, but WordPress could have altered it: anything odd becomes the default. */
function read_status( mysqli $db, array $config, int $now ): array {
	$s     = read_record( $db, $config, STATUS );
	$int   = fn( string $key, int $max ) => is_int( $s[ $key ] ?? null ) && $s[ $key ] >= 0 && $s[ $key ] <= $max ? $s[ $key ] : 0;
	$one   = fn( string $key, array $known ) => in_array( $s[ $key ] ?? null, $known, true ) ? $s[ $key ] : $known[0];
	$later = $now + 60; // our own clock may have been corrected a little
	return array(
		'enabled'       => true === ( $s['enabled'] ?? false ),
		'checked_at'    => $int( 'checked_at', $later ),
		'phase'         => $one( 'phase', array( 'idle', 'sending', 'requested', 'retrying', 'failed', 'blocked' ) ),
		'id'            => id( $s['id'] ?? '' ), // the change last sent, or being sent
		'run_id'        => $int( 'run_id', PHP_INT_MAX ),
		'requested_at'  => $int( 'requested_at', $later ),
		'requests'      => $int( 'requests', MAX_REQUESTS ), // failed tries to reach GitHub, for this change
		'runs'          => $int( 'runs', MAX_RUNS ),         // failed deployments of this change
		'cancels'       => $int( 'cancels', MAX_CANCELS ),   // cancelled deployments of this change
		'next_at'       => $int( 'next_at', $now + MAX_WAIT ),
		'error'         => $one( 'error', array( '', 'run', 'cancelled', 'after', 'unconfirmed', 'environment', 'token', 'refused', 'unavailable' ) ),
		'http'          => $int( 'http', 999 ),
		'live_id'       => id( $s['live_id'] ?? '' ), // the last change GitHub confirmed as deployed
		'live_at'       => $int( 'live_at', $later ),
		'token_expires' => $int( 'token_expires', $now + 10 * 366 * 86400 ),
	);
}

function write_status( mysqli $db, array $config, array $s ): void {
	$db->execute_query(
		"INSERT INTO `{$config['table']}` (option_name, option_value, autoload) VALUES (?, ?, 'off')
		ON DUPLICATE KEY UPDATE option_value = VALUES(option_value)",
		array( STATUS, json_encode( $s, JSON_THROW_ON_ERROR ) )
	);
}

/* GitHub. */

/**
 * @return array{http:int, body:array, headers:array<string,string>} http 0 means
 *         no answer. Redirects are not followed, so the token goes nowhere else.
 */
function github( array $config, string $token, string $method, string $path, ?array $body = null ): array {
	$headers = array();
	$curl    = curl_init( ( $config['test_api'] ?: API ) . '/repos/' . REPO . $path );
	curl_setopt_array(
		$curl,
		array(
			CURLOPT_CUSTOMREQUEST  => $method,
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_FOLLOWLOCATION => false,
			CURLOPT_PROTOCOLS_STR  => $config['test_api'] ? 'http' : 'https',
			CURLOPT_CONNECTTIMEOUT => 5,
			CURLOPT_TIMEOUT        => 20,
			CURLOPT_HTTPHEADER     => array(
				'Accept: application/vnd.github+json',
				'Authorization: Bearer ' . $token,
				'Content-Type: application/json',
				'User-Agent: website-publisher',
				'X-GitHub-Api-Version: 2026-03-10', // from this version a dispatch returns its run ID
			),
			CURLOPT_HEADERFUNCTION => function ( $curl, string $line ) use ( &$headers ): int {
				$parts = explode( ':', $line, 2 );
				if ( 2 === count( $parts ) ) {
					$headers[ strtolower( trim( $parts[0] ) ) ] = trim( $parts[1] );
				}
				return strlen( $line );
			},
		)
	);
	if ( null !== $body ) {
		curl_setopt( $curl, CURLOPT_POSTFIELDS, json_encode( $body, JSON_THROW_ON_ERROR ) );
	}
	$raw  = curl_exec( $curl );
	$json = is_string( $raw ) ? json_decode( $raw, true ) : null;
	return array(
		'http'    => is_string( $raw ) ? (int) curl_getinfo( $curl, CURLINFO_RESPONSE_CODE ) : 0,
		'body'    => is_array( $json ) ? $json : array(),
		'headers' => $headers,
	);
}

/** Seconds to wait before asking again, or null if asking again cannot help. */
function retry_wait( array $response, int $now ): ?int {
	$http    = $response['http'];
	$headers = $response['headers'];
	$limited = 429 === $http || ( 403 === $http && (
		isset( $headers['retry-after'] )
		|| '0' === ( $headers['x-ratelimit-remaining'] ?? '' )
		|| str_contains( strtolower( (string) json_encode( $response['body']['message'] ?? '' ) ), 'rate limit' )
	) );
	if ( $limited ) {
		$wait = (int) ( $headers['retry-after'] ?? 0 );
		if ( ! $wait && '0' === ( $headers['x-ratelimit-remaining'] ?? '' ) ) {
			$wait = (int) ( $headers['x-ratelimit-reset'] ?? 0 ) - $now;
		}
		return max( 60, min( MAX_WAIT, $wait ) );
	}
	return 0 === $http || 408 === $http || $http >= 500 ? 0 : null;
}

/** The token, or '' if it is missing, malformed, or the wrong kind for this server. */
function token( array $config ): string {
	$token = is_readable( $config['token'] ) ? trim( (string) file_get_contents( $config['token'] ) ) : '';
	if ( ! preg_match( '/^[\w-]{20,255}$/D', $token ) ) {
		return '';
	}
	// A real token never goes to a test server, nor a test one to GitHub.
	return str_starts_with( $token, 'test-' ) === ( '' !== $config['test_api'] ) ? $token : '';
}

/* One step. */

function stop( array $s, string $phase, string $error, int $http = 0 ): array {
	say( "$phase: change {$s['id']}, reason $error, HTTP $http, run {$s['run_id']}" );
	return array( 'phase' => $phase, 'error' => $error, 'http' => $http ) + $s;
}

/** Asks how the running deployment is doing. */
function follow( array $config, array $s, int $now ): array {
	if ( abs( $now - $s['requested_at'] ) > RUN_TIMEOUT ) {
		return stop( $s, 'failed', 'unconfirmed', $s['http'] );
	}
	if ( $now < $s['next_at'] ) {
		return $s; // GitHub did not answer a moment ago
	}
	$token = token( $config );
	$path  = '/actions/runs/' . $s['run_id'];
	$run   = github( $config, $token, 'GET', $path );
	$ended = 200 === $run['http'] && 'completed' === ( $run['body']['status'] ?? '' );
	$how   = $run['body']['conclusion'] ?? '';
	// Not a plain success: did it deploy before something else went wrong?
	$last = $ended && 'success' !== $how ? github( $config, $token, 'GET', "$path/jobs?per_page=100" ) : $run;
	if ( 200 !== $last['http'] ) {
		if ( $s['http'] !== $last['http'] ) {
			say( "no answer about run {$s['run_id']}: HTTP {$last['http']}" );
		}
		return array( 'http' => $last['http'], 'next_at' => $now + max( 60, (int) retry_wait( $last, $now ) ) ) + $s;
	}
	$s = array( 'http' => 0, 'next_at' => 0 ) + $s;
	if ( ! $ended ) {
		return $s;
	}
	$jobs     = is_array( $last['body']['jobs'] ?? null ) ? $last['body']['jobs'] : array();
	$deployed = 'success' === $how || in_array( 'success', array_column( array_filter( $jobs, fn( $job ) => 'deploy' === ( $job['name'] ?? '' ) ), 'conclusion' ), true );
	if ( $deployed ) {
		// "after": published, but the check of the live site that follows failed.
		$error = 'success' === $how ? '' : 'after';
		say( "live: change {$s['id']}, run {$s['run_id']}" . ( $error ? ', but the run failed after deploying' : '' ) );
		return array( 'phase' => 'idle', 'live_id' => $s['id'], 'live_at' => $now, 'error' => $error ) + $s;
	}
	$s['next_at'] = $now + RUN_RETRY_SECONDS;
	if ( 'cancelled' === $how ) {
		// Usually a newer run on main took its place in the queue: ask again.
		++$s['cancels'];
		return stop( $s, $s['cancels'] >= MAX_CANCELS ? 'failed' : 'retrying', 'cancelled' );
	}
	++$s['runs'];
	return stop( $s, $s['runs'] >= MAX_RUNS ? 'failed' : 'retrying', 'run' );
}

/**
 * At most one request a minute and PER_HOUR an hour. Counted in memory, because
 * every other limit is worked out from records a broken-into WordPress could edit.
 */
function within_limit( int $now ): bool {
	static $sent = array();
	$sent = array_filter( $sent, fn( int $at ) => abs( $now - $at ) < 3600 );
	if ( count( $sent ) >= PER_HOUR || ( $sent && abs( $now - max( $sent ) ) < 60 ) ) {
		return false;
	}
	$sent[] = $now;
	return true;
}

/** Starts the deploy workflow. `$save` stores the record before the request goes out. */
function send( array $config, array $s, array $change, int $now, callable $save ): array {
	if ( $change['id'] !== $s['id'] ) {
		$s = array( 'id' => $change['id'], 'requests' => 0, 'runs' => 0, 'cancels' => 0 ) + $s;
	}
	$s = array( 'run_id' => 0, 'requested_at' => $now ) + $s;
	// A developer's copy must never deploy the live website, whatever its settings.
	if ( $change['environment'] !== ( $config['test_api'] ? 'local' : 'production' ) ) {
		return stop( $s, 'blocked', 'environment' );
	}
	$token = token( $config );
	if ( '' === $token ) {
		return stop( $s, 'blocked', 'token' );
	}
	if ( ! within_limit( $now ) ) {
		$s['next_at'] = $now + 60;
		return array( 'phase' => 'retrying', 'error' => 'unavailable' ) + $s;
	}
	// If the power goes now, the next start finds "sending" and sends again. A
	// second identical deployment is harmless; a lost one is not.
	$s['phase'] = 'sending';
	$save( $s );
	$response = github(
		$config,
		$token,
		'POST',
		'/actions/workflows/' . WORKFLOW . '/dispatches',
		array( 'ref' => REF, 'inputs' => array( 'content_update' => $change['id'] ) )
	);

	$expires = strtotime( $response['headers']['github-authentication-token-expiration'] ?? '' );
	if ( $expires ) {
		$s['token_expires'] = $expires;
		if ( $expires - $now < 21 * 86400 ) {
			say( 'warning: the GitHub token expires on ' . gmdate( 'Y-m-d', $expires ) . '; replace it (docs/publishing.md)' );
		}
	}
	$run = $response['body']['workflow_run_id'] ?? 0;
	if ( 200 === $response['http'] && is_int( $run ) && $run > 0 ) {
		say( "requested: change {$s['id']}, run $run" );
		return array( 'phase' => 'requested', 'run_id' => $run, 'requests' => 0, 'next_at' => 0, 'error' => '', 'http' => 0 ) + $s;
	}
	$wait = retry_wait( $response, $now );
	if ( null === $wait ) {
		return stop( $s, 'blocked', 'refused', $response['http'] );
	}
	++$s['requests'];
	$s['next_at'] = $now + max( $wait, min( MAX_WAIT, 60 * 2 ** ( $s['requests'] - 1 ) ) );
	return stop( $s, $s['requests'] >= MAX_REQUESTS ? 'failed' : 'retrying', 'unavailable', $response['http'] );
}

function step( mysqli $db, array $config ): void {
	// One publisher at a time, even if two containers run by mistake.
	if ( 1 !== (int) $db->query( "SELECT GET_LOCK('bog_publisher', 0)" )->fetch_row()[0] ) {
		return;
	}
	$now    = time();
	$before = read_status( $db, $config, $now );
	$s      = $before;
	if ( ! $config['enabled'] ) {
		if ( $s['enabled'] ) {
			write_status( $db, $config, array( 'enabled' => false ) + $s );
		}
		return;
	}
	$s['enabled'] = true;
	if ( 'requested' === $s['phase'] ) {
		$s = follow( $config, $s, $now );
	}
	if ( 'requested' !== $s['phase'] ) {
		$change = read_change( $db, $config );
		if ( '' !== $change['id'] && $change['id'] !== $s['id'] ) {
			// abs(): a clock that jumped back must not hold changes for hours. And
			// a wait GitHub asked for (or a backoff) also applies to newer changes.
			$waiting = 'retrying' === $s['phase'] && 'unavailable' === $s['error'] && $now < $s['next_at'];
			$due     = abs( $now - $change['at'] ) >= $config['debounce'] && ! $waiting;
		} else {
			$due = 'sending' === $s['phase'] || ( 'retrying' === $s['phase'] && $now >= $s['next_at'] );
		}
		if ( $due && '' !== $change['id'] ) {
			$s = send( $config, $s, $change, $now, fn( array $s ) => write_status( $db, $config, array( 'checked_at' => $now ) + $s ) );
		}
	}
	if ( $s !== $before || abs( $now - $s['checked_at'] ) >= HEARTBEAT_SECONDS ) {
		write_status( $db, $config, array( 'checked_at' => $now ) + $s );
	}
}

/* Command line. */

function health( mysqli $db, array $config ): void {
	$s = read_status( $db, $config, time() );
	if ( ! $config['enabled'] ) {
		echo "off\n";
		return;
	}
	$stale = time() - $s['checked_at'] > 5 * HEARTBEAT_SECONDS;
	$stuck = in_array( $s['phase'], array( 'failed', 'blocked' ), true );
	echo $stale ? 'not running' : $s['phase'], ' ', $s['error'], "\n";
	exit( $stale || $stuck ? 1 : 0 );
}

function run_forever( array $config ): never {
	say( $config['enabled'] ? 'started: publishing to ' . REPO . ' ' . REF : 'started: automatic publishing is off (BOG_PUBLISH_ENABLED is not "true")' );
	$first = true;
	$down  = false;
	while ( true ) {
		$db = null;
		try {
			$db = connect();
			if ( $first ) {
				// A restart usually means a new token or setting: give a refused change one more try.
				$s = read_status( $db, $config, time() );
				if ( $config['enabled'] && 'blocked' === $s['phase'] ) {
					write_status( $db, $config, array( 'phase' => 'retrying', 'next_at' => 0 ) + $s );
				}
				$first = false;
			}
			step( $db, $config );
			$down = false;
		} catch ( mysqli_sql_exception $e ) {
			if ( ! $down ) {
				say( 'waiting for the database (error ' . $e->getCode() . ')' );
			}
			$down = true;
			unset( $e );
		} finally {
			$db?->close(); // also gives up the lock, whatever went wrong
		}
		sleep( STEP_SECONDS );
	}
}

try {
	$config = config();
	match ( $argv[1] ?? '' ) {
		''         => run_forever( $config ),
		'--once'   => step( connect(), $config ),
		'--health' => health( connect(), $config ),
	};
} catch ( Throwable $e ) {
	// Never a stack trace: its arguments could include the token.
	say( 'stopped: ' . ( $e instanceof ConfigError ? $e->getMessage() : get_class( $e ) . ' at line ' . $e->getLine() ) );
	exit( 1 );
}
