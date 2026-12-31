<?php
/**
 * Dashboard guidance for the photographer: instructions next to each gallery
 * and page photo, alt-text status, and a short dashboard widget.
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'add_meta_boxes',
	function () {
		add_meta_box( 'bog_gallery_help', 'How this gallery works', 'bog_gallery_help_box', 'bog_gallery', 'side', 'high' );
		add_meta_box( 'bog_slot_help', 'Where this photo appears', 'bog_slot_help_box', 'bog_slot', 'normal', 'high' );
	}
);

function bog_gallery_help_box(): void {
	?>
	<ul style="list-style:disc;padding-left:1.2em">
		<li><strong>Add photos:</strong> select the gallery, then use <em>Add</em> in its toolbar (upload new or pick from the Media Library).</li>
		<li><strong>Reorder:</strong> drag a photo, or select it and use the arrows in its toolbar. The website shows them in this order.</li>
		<li><strong>Remove from the gallery:</strong> select a photo and press Delete. The photo stays in the Media Library.</li>
		<li><strong>Alt text (required):</strong> select a photo and describe it under <em>Alternative text</em> on the right, for example "Couple laughing under a tree at sunset". Captions are optional.</li>
		<li><strong>Cover photo:</strong> set it under <em>Cover photo</em>. Without one, the first photo is used.</li>
		<li>Click <strong>Save</strong>. Changes appear on the website after its next update.</li>
	</ul>
	<?php
}

function bog_slot_help_box( WP_Post $post ): void {
	$slot = BOG_SLOTS[ $post->post_name ] ?? null;
	if ( $slot ) {
		echo '<p style="font-size:14px">' . esc_html( $slot[1] ) . '</p>';
	}
	echo '<p>Use <strong>Choose photo</strong> on the right to upload or pick a photo. To replace it, choose a different one. Changes appear on the website after its next update.</p>';
	$photo = bog_featured_photo( $post->ID );
	if ( $photo && '' === $photo['alt'] && 'about' === $post->post_name ) {
		printf(
			'<div class="notice notice-warning inline"><p><strong>This photo needs alt text.</strong> <a href="%s">Describe the photo</a> in its <em>Alternative text</em> field, or the website cannot be updated.</p></div>',
			esc_url( get_edit_post_link( $photo['id'] ) )
		);
	}
}

add_action(
	'wp_dashboard_setup',
	function () {
		if ( ! current_user_can( 'edit_bog_sections' ) ) {
			return;
		}
		wp_add_dashboard_widget(
			'bog_photos_widget',
			'Website photos',
			function () {
				printf(
					'<p><a class="button button-primary" href="%s">Portfolio galleries</a> <a class="button" href="%s">Page photos</a> <a class="button" href="%s">Media Library</a></p>',
					esc_url( admin_url( 'edit.php?post_type=bog_gallery' ) ),
					esc_url( admin_url( 'edit.php?post_type=bog_slot' ) ),
					esc_url( admin_url( 'upload.php?mode=list' ) )
				);
				// Also catches a change whose request was cut off before it was recorded.
				bog_publish_detect();
				bog_publish_box();
				echo '<p>Galleries hold your portfolio photos. Page photos are the single photos on the homepage and About page. Every portfolio photo needs alt text: a short description for people using screen readers.</p>';
			}
		);
	}
);
