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
| Page photos         | `bog_slot`    | `hero` `about` `portrait-service` `commercial-service`             | Featured image                                                                           |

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

Strict mode fails the build, naming the gallery or photo, on: unreachable API, timeout, non-200, malformed JSON, missing pagination header, a photo URL on another host, redirects to another host, wrong content type, size over the limit, hash mismatch, an undecodable image, gallery photos without alt text, any unset page photo, or no gallery with photos. Draft, private and unknown entries are skipped. Empty galleries are omitted, and a gallery without a cover uses its first photo.

Code: [`config/cms.js`](../config/cms.js) (config, fetch, validation, `buildSiteContent`), [`config/cms-media.js`](../config/cms-media.js) (downloads), [`src/_data/photos.js`](../src/_data/photos.js) (wires them up), [`config/photos.js`](../config/photos.js) (pipeline, placeholders), [`src/portfolio-gallery.njk`](../src/portfolio-gallery.njk) (gallery pages).

## Security

- **Photo Manager role** (`bog_photo_manager`): `read`, `upload_files`, edit and publish galleries and page photos, and edit or delete photos (`bog_edit_media`, `bog_delete_media`). It has no access to posts, pages, plugins, themes, users, settings, tools, import/export or `unfiltered_html`. Attachments map to these photo-only capabilities, so the role never needs blog-post rights. All of this is enforced as capabilities, so REST, admin screens and AJAX behave the same (tested).
- **Deletion protection:** a photo used in any gallery (photo or cover) or page photo, in any status, cannot be deleted by anyone. This is denied as a capability, which hides Delete, and again inside `wp_delete_attachment`, which also covers WP-CLI. The Media Library shows "Used in" and "Alt text" columns.
- **Exposure:** anonymous REST access to media, users, comments and search returns 401 (matched case-insensitively). The front end, feeds, sitemaps and author archives return 404 with `noindex`. XML-RPC is off. Every upload folder has a 403 `index.php`. `DISALLOW_FILE_EDIT` and `DISALLOW_FILE_MODS` are set, so core updates come from the image, not the dashboard.
- **Build side:** no credentials at all. It only fetches from the configured origin, with limits and hash checks, and output escaping comes from Nunjucks autoescape and eleventy-img.
- **Secrets:** `wordpress/local.env` and `.cache/` are gitignored. In production, use an `https` WordPress URL and a unique strong password for each account. Free two-factor login (the WordPress.org "Two Factor" plugin) is recommended for both accounts.
- **Backups (production):** back up the database and the uploads folder (two volumes locally). Restoring both restores every gallery. Back up before each WordPress upgrade.

## Image privacy

Standard WordPress serves every original upload at a public, guessable `/wp-content/uploads/YYYY/MM/name.jpg` URL, with its camera EXIF intact (GPS included). Stripping metadata at the Eleventy end would not protect those files. So the plugin cleans each upload **while it is still a temporary file**, before WordPress moves it into the public folder or makes resized copies:

- Only JPEG, PNG and WebP are accepted. Uploads fail closed if Imagick is missing.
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

1. Host WordPress over `https` (a cost decision; see roadmap).
2. Add the `WORDPRESS_URL` repository variable, and set `SITE_ENV: production` and `WORDPRESS_URL: ${{ vars.WORDPRESS_URL }}` on the deploy build step (proposed, not yet applied).
3. On save of a gallery or page photo, have the plugin call GitHub's `repository_dispatch` with a fine-grained token stored in `wp-config.php`. Add that event as a `deploy.yml` trigger.
4. Persist `.cache/` with `actions/cache` (key on `package-lock.json`) so CI only processes new photos.
