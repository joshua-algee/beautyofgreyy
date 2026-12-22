# Headless WordPress CMS

Miranda manages every photo on the site in WordPress. Eleventy stays the public site: at build time it reads the published photos from the WordPress REST API, downloads the originals, and turns them into the same optimised AVIF/WebP/JPEG as before. WordPress is never public-facing: its front end returns 404 and visitors never load anything from it.

```
WordPress (dashboard + REST, Docker locally)            Eleventy build
  galleries / page photos / media library  ── GET ──▶  config/cms.js       fetch + validate (public routes, no login)
  plugin: wordpress/beautyofgreyy-cms                  config/cms-media.js download originals → .cache/cms/<sha256>
                                                       config/photos.js    eleventy-img → .cache/img → _site/img
```

The client guide is [client-guide.md](client-guide.md). Photo export settings and the image pipeline are in [photos.md](photos.md).

## Local environment (Windows, PowerShell)

Needs Docker Desktop (running) and Node. Images are pinned: `wordpress:7.2.0-php8.4-apache`, `mysql:8.4.13` (8.4 LTS), `wordpress:cli-3.0.1-php8.4`.

| Task                                    | Command                                                      |
| --------------------------------------- | ------------------------------------------------------------ |
| First-time setup (idempotent)           | `npm run wp:setup`                                           |
| Start / stop (data is kept)             | `npm run wp:start` / `npm run wp:stop`                       |
| Status / logs                           | `npm run wp:status` / `npm run wp:logs`                      |
| WP-CLI                                  | `npm run wp:cli -- user list`                                |
| Build the site from local WordPress     | `$env:WORDPRESS_URL="http://localhost:8080"; npm run build`  |
| Preview that build                      | `npx http-server _site -p 4173 -c-1` → http://localhost:4173 |
| Back to placeholders (same terminal)    | `Remove-Item Env:WORDPRESS_URL`                              |
| Integration tests (own throwaway stack) | `npm run test:wp`                                            |

- Dashboard: http://localhost:8080/wp-admin/. `wp:setup` creates `wordpress/local.env` (gitignored) from [`wordpress/env.example`](../wordpress/env.example) with random passwords. Two accounts: `admin` (developer) and `photos` (Photo Manager, the account to test as).
- Only WordPress is published, on `127.0.0.1:8080`. MySQL has no host port.
- Named volumes: `beautyofgreyy-wp_db-data` (database), `beautyofgreyy-wp_wp-uploads` (photos), `beautyofgreyy-wp_wp-core` (WordPress files). No script deletes them. To wipe local WordPress completely (irreversible): `docker compose -p beautyofgreyy-wp -f wordpress/compose.yaml down -v`.
- The plugin is mounted read-only from the repo, so PHP edits apply on the next request. After changing roles or fixed entries, bump `BOG_CMS_VERSION` (it re-syncs once) or run `npm run wp:cli -- bog install`.
- Upgrading WordPress: change the image tag in `wordpress/compose.yaml`, `npm run wp:stop`, `docker volume rm beautyofgreyy-wp_wp-core`, `npm run wp:start`. Uploads and the database are separate volumes and are kept.
- `npm run test:wp` uses project `beautyofgreyy-wp-test` on port 8089 and removes it afterwards (`$env:WP_TEST_KEEP=1` keeps it for debugging). It never touches the development stack. Stop the dev stack while running `npm run check` on a low-memory machine: Docker's memory use has crashed WebKit tests.

## Content model (plugin `wordpress/beautyofgreyy-cms`)

No paid plugins and no third-party dependencies. Everything is core WordPress plus one small plugin (about 900 lines of PHP, comments included).

| Admin menu          | Post type     | Entries (fixed)                                                    | Photos                                                                                   |
| ------------------- | ------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Portfolio galleries | `bog_gallery` | `portraits` `couples` `lifestyle` `graduation` `creative` `events` | Core Gallery block (order, add, remove, alt, caption). Featured image = cover (optional) |
| Page photos         | `bog_slot`    | `hero` `about` `portrait-service` `commercial-service`             | Featured image. `commercial-service` is only required while commercial work is shown     |

- Nobody can create or delete these entries, not even an admin (`create_posts => do_not_allow`, no delete capability). Titles and slugs are fixed: titles reset on save, and slugs, which the site uses as keys, can't be changed (including through Quick Edit or REST). Galleries only allow Gallery and Image blocks, and an emptied gallery reopens with an empty Gallery block.
- Alt text: the value typed on the block wins; otherwise the Media Library alt is used. Saving a **published** gallery with a photo that has neither is refused server-side (`bog_missing_alt`, shown in the editor). Decorative uses are decided by the templates, not the client: the hero, service cards and gallery cover cards render `alt=""` because adjacent text labels them. The About portrait needs alt text (the build fails without it, and its edit screen warns).
- Public REST, read-only, no authentication: `/wp-json/wp/v2/bog-galleries` (`bog_photos[]`, `bog_cover`) and `/wp-json/wp/v2/bog-slots` (`bog_photo`). Unauthenticated requests only ever see `publish` entries. A photo is `{ id, src, filename, mime, width, height, sha256, alt, caption }`, where `src` is the cleaned original and `sha256` is its content hash. Broken or deleted attachments are left out.

## Eleventy configuration

| Variable               | Default  | Effect                                                                                     |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------ |
| `WORDPRESS_URL`        | (empty)  | Empty: labelled local placeholders, no WordPress needed. Set: **strict** WordPress mode.   |
| `SITE_ENV=production`  | (unset)  | Requires an `https` `WORDPRESS_URL`, so a missing variable can never publish placeholders. |
| `WORDPRESS_TIMEOUT_MS` | `15000`  | Per API request (downloads: 30 s, 50 MB max).                                              |
| `IMAGE_CACHE_DIR`      | `.cache` | Downloaded originals (`cms/`) and processed images (`img/`). Gitignored; never published.  |
| `SITE_COMMERCIAL`      | (unset)  | `true`/`false` overrides `services.commercial` in `site.json` (see architecture.md).       |

Strict mode fails the build, naming the gallery or photo, on: unreachable API, timeout, non-200, malformed JSON, missing pagination header, a photo URL on another host, redirects to another host, wrong content type, size over the limit, hash mismatch, an undecodable image, gallery photos without alt text, any unset page photo (the Commercial photo only while commercial work is shown), no gallery entries at all (plugin not active: run `wp bog install`), or no gallery with photos. Draft, private and unknown entries are skipped. The public API never returns drafts, so a hidden gallery and a deleted one look the same and are simply left out. Empty galleries are omitted, and a gallery without a cover uses its first photo. Home's Recent work shows up to three galleries: `FEATURED` (portraits, graduation, creative) first, then the others with photos in site order.

**Which gallery pages exist** (intended behavior, one rule): a `portfolio-<key>.html` page is built if and only if the gallery has at least one photo. Local placeholder mode populates all six galleries, so a local build has all six pages. WordPress mode builds only the populated ones, so a draft, deleted or empty gallery has no page, no card on `portfolio.html` and no link anywhere (`tests/cms-build.spec.js` checks every internal link in a partly populated build). The Playwright suite always runs against the local placeholder build: `playwright.config.js` blanks `WORDPRESS_URL`, `SITE_ENV`, `BOOKING_URL`, `FORMSPREE_ENDPOINT`, `IMAGE_CACHE_DIR` and `SITE_COMMERCIAL` for the web server, and `tests/helpers/build-env.js` does the same for tests that build the site themselves. Don't set `WORDPRESS_URL` to make the suite "use" WordPress: the CMS-backed builds are covered by `tests/cms-build.spec.js` (mocked) and `npm run test:wp` (real).

Code: [`config/cms.js`](../config/cms.js) (config, fetch, validation, `buildSiteContent`), [`config/cms-media.js`](../config/cms-media.js) (downloads), [`src/_data/photos.js`](../src/_data/photos.js) (wires them up), [`config/photos.js`](../config/photos.js) (pipeline, placeholders), [`src/portfolio-gallery.njk`](../src/portfolio-gallery.njk) (gallery pages).

## Security

- **Photo Manager role** (`bog_photo_manager`): `read`, `upload_files`, edit and publish galleries and page photos, and edit or delete photos (`bog_edit_media`, `bog_delete_media`). It has no access to posts, pages, plugins, themes, users, settings, tools, import/export or `unfiltered_html`. Attachments map to these photo-only capabilities, so the role never needs blog-post rights. All of this is enforced as capabilities, so REST, admin screens and AJAX behave the same (tested).
- **Deletion protection:** a photo used in any gallery (photo or cover) or page photo, in any status, cannot be deleted by anyone. This is denied as a capability, which hides Delete, and again inside `wp_delete_attachment`, which also covers WP-CLI. The Media Library shows "Used in" and "Alt text" columns.
- **Exposure:** anonymous REST access is an allow-list: only `/wp/v2/bog-galleries` and `/wp/v2/bog-slots` (and one item of each) answer without a login, matched case-insensitively. Everything else, including the `/wp-json/` index, posts, pages, types, taxonomies, media, users, comments, search, oEmbed and batch, returns 401, and a route added later is closed by default (`includes/hardening.php`). The front end, feeds, sitemaps and author archives return 404 with `noindex`. XML-RPC is off. Every upload folder has a 403 `index.php`. `DISALLOW_FILE_EDIT` and `DISALLOW_FILE_MODS` are set, so core updates come from the image, not the dashboard.
- **Passwords:** a gallery or page photo with a post password is still listed as published by WordPress, so its photo fields (`bog_photos`, `bog_cover`, `bog_photo`) come back empty; the build then omits the gallery (or, for a page photo, fails because the slot is unset). Never published by accident.
- **Application passwords are off** except on the local Docker stacks. They are long-lived REST credentials that survive a password change and skip login throttling and two-factor, and the build reads anonymously, so production needs none. They are enabled only when `WP_ENVIRONMENT_TYPE` is `local` **and** `wp-config.php` defines `BOG_ALLOW_APP_PASSWORDS` as `true` (`npm run wp:setup` sets it; the integration tests authenticate this way). Either one alone does nothing, and an unset environment type counts as `production`.
- **Build side:** no credentials at all. It only fetches from the configured origin, with limits and hash checks, and output escaping comes from Nunjucks autoescape and eleventy-img.
- **Secrets:** `wordpress/local.env` and `.cache/` are gitignored. In production, use an `https` WordPress URL and a unique strong password for each account. Free two-factor login (the WordPress.org "Two Factor" plugin) is recommended for both accounts.
- **Backups (production):** back up the database and the uploads folder (two volumes locally). Restoring both restores every gallery. Back up before each WordPress upgrade.

## Production requirements

Checklist for the production host (roadmap T23 and T28; self-hosted on the user's OptiPlex):

- **PHP:** 8.1 or newer with the `imagick` and `fileinfo` extensions, and `exif` is not needed. Without Imagick every upload is refused on purpose. The plugin no longer relies on `fileinfo` for safety, but WordPress still uses it to pick the right extension.
- **ImageMagick policy** (`/etc/ImageMagick-*/policy.xml`): allow-list rather than block-list, as defence in depth beside the plugin's explicit decoders: `<policy domain="coder" rights="none" pattern="*"/>`, then `<policy domain="coder" rights="read|write" pattern="{JPEG,JPG,PNG,WEBP}"/>`, `<policy domain="delegate" rights="none" pattern="*"/>` and `<policy domain="path" rights="none" pattern="@*"/>`. After editing, check with `magick -list policy` and confirm an upload still produces JPEG, PNG and WebP sizes. The plugin cannot raise ImageMagick's own limits: Debian's default policy allows about 16,000 px per side and 128 MP, so on a stock Debian host raise `width`, `height` and `area` to 20KP and 110MP in the same file, or photos between those figures pass the plugin and then fail with "could not be read".
- **PHP upload limits:** PHP's defaults (`upload_max_filesize` 2 MB, `post_max_size` 8 MB, `memory_limit` 128 MB) refuse a real camera file before WordPress runs, although the plugin accepts up to 50 MB. Set `upload_max_filesize = 64M`, `post_max_size = 64M` and `memory_limit = 256M` (the local stack does this in [`wordpress/php-uploads.ini`](../wordpress/php-uploads.ini)). Leave `max_execution_time` at 30 s or more: a 60 MP photo now uploads in about 4 to 7 s and a 100 MP one in about 10 s on the test stack, and the plugin refuses a photo up front, with a plain message, if this server's speed means it could not finish inside the limit (see Image privacy, "Processing time"). Prefer a host that lets you set 60 s: the up-front check is deliberately conservative, so a slow host with 30 s refuses some very large photos that would have fit.
- **HTTPS only:** `WORDPRESS_URL` must be `https` (the build refuses anything else when `SITE_ENV=production`). Redirect HTTP to HTTPS and send HSTS.
- **Environment type:** leave `WP_ENVIRONMENT_TYPE` unset or `production`, and do not define `BOG_ALLOW_APP_PASSWORDS`. Never deploy from `wordpress/compose.yaml` or copy a local volume to production: both carry the local settings. Check that `BOG_ALLOW_APP_PASSWORDS` is absent from the production `wp-config.php`.
- **Login protection:** the login form is public, so add rate limiting before launch (host-level, e.g. fail2ban or a WAF rule on `wp-login.php`, or a limiter plugin) and delete the sample post and page WordPress creates, so no default content exists.
- **Administrator two-factor:** enable it for the administrator and the Photo Manager (WordPress.org "Two Factor" plugin).
- **No PHP in uploads:** uploads are re-encoded images, so nothing under `wp-content/uploads` should ever execute. On Apache the plugin writes `uploads/.htaccess` (denies `*.php`, `*.phtml`, `*.phar`, `*.pht`, `*.phps`, appended to any rules already there; it needs `AllowOverride All`, which the Docker image has and a test proves; with `AllowOverride None` it is silently ignored, and with only part of it Apache answers 500). On nginx or any host that ignores `.htaccess`, add this to the server block, **inside or before** the generic `location ~ \.php# Headless WordPress CMS

Miranda manages every photo on the site in WordPress. Eleventy stays the public site: at build time it reads the published photos from the WordPress REST API, downloads the originals, and turns them into the same optimised AVIF/WebP/JPEG as before. WordPress is never public-facing: its front end returns 404 and visitors never load anything from it.

```
WordPress (dashboard + REST, Docker locally)            Eleventy build
  galleries / page photos / media library  ── GET ──▶  config/cms.js       fetch + validate (public routes, no login)
  plugin: wordpress/beautyofgreyy-cms                  config/cms-media.js download originals → .cache/cms/<sha256>
                                                       config/photos.js    eleventy-img → .cache/img → _site/img
```

The client guide is [client-guide.md](client-guide.md). Photo export settings and the image pipeline are in [photos.md](photos.md).

## Local environment (Windows, PowerShell)

Needs Docker Desktop (running) and Node. Images are pinned: `wordpress:7.2.0-php8.4-apache`, `mysql:8.4.13` (8.4 LTS), `wordpress:cli-3.0.1-php8.4`.

| Task                                    | Command                                                      |
| --------------------------------------- | ------------------------------------------------------------ |
| First-time setup (idempotent)           | `npm run wp:setup`                                           |
| Start / stop (data is kept)             | `npm run wp:start` / `npm run wp:stop`                       |
| Status / logs                           | `npm run wp:status` / `npm run wp:logs`                      |
| WP-CLI                                  | `npm run wp:cli -- user list`                                |
| Build the site from local WordPress     | `$env:WORDPRESS_URL="http://localhost:8080"; npm run build`  |
| Preview that build                      | `npx http-server _site -p 4173 -c-1` → http://localhost:4173 |
| Back to placeholders (same terminal)    | `Remove-Item Env:WORDPRESS_URL`                              |
| Integration tests (own throwaway stack) | `npm run test:wp`                                            |

- Dashboard: http://localhost:8080/wp-admin/. `wp:setup` creates `wordpress/local.env` (gitignored) from [`wordpress/env.example`](../wordpress/env.example) with random passwords. Two accounts: `admin` (developer) and `photos` (Photo Manager, the account to test as).
- Only WordPress is published, on `127.0.0.1:8080`. MySQL has no host port.
- Named volumes: `beautyofgreyy-wp_db-data` (database), `beautyofgreyy-wp_wp-uploads` (photos), `beautyofgreyy-wp_wp-core` (WordPress files). No script deletes them. To wipe local WordPress completely (irreversible): `docker compose -p beautyofgreyy-wp -f wordpress/compose.yaml down -v`.
- The plugin is mounted read-only from the repo, so PHP edits apply on the next request. After changing roles or fixed entries, bump `BOG_CMS_VERSION` (it re-syncs once) or run `npm run wp:cli -- bog install`.
- Upgrading WordPress: change the image tag in `wordpress/compose.yaml`, `npm run wp:stop`, `docker volume rm beautyofgreyy-wp_wp-core`, `npm run wp:start`. Uploads and the database are separate volumes and are kept.
- `npm run test:wp` uses project `beautyofgreyy-wp-test` on port 8089 and removes it afterwards (`$env:WP_TEST_KEEP=1` keeps it for debugging). It never touches the development stack. Stop the dev stack while running `npm run check` on a low-memory machine: Docker's memory use has crashed WebKit tests.

## Content model (plugin `wordpress/beautyofgreyy-cms`)

No paid plugins and no third-party dependencies. Everything is core WordPress plus one small plugin (about 900 lines of PHP, comments included).

| Admin menu          | Post type     | Entries (fixed)                                                    | Photos                                                                                   |
| ------------------- | ------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Portfolio galleries | `bog_gallery` | `portraits` `couples` `lifestyle` `graduation` `creative` `events` | Core Gallery block (order, add, remove, alt, caption). Featured image = cover (optional) |
| Page photos         | `bog_slot`    | `hero` `about` `portrait-service` `commercial-service`             | Featured image. `commercial-service` is only required while commercial work is shown     |

- Nobody can create or delete these entries, not even an admin (`create_posts => do_not_allow`, no delete capability). Titles and slugs are fixed: titles reset on save, and slugs, which the site uses as keys, can't be changed (including through Quick Edit or REST). Galleries only allow Gallery and Image blocks, and an emptied gallery reopens with an empty Gallery block.
- Alt text: the value typed on the block wins; otherwise the Media Library alt is used. Saving a **published** gallery with a photo that has neither is refused server-side (`bog_missing_alt`, shown in the editor). Decorative uses are decided by the templates, not the client: the hero, service cards and gallery cover cards render `alt=""` because adjacent text labels them. The About portrait needs alt text (the build fails without it, and its edit screen warns).
- Public REST, read-only, no authentication: `/wp-json/wp/v2/bog-galleries` (`bog_photos[]`, `bog_cover`) and `/wp-json/wp/v2/bog-slots` (`bog_photo`). Unauthenticated requests only ever see `publish` entries. A photo is `{ id, src, filename, mime, width, height, sha256, alt, caption }`, where `src` is the cleaned original and `sha256` is its content hash. Broken or deleted attachments are left out.

## Eleventy configuration

| Variable               | Default  | Effect                                                                                     |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------ |
| `WORDPRESS_URL`        | (empty)  | Empty: labelled local placeholders, no WordPress needed. Set: **strict** WordPress mode.   |
| `SITE_ENV=production`  | (unset)  | Requires an `https` `WORDPRESS_URL`, so a missing variable can never publish placeholders. |
| `WORDPRESS_TIMEOUT_MS` | `15000`  | Per API request (downloads: 30 s, 50 MB max).                                              |
| `IMAGE_CACHE_DIR`      | `.cache` | Downloaded originals (`cms/`) and processed images (`img/`). Gitignored; never published.  |
| `SITE_COMMERCIAL`      | (unset)  | `true`/`false` overrides `services.commercial` in `site.json` (see architecture.md).       |

Strict mode fails the build, naming the gallery or photo, on: unreachable API, timeout, non-200, malformed JSON, missing pagination header, a photo URL on another host, redirects to another host, wrong content type, size over the limit, hash mismatch, an undecodable image, gallery photos without alt text, any unset page photo (the Commercial photo only while commercial work is shown), no gallery entries at all (plugin not active: run `wp bog install`), or no gallery with photos. Draft, private and unknown entries are skipped. The public API never returns drafts, so a hidden gallery and a deleted one look the same and are simply left out. Empty galleries are omitted, and a gallery without a cover uses its first photo. Home's Recent work shows up to three galleries: `FEATURED` (portraits, graduation, creative) first, then the others with photos in site order.

**Which gallery pages exist** (intended behavior, one rule): a `portfolio-<key>.html` page is built if and only if the gallery has at least one photo. Local placeholder mode populates all six galleries, so a local build has all six pages. WordPress mode builds only the populated ones, so a draft, deleted or empty gallery has no page, no card on `portfolio.html` and no link anywhere (`tests/cms-build.spec.js` checks every internal link in a partly populated build). The Playwright suite always runs against the local placeholder build: `playwright.config.js` blanks `WORDPRESS_URL`, `SITE_ENV`, `BOOKING_URL`, `FORMSPREE_ENDPOINT`, `IMAGE_CACHE_DIR` and `SITE_COMMERCIAL` for the web server, and `tests/helpers/build-env.js` does the same for tests that build the site themselves. Don't set `WORDPRESS_URL` to make the suite "use" WordPress: the CMS-backed builds are covered by `tests/cms-build.spec.js` (mocked) and `npm run test:wp` (real).

Code: [`config/cms.js`](../config/cms.js) (config, fetch, validation, `buildSiteContent`), [`config/cms-media.js`](../config/cms-media.js) (downloads), [`src/_data/photos.js`](../src/_data/photos.js) (wires them up), [`config/photos.js`](../config/photos.js) (pipeline, placeholders), [`src/portfolio-gallery.njk`](../src/portfolio-gallery.njk) (gallery pages).

## Security

- **Photo Manager role** (`bog_photo_manager`): `read`, `upload_files`, edit and publish galleries and page photos, and edit or delete photos (`bog_edit_media`, `bog_delete_media`). It has no access to posts, pages, plugins, themes, users, settings, tools, import/export or `unfiltered_html`. Attachments map to these photo-only capabilities, so the role never needs blog-post rights. All of this is enforced as capabilities, so REST, admin screens and AJAX behave the same (tested).
- **Deletion protection:** a photo used in any gallery (photo or cover) or page photo, in any status, cannot be deleted by anyone. This is denied as a capability, which hides Delete, and again inside `wp_delete_attachment`, which also covers WP-CLI. The Media Library shows "Used in" and "Alt text" columns.
- **Exposure:** anonymous REST access is an allow-list: only `/wp/v2/bog-galleries` and `/wp/v2/bog-slots` (and one item of each) answer without a login, matched case-insensitively. Everything else, including the `/wp-json/` index, posts, pages, types, taxonomies, media, users, comments, search, oEmbed and batch, returns 401, and a route added later is closed by default (`includes/hardening.php`). The front end, feeds, sitemaps and author archives return 404 with `noindex`. XML-RPC is off. Every upload folder has a 403 `index.php`. `DISALLOW_FILE_EDIT` and `DISALLOW_FILE_MODS` are set, so core updates come from the image, not the dashboard.
- **Passwords:** a gallery or page photo with a post password is still listed as published by WordPress, so its photo fields (`bog_photos`, `bog_cover`, `bog_photo`) come back empty; the build then omits the gallery (or, for a page photo, fails because the slot is unset). Never published by accident.
- **Application passwords are off** except on the local Docker stacks. They are long-lived REST credentials that survive a password change and skip login throttling and two-factor, and the build reads anonymously, so production needs none. They are enabled only when `WP_ENVIRONMENT_TYPE` is `local` **and** `wp-config.php` defines `BOG_ALLOW_APP_PASSWORDS` as `true` (`npm run wp:setup` sets it; the integration tests authenticate this way). Either one alone does nothing, and an unset environment type counts as `production`.
- **Build side:** no credentials at all. It only fetches from the configured origin, with limits and hash checks, and output escaping comes from Nunjucks autoescape and eleventy-img.
- **Secrets:** `wordpress/local.env` and `.cache/` are gitignored. In production, use an `https` WordPress URL and a unique strong password for each account. Free two-factor login (the WordPress.org "Two Factor" plugin) is recommended for both accounts.
- **Backups (production):** back up the database and the uploads folder (two volumes locally). Restoring both restores every gallery. Back up before each WordPress upgrade.

## Production requirements

Checklist for the production host (roadmap T23 and T28; self-hosted on the user's OptiPlex):

- **PHP:** 8.1 or newer with the `imagick` and `fileinfo` extensions, and `exif` is not needed. Without Imagick every upload is refused on purpose. The plugin no longer relies on `fileinfo` for safety, but WordPress still uses it to pick the right extension.
- **ImageMagick policy** (`/etc/ImageMagick-*/policy.xml`): allow-list rather than block-list, as defence in depth beside the plugin's explicit decoders: `<policy domain="coder" rights="none" pattern="*"/>`, then `<policy domain="coder" rights="read|write" pattern="{JPEG,JPG,PNG,WEBP}"/>`, `<policy domain="delegate" rights="none" pattern="*"/>` and `<policy domain="path" rights="none" pattern="@*"/>`. After editing, check with `magick -list policy` and confirm an upload still produces JPEG, PNG and WebP sizes. The plugin cannot raise ImageMagick's own limits: Debian's default policy allows about 16,000 px per side and 128 MP, so on a stock Debian host raise `width`, `height` and `area` to 20KP and 110MP in the same file, or photos between those figures pass the plugin and then fail with "could not be read".
- **PHP upload limits:** PHP's defaults (`upload_max_filesize` 2 MB, `post_max_size` 8 MB, `memory_limit` 128 MB) refuse a real camera file before WordPress runs, although the plugin accepts up to 50 MB. Set `upload_max_filesize = 64M`, `post_max_size = 64M` and `memory_limit = 256M` (the local stack does this in [`wordpress/php-uploads.ini`](../wordpress/php-uploads.ini)). Leave `max_execution_time` at 30 s or more: a 60 MP photo now uploads in about 4 to 7 s and a 100 MP one in about 10 s on the test stack, and the plugin refuses a photo up front, with a plain message, if this server's speed means it could not finish inside the limit (see Image privacy, "Processing time"). Prefer a host that lets you set 60 s: the up-front check is deliberately conservative, so a slow host with 30 s refuses some very large photos that would have fit.
- **HTTPS only:** `WORDPRESS_URL` must be `https` (the build refuses anything else when `SITE_ENV=production`). Redirect HTTP to HTTPS and send HSTS.
- **Environment type:** leave `WP_ENVIRONMENT_TYPE` unset or `production`, and do not define `BOG_ALLOW_APP_PASSWORDS`. Never deploy from `wordpress/compose.yaml` or copy a local volume to production: both carry the local settings. Check that `BOG_ALLOW_APP_PASSWORDS` is absent from the production `wp-config.php`.
- **Login protection:** the login form is public, so add rate limiting before launch (host-level, e.g. fail2ban or a WAF rule on `wp-login.php`, or a limiter plugin) and delete the sample post and page WordPress creates, so no default content exists.
- **Administrator two-factor:** enable it for the administrator and the Photo Manager (WordPress.org "Two Factor" plugin).
  (nginx uses the first matching regex location): `location ^~ /wp-content/uploads/ { location ~* \.(php[0-9]?|phtml|phar|pht|phps)(/|$) { deny all; } }`. Check by placing a `.php` file in uploads and requesting it: it must answer 403, not run and not 500 (roadmap T23 acceptance).
- **Updates and backups:** see Security above. Run `npm run test:wp` after any plugin change, and `npm audit` before merges.

## Image privacy

Standard WordPress serves every original upload at a public, guessable `/wp-content/uploads/YYYY/MM/name.jpg` URL, with its camera EXIF intact (GPS included). Stripping metadata at the Eleventy end would not protect those files. So the plugin cleans each upload **while it is still a temporary file**, before WordPress moves it into the public folder or makes resized copies:

- Only JPEG, PNG and WebP are accepted. The real format is read from the file's own header (independent of its name, the browser's type and PHP's `fileinfo`) and must match, and ImageMagick is told which decoder to use (`JPEG:`, `PNG:` or `WEBP:`), so it never guesses from the bytes and cannot open an SVG, MVG or PostScript file renamed to `.jpg`. Uploads fail closed if Imagick is missing.
- **Processing time:** WordPress resizes every upload inside the request, and each resize filters the full photo. Measured on a 60 MP photo, the default setup took 28 s (about 10 s for the `-scaled` copy, 2 s for each of six sizes) against PHP's 30 s limit, and a 100 MP photo, the documented maximum, was killed. The site only uses the cleaned original, so the plugin makes only `thumbnail`, `medium` and `large` (what the Media Library and editor show) and no `-scaled` copy (`big_image_size_threshold` off, `intermediate_image_sizes_advanced` filtered). The original is cleaned exactly as before and every copy that is made still inherits a clean original. Resizing costs 2.8 to 4.4 times the cleaning pass whatever the photo shows, so the plugin times its own cleaning (in CPU time, the unit PHP's limit counts) and, if 7 times that cannot fit `max_execution_time`, refuses the photo with "too large for this server to finish processing within its time limit" before WordPress creates anything. Without this, a timeout is a PHP fatal: an HTML "critical error", an email to the admin, and a half-processed item in the Media Library. Tradeoffs: the factor 7 comes from measurements on one stack (re-measure it if the host or ImageMagick changes), the check refuses some photos a slow host could just have finished, and with no `-scaled` copy the admin's image editor opens the full original (up to 110 MP) when someone edits a photo, which is slower but only affects logged-in users.
- Size limits are checked from the header, before decoding: at most 20,000 px on the longest side, 110 megapixels (a 100 MP medium-format photo is about 102 MP) and 50 MB after cleaning, the same limits the site build enforces, so an accepted upload can never fail a build. ImageMagick is also capped at 512 MiB memory, 1 GiB map and 4 GiB disk. Anything refused or unreadable gets a plain message and its temporary file is deleted.
- The EXIF orientation is applied to the pixels.
- EXIF (GPS, serials, owner), IPTC, XMP, comments and parsed properties are removed, along with the PNG text and date chunks.
- The ICC colour profile is kept, and is re-attached to PNG copies because WordPress drops it.
- The API never returns `image_meta`.

Integration tests check the actual stored original and every generated size. The published site only serves Eleventy's re-encoded output (also metadata-free, tested), never WordPress URLs.

**Remaining exposure:** the cleaned originals are still public at their uploads URL, including photos uploaded but never published, because URLs follow a year/month/filename pattern. Don't upload anything that must stay private. Any file uploaded before the plugin was active is not cleaned.

## Troubleshooting

| Symptom                                                      | Cause and fix                                                                                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker ... cannot find the file specified` / elevated       | Docker Desktop isn't running. Start it and wait for "Engine running".                                                                        |
| Build: `WordPress is unreachable` / `timed out`              | `npm run wp:start`. Check http://localhost:8080/wp-json/. Large first downloads: raise `WORDPRESS_TIMEOUT_MS`.                               |
| Build: `Page photo "…" is not set`                           | Set it under **Page photos** (all four are required).                                                                                        |
| Build: `No published gallery has photos yet`                 | Add photos to at least one gallery and click Save.                                                                                           |
| Build: `… has no alt text` / `About portrait needs alt text` | Add the alt text in WordPress (block sidebar or Media Library).                                                                              |
| Build: `sha256 does not match`                               | The file changed after WordPress hashed it, or a proxy altered it. Re-upload the photo. A stale CDN must not rewrite `/wp-content/uploads/`. |
| Upload refused: "Only photos can be uploaded"                | HEIC, GIF, SVG and others are not accepted. Export as JPEG (see client guide).                                                               |
| Gallery editor opens blank or shows "No title"               | The plugin isn't active: `npm run wp:cli -- plugin activate beautyofgreyy-cms`.                                                              |
| Photos look stale after a change                             | Changes need a rebuild. The cache is content-addressed, so stale output means the build didn't run. Delete `.cache/` to force a cold build.  |
| WebKit tests crash during `npm run check`                    | Memory pressure from Docker: `npm run wp:stop` first.                                                                                        |

## Next milestone: automatic rebuilds

Not implemented yet (out of scope). The integration is ready for it:

1. Host WordPress over `https` (self-hosted on the OptiPlex: roadmap T27-T28).
2. Add the `WORDPRESS_URL` repository variable, and set `SITE_ENV: production` and `WORDPRESS_URL: ${{ vars.WORDPRESS_URL }}` on the deploy build step (proposed, not yet applied).
3. On save of a gallery or page photo, have the plugin call GitHub's `repository_dispatch` with a fine-grained token stored in `wp-config.php`. Add that event as a `deploy.yml` trigger.
4. Persist `.cache/` with `actions/cache` (key on `package-lock.json`) so CI only processes new photos.

### How a publish will trigger a rebuild (first design, not enabled; the sender is open as roadmap D12)

The site is static: WordPress never serves visitors, so a change only reaches the live site when `deploy.yml` runs again and rebuilds from the then-current WordPress content. The chain:

1. Miranda clicks **Save** on a gallery or page photo (the plugin hooks `save_post` for those post types, ignoring autosaves and revisions).
2. The plugin sends `POST https://api.github.com/repos/joshua-algee/beautyofgreyy/dispatches` with `{"event_type": "wordpress-content-changed"}` and a **fine-grained personal access token** limited to this one repository with only the permission needed to create dispatch events (Contents: read and write is what GitHub requires for this endpoint, so treat the token as sensitive). It lives in `wp-config.php` as a constant, never in the database, the repo or the admin UI.
3. `deploy.yml` gains `repository_dispatch: types: [wordpress-content-changed]` next to its `push` trigger. A `repository_dispatch` run always uses the workflow file on the **default branch** (`main`), which is what we want for a production deploy.
4. The workflow runs the same `check`, `build`, `deploy`, `smoke` chain. The build step sets `SITE_ENV: production` and `WORDPRESS_URL: ${{ vars.WORDPRESS_URL }}` so a missing or invalid content fails the build instead of publishing placeholders (roadmap T29).

Design points to settle when this is built:

- **Debounce.** Saving five photos in a row would fire five dispatches. The `pages` concurrency group (no cancel) already queues deploys one at a time, but the plugin should still coalesce, e.g. schedule a single dispatch with `wp_schedule_single_event` a few minutes after the last save.
- **Failure visibility.** A strict build that fails on bad content (missing alt text, hash mismatch) leaves the old site live. Miranda won't see the red run, so decide who is notified (GitHub emails the repo owner on failed workflow runs by default).
- **Token blast radius.** If WordPress is compromised, the token can trigger rebuilds (and, because of the Contents permission, write to the repo). Mitigate with a 90-day expiry, a single-repo scope, branch protection on `main` (already on), and rotation in `docs/cms.md` once hosting exists. A safer variant is a tiny relay (serverless function) that holds the token and accepts only a signed request from WordPress.
- **Fallback.** A scheduled nightly rebuild (`schedule:` cron) is a cheap safety net if a dispatch is lost, and `workflow_dispatch` already allows a manual rebuild.
- Enable only after production WordPress hosting exists. Until then none of this is configured and the deploy build deliberately stays on placeholders.
