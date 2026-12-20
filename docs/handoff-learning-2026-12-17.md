# Learning handoff: the Beauty of Grey (Beautyofgreyy) project

Written 2026-12-17 for an AI tutor with **no access to the repository**. The goal is to let the tutor teach the whole system to its owner from first principles. Everything below was read from the repo on 2026-12-17. No application code was changed to produce it, and no secrets are included.

**Trust levels used in this document**

- **Read**: I read the file this session and quote or paraphrase it.
- **Per docs**: the repo's own docs state it, and I did not re-run it. Test counts and Lighthouse scores are in this group. I ran no tests or builds while writing this.
- **Unverified**: nothing here is guessed, but anything marked this way could not be confirmed from the files.

---

## 1. What the project is

A marketing website for **Beautyofgreyy Photography** (photographer Miranda Grey Yax) at `beautyofgreyy.com`. Tagline: "Beauty in the in-between."

- **Public site**: a fully static site. Eleventy 3 (a static site generator) renders Nunjucks templates into plain HTML. Plain CSS (one file), plain JavaScript (one small file), no client framework. Hosted on GitHub Pages.
- **Photo management**: a **headless WordPress** that Miranda uses to upload, order and caption photos. WordPress never serves visitors. At build time Eleventy reads WordPress's public REST API, downloads the photos, optimises them, and bakes them into static HTML.
- **Booking**: an on-site form that POSTs to **Formspree** (a hosted form-to-email service). There is no backend of our own.
- **Owner/developer**: the user (GitHub `joshua-algee`), working with Claude Code. Repo: `joshua-algee/beautyofgreyy`. Windows 11 machine, no Python.

Mental model in one line: **WordPress (content) → Eleventy build (compile) → `_site/` (static files) → GitHub Pages (serve), with Formspree handling the one dynamic thing (the booking form).**

---

## 2. Status at a glance

| Area                                                                             | State                                                                                            | Source              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------- |
| Eleventy site, 9+ pages, design ("the tonal range", refined to one paper ground) | **Done, uncommitted** on branch `redesign`, awaiting the user's visual review                    | roadmap, git status |
| Photo pipeline (AVIF/WebP/JPEG, caching, metadata stripped)                      | Done                                                                                             | Read                |
| Headless WordPress plugin + Eleventy CMS client                                  | Done and tested locally                                                                          | Read                |
| Booking form (Formspree)                                                         | Code done. **Live email delivery to Miranda never confirmed** (needs one manual TEST submission) | booking.md          |
| CI (lint + Playwright) and deploy-to-Pages workflow                              | Done. `deploy.yml` has run successfully since 2026-11-26                                         | ci-cd.md            |
| Commercial photography                                                           | **Deliberately switched off** (reversible flag)                                                  | Read                |
| **Production WordPress hosting** (T20)                                           | **Not started.** Blocked on a user decision (D8, a recurring cost)                               | roadmap             |
| Auto-rebuild when Miranda publishes                                              | **Designed only, not built**                                                                     | cms.md              |
| `SITE_ENV: production` enforced in `deploy.yml` (D9)                             | **Not applied.** Until then deploys use placeholders                                             | roadmap             |
| SEO (titles done; sitemap, robots, Open Graph, JSON-LD, favicon, 404 page)       | **Not done** (T15)                                                                               | CLAUDE.md           |
| Accessibility/performance manual pass (T16), CSP/hardening (T17), release (T18)  | Not started                                                                                      | roadmap             |
| Real photographs                                                                 | **None yet.** Every build uses labelled placeholders                                             | roadmap             |

**Important honesty note:** the live site at `beautyofgreyy.com` currently shows placeholder photos. The git working tree on `redesign` contains a large uncommitted body of work (about 55 modified and 30 untracked files: CI/CD hardening, WordPress hardening, the redesign, services switch, tests). Nothing from this pass has been committed, pushed or deployed. The `main` branch is protected and **every merge to `main` needs the user's fresh approval**.

Test status, per docs (2026-12-16, before the last design refinement): `npm run check` green with 340 passed, 40 skipped, 0 failed; `npm run test:wp` 42 pass. After the 2026-12-17 redesign the docs say a full `npm run check`, `npm run test:wp` and a Lighthouse pass were still to be re-run (Lighthouse was reported as Accessibility 100, Best Practices 96 for the missing favicon, SEO 100, CLS 0).

---

## 3. Technology stack and dependencies

Runtime: **Node 26.13.1**, pinned in `.nvmrc` (CI reads it too). ES modules (`"type": "module"`). Everything below is a `devDependency`; nothing ships to the browser except built HTML/CSS/JS/fonts/images.

| Package                                                                          | Role                                                                                                                   |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `@11ty/eleventy` ^3.1.8                                                          | Static site generator. Pinned to 3.x on purpose (Eleventy 4 / "Build Awesome" is alpha).                               |
| `@11ty/eleventy-img` ^7.1.1                                                      | Responsive image generation (AVIF/WebP/JPEG at several widths)                                                         |
| `sharp` ^0.35.6                                                                  | Native image library (eleventy-img uses it; also used to validate downloads and in tests). Strips EXIF/GPS by default. |
| `@playwright/test` ^1.66, `@axe-core/playwright`                                 | End-to-end tests and accessibility checks                                                                              |
| `eslint` 10, `stylelint` 18 (+standard config), `prettier` 3, `html-validate` 11 | Linting/formatting; HTML is validated on the **built** output                                                          |
| `http-server`                                                                    | Serves `_site/` for tests                                                                                              |

Other tooling: Docker Desktop (local WordPress 7.2 / PHP 8.4 / MySQL 8.4.13 / WP-CLI 3.0.1, all pinned), GitHub Actions (every action pinned to a commit SHA), GitHub Pages, Formspree, Dependabot. Fonts are self-hosted WOFF2: **Brygada 1918** (serif, for Miranda's voice) and **Schibsted Grotesk** (sans, for facts/navigation), both OFL-licensed in `src/fonts/`.

Claude Code project setup (not part of the website): `.claude/` holds rules, an edit hook that Prettier-formats and lints each edited file, five read-only reviewer agents (frontend, QA, security, devops, site-auditor), a `brand` skill and a `verify` skill. `CLAUDE.md` is the standing instruction file.

---

## 4. Directory structure (annotated)

```
CNAME                      custom domain for Pages; never edit
eleventy.config.js         input src/, output _site/, shortcodes, filters, image publish hook
package.json               scripts (see section 11)
playwright.config.js       desktop-chromium + mobile-webkit, builds + serves _site on :4173
playwright.wp.config.js    separate config for the real-WordPress integration tests
.nvmrc                     Node version pin
CLAUDE.md                  durable instructions for the AI assistant
config/                    pure, unit-tested logic used by the build (not templates)
  cms.js                   resolve WordPress config, fetch + validate the REST API, buildSiteContent
  cms-media.js             download originals into a content-addressed cache, verify hash
  photos.js                eleventy-img pipeline, per-layout presets, placeholders, publish step
  gallery.js               photo composition: gallery rows, home "print row", shapes, counts
  booking.js               resolve booking destination, build CTA attributes
  booking-form.js          allowed form values and prefill query params
  formspree.js             validate the Formspree endpoint
  services.js              commercial on/off switch
src/                       ONLY this (plus CNAME) ships
  _data/                   global template data
    site.json              bookingUrl, formspreeEndpoint, services.commercial
    photos.js              the single source of all photos (WordPress or placeholders)
    booking.js bookingForm.js formspree.js services.js   thin wrappers over config/*
  _includes/layouts/       base.njk (head+footer), page.njk (inner pages: nav + h1 + intro)
  _includes/partials/      nav.njk, footer.njk
  index.njk about.njk pricing.njk commercial.njk portfolio.njk booking.njk thank-you.njk
  portfolio-gallery.njk    paginates into /portfolio-<key>.html, one per non-empty gallery
  commercial.11tydata.js   skips writing the page while commercial is off
  style.css                the only stylesheet (~1,570 lines), tokens on :root
  script.js                mobile nav toggle + booking form logic (~135 lines)
  fonts/                   WOFF2 + licences
wordpress/
  compose.yaml             local Docker stack (WordPress, MySQL, one-off WP-CLI)
  php-uploads.ini          raises PHP upload limits locally
  env.example              template; scripts/wp.mjs writes the gitignored local.env
  beautyofgreyy-cms/       the plugin (about 1,000 lines of PHP, tabs for indentation)
    beautyofgreyy-cms.php  bootstrap, BOG_CMS_VERSION, WP-CLI `bog install`
    includes/role.php content.php admin.php privacy.php deletion.php hardening.php
scripts/
  wp.mjs                   npm run wp:* wrapper around docker compose
  smoke.mjs                post-deploy HTTP smoke test (no dependencies)
tests/                     Playwright specs against the built site + mocked WordPress
tests-wp/                  Playwright specs against REAL WordPress in throwaway Docker
.github/workflows/         ci.yml, deploy.yml; dependabot.yml
docs/                      architecture, cms, booking, ci-cd, design, photos, roadmap, audit, client-guide
.claude/                   assistant rules, agents, skills, hooks
.cache/  _site/            generated, gitignored (images cache, build output)
```

---

## 5. Architecture and data flow

### 5.1 The big picture

```
 Miranda                 WordPress (Docker locally; hosting TBD)           Eleventy build (Node)                 Visitors
 uploads/orders  ──▶  plugin: galleries, page photos, role,   ──GET──▶  config/cms.js  fetch+validate      ┌─▶ GitHub Pages serves _site/
 photos               upload cleaning, hardening, public REST          config/cms-media.js download        │      │
                                                                       config/photos.js eleventy-img       │      ▼
 Visitor books ──▶ src/script.js fetch POST ──▶ Formspree ──▶ email to Miranda            _site/ ───────────┘   booking form POST → Formspree
```

Key principle: **WordPress is a content editor only**. The public site has no runtime dependency on it. If WordPress is down, the live site is unaffected. A change in WordPress reaches the live site only when a new build runs (currently by merging to `main`; automatic rebuild is designed but not built).

### 5.2 Build-time data flow, step by step

1. `npm run build` empties `_site/` and runs Eleventy.
2. Eleventy loads global data. The important file is `src/_data/photos.js`. It calls `resolveCmsConfig(process.env)`:
   - `WORDPRESS_URL` empty → **local mode**: labelled SVG placeholders (`localContent()` in `config/photos.js`: 4 page photos, six galleries of 3-4 photos in mixed shapes).
   - `WORDPRESS_URL` set → **WordPress mode, strict**: fetch, validate, download. Any problem fails the build.
   - `SITE_ENV=production` with no `WORDPRESS_URL` → throws, so a missing variable can never publish placeholders.
3. In WordPress mode: `fetchCmsContent` pages through `/wp-json/wp/v2/bog-galleries` and `/bog-slots` (anonymous, `status=publish`), validates every photo, then `downloadPhoto` fetches each distinct original (4 at a time), checks origin, content type, size, **sha256** and that the bytes decode as the declared image type, and stores it at `.cache/cms/<sha256>.<ext>`.
4. `buildSiteContent` turns raw content into what templates render: non-empty galleries (cover falls back to first photo), the home "Recent work" selection (up to three, `portraits`, `graduation`, `creative` preferred), and the page photos.
5. Templates call the `{% photo item, "preset" %}` shortcode. `config/photos.js` runs eleventy-img into `.cache/img` and returns a `<picture>` with correct `sizes`.
6. After the build, `eleventy.after` copies only the images this build used from `.cache/img` into `_site/img` and deletes stale ones.
7. `_site/` is the artifact. Only `src/` plus `CNAME` can ship, so `package.json`, `CLAUDE.md` and `README.md` can't leak (a test checks this).

### 5.3 Source excerpts that carry the design

**Fail-closed source selection** (`config/cms.js`):

```js
export function resolveCmsConfig(env) {
  const raw = (env.WORDPRESS_URL ?? "").trim();
  const production = env.SITE_ENV === "production";
  if (!raw) {
    if (production)
      throw new CmsError(
        "SITE_ENV=production needs WORDPRESS_URL: refusing to publish placeholder photos.",
      );
    return { mode: "local" };
  }
  // ... URL must be https (http only for localhost), no credentials/query/hash
  return {
    mode: "wordpress",
    baseUrl,
    origin,
    timeoutMs: Number(env.WORDPRESS_TIMEOUT_MS) || 15_000,
  };
}
```

**Strict photo validation** (`config/cms.js`): checks `src` is on the WordPress origin, mime is JPEG/PNG/WebP, width/height are integers 1-20,000, `sha256` is 64 hex characters, and (for gallery photos) alt text is non-empty. Fetches use `redirect: "error"` and a timeout, and a missing `X-WP-TotalPages` header is fatal.

**Content-addressed download** (`config/cms-media.js`): cache file name is the hash WordPress reported, so an unchanged photo is never refetched and a replaced photo (new hash) always is; the write goes through a temp file then `renameSync` so a half-written file is never cached.

**Image pipeline** (`config/photos.js`): one encoding config, per-layout presets whose `sizes` mirror the CSS.

```js
export const IMAGE_OPTIONS = {
  formats: ["avif", "webp", "jpeg"],
  sharpAvifOptions: { quality: 55 },
  sharpWebpOptions: { quality: 75 },
  sharpJpegOptions: { quality: 80, mozjpeg: true },
};
// presets: hero, print, card, aboutSmall, about, strip, plateWide, plateSingle, plateIntimate, platePair
// "natural: true" presets keep the photo's own shape (class photo-natural); others crop to a CSS box (class photo).
```

Never pass `keepMetadata`/`withMetadata`: Sharp strips EXIF/GPS by default, and that is a hard user requirement (no private metadata in published images).

**Template usage** (`src/index.njk`): `{% photo photos.slots.hero, "hero", "" %}` (empty string = decorative). `{% photo p, preset, null, isFirst %}` marks the page's LCP image eager with `fetchpriority="high"`.

**Gallery layout algorithm** (`config/gallery.js`): never reorders photos (DOM order = Miranda's order). Two consecutive same-shape portraits/squares within 12% of the same aspect ratio become a "pair" row; a landscape gets a full-width row; lone portraits/squares alternate "start"/"end" with every third "intimate" (smaller). `printRow` sizes home covers at a shared height in proportion to shape. `stripPhotos`, `photoCount` ("1 photograph", "12 photographs") and `shapeOf` complete the helpers.

**Services switch** (`config/services.js` + `src/commercial.11tydata.js`): `site.json` `"services": {"commercial": false}`, override `SITE_COMMERCIAL=true|false`; anything not boolean throws. While off, the template computes `permalink: false` (the page isn't written), nav/footer/home/pricing references vanish, and the WordPress "Commercial photo" slot is no longer required, but WordPress content is never deleted.

**Booking CTAs** (`config/booking.js`): one config decides every "Book" link. Empty `bookingUrl` → on-site `booking.html`. A valid `https://` URL → all CTAs go there with `rel="external noopener noreferrer"`. Invalid → build fails. `booking.attrs` for generic CTAs; `booking.attrsFor({ package: "Mini Session" })` appends validated query params (only on the on-site form). Templates must never hardcode `booking.html`.

### 5.4 Runtime (browser) behavior

`src/script.js` (loaded with `defer`, each feature guarded):

- **Nav toggle**: "Menu" button toggles `.open` and `aria-expanded`; Escape closes and returns focus. The label stays "Menu" in both states (WCAG 2.5.3).
- **Booking form**: reads `?package=` from the URL and preselects a `<select>` option only if it matches one of that select's own options case-insensitively (anything else ignored, never personal data). On submit it `fetch`-POSTs `FormData` to the form's `action` (the Formspree URL) with `Accept: application/json`, ignores double-submits, shows `Sending...`, and on `response.ok` resets and navigates to `thank-you.html`. On error it keeps the visitor's answers and shows either Formspree's validation messages ("Please check your details: ...") or a generic error. With JS off, the form falls back to a normal HTML POST to Formspree.
- Form fields: name, phone, email (optional, used as reply-to), package (optional), possible dates (free text), location, details, `_subject`, `_gotcha` (honeypot). Required: name, phone, possible dates. The "type of shoot" field was removed by the user on 2026-12-17; old `?type=` links are ignored.
- The form contract with the script: ids `#booking-form`, `#submit-button`, `#form-status`. Changing them breaks submission and tests.

### 5.5 Pages and URLs

URLs deliberately keep the `.html` suffix (GitHub Pages can't 301, so clean URLs would need stub redirects). Every `.njk` page sets an explicit `permalink`. Pages: `/index.html`, `/about.html`, `/pricing.html`, `/portfolio.html`, `/portfolio-<key>.html` (portraits, couples, lifestyle, graduation, creative, events, one per **non-empty** gallery), `/booking.html`, `/thank-you.html` (noindex), and `/commercial.html` only while commercial is on. Gallery pages are flat rather than in a folder because all internal links are relative.

Layouts: `base.njk` renders `<head>` and footer; `page.njk` adds nav plus the page's only `h1` and optional intro. Nav and footer are partials edited once. Exactly one `h1` per page. No inline scripts or styles.

**Business facts (read from `src/pricing.njk`)**: Full Session $200 (35+ edited images, 2-3 week turnaround); Mini Session $125 (15+ edited images, 1 week turnaround); travel fee may apply when round-trip travel exceeds 40 minutes; commercial starting at $100/hour (currently hidden). These are hardcoded in templates today; the roadmap's T2 ("move all facts into `_data`") is **not done**. Never invent or round them.

---

## 6. The headless WordPress system

### 6.1 Content model

The plugin `wordpress/beautyofgreyy-cms` (no third-party plugins, no paid plugins) registers two custom post types with **fixed** entries nobody can create or delete (`create_posts => do_not_allow`):

| Post type                             | REST base       | Entries                                                  | Photos                                                                                |
| ------------------------------------- | --------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `bog_gallery` ("Portfolio galleries") | `bog-galleries` | `portraits couples lifestyle graduation creative events` | Core Gallery block: order, add, remove, alt, caption. Featured image = optional cover |
| `bog_slot` ("Page photos")            | `bog-slots`     | `hero about portrait-service commercial-service`         | Featured image                                                                        |

Titles reset on save; slugs (the keys the site uses) can't change. Galleries only allow Gallery and Image blocks. The plugin exposes extra REST fields `bog_photos[]`, `bog_cover` and `bog_photo`. A photo is `{ id, src, filename, mime, width, height, sha256, alt, caption }`, where `src` is the cleaned original and `sha256` its content hash. Alt text is enforced server-side: saving a published gallery with an alt-less photo is refused (`bog_missing_alt`).

### 6.2 Security and privacy design (the reasoning matters)

- **Role**: `bog_photo_manager` has only `read`, `upload_files`, edit/publish for the two post types, and photo-only media caps. No posts, pages, plugins, users, settings or `unfiltered_html`. All of it is enforced as capabilities, so REST, admin screens and AJAX behave identically. Known WordPress quirk handled in `role.php`: a custom post type whose only menu item is its list makes core drop the submenu, causing "not allowed to access this page" for non-admins.
- **Upload cleaning** (`privacy.php`): WordPress serves every original at a public, guessable `/wp-content/uploads/YYYY/MM/name.jpg`, with camera EXIF (GPS, serial numbers) intact. Stripping only in Eleventy wouldn't protect those URLs, so the plugin cleans each upload **while it is still a temp file**, before WordPress moves it or makes copies. Only JPEG/PNG/WebP accepted; the real type is sniffed from header bytes and must match; ImageMagick is told which decoder to use (so an SVG/PostScript renamed `.jpg` can't be opened); fails closed if Imagick is missing; size limits 20,000 px side, 110 MP, 50 MB (kept identical to the build's limits so an accepted upload can't fail a build); EXIF orientation is applied, EXIF/IPTC/XMP/comments removed, ICC profile kept.
- **Processing time**: WordPress resizes inside the request. At 60 MP the default setup took 28 s against PHP's 30 s limit. So the plugin makes only thumbnail/medium/large (no 2560 px `-scaled` copy), times its own cleaning in CPU seconds, and refuses a photo up front if `7 x cleaning time` can't fit `max_execution_time` (the 7 is empirical, from one stack).
- **Deletion protection** (`deletion.php`): a photo used in any gallery, cover or page slot can't be deleted by anyone (capability-level, plus inside `wp_delete_attachment`, so WP-CLI too).
- **Hardening** (`hardening.php`): front end, feeds, sitemaps and author archives 404 with noindex; anonymous REST for media, users, comments, search and oEmbed returns 401; XML-RPC off; upload folders get a 403 `index.php`; `DISALLOW_FILE_EDIT/MODS` set. Application passwords are off unless **both** `WP_ENVIRONMENT_TYPE=local` and `BOG_ALLOW_APP_PASSWORDS=true` (set only by the local Docker setup; tests authenticate with them).
- **Build side holds no credentials**: it reads the public API only, so no secret lives in CI.
- **Accepted remaining exposure**: cleaned originals, including never-published uploads, stay publicly reachable at their uploads URL (year/month/filename pattern). Don't upload anything that must stay private.
- Plugin versioning gotcha: role caps and seeded entries live in the database and re-sync only when `BOG_CMS_VERSION` changes. Bump it with any role or fixed-entry change.

### 6.3 Local environment

Docker Compose (`wordpress/compose.yaml`) with pinned images, WordPress published only on `127.0.0.1:8080`, MySQL with no host port, three named volumes (database, uploads, core). The plugin is mounted read-only so PHP edits apply on the next request. `npm run wp:setup` (idempotent) writes a gitignored `wordpress/local.env` with random passwords and creates two accounts: `admin` (developer) and `photos` (the Photo Manager, the one to test as). Build against it with `WORDPRESS_URL=http://localhost:8080 npm run build`.

---

## 7. Design system

Source of truth: `docs/design.md` and `src/style.css` tokens.

- **Direction ("the tonal range", refined 2026-12-17)**: the first pass used nine grey tones that darkened/lightened across pages; the user rejected it. The refinement uses **one warm paper ground** everywhere (`--ground #f1efeb`, ink `--fg #161513`, `--muted #56514b`), hairline rules, no accent colour, restrained type (`--h1` 36-56px etc.), and margins `--pad: clamp(24px, 6vw, 112px)` with a `--max: 1600px` frame. Pricing and Booking were the pages the user liked and became the reference.
- **Anti-patterns banned** (and tested in places): eyebrow labels above headings, all-caps labels, `→` in link text, per-section CTA bands, gradients over photos, shadows, hover lifts, scroll reveals, rounded corners, load animation.
- **Photos**: boxed slots crop around the centre; gallery pages show every photo whole at its own shape and at most 88vh tall.
- **Accessibility**: skip link, global `:focus-visible`, labelled landmarks (main, footer and gallery-next navs each have their own `aria-label`), `prefers-reduced-motion`, AA contrast.
- **Pending design questions**: they all need real photography (hero crop, whether the 72vh Recent work height works, plate rhythm on long mixed galleries, colour vs black-and-white on the paper ground).

---

## 8. Testing infrastructure

Philosophy (from `CLAUDE.md`): behavior changes are **test-first** (acceptance criteria → Playwright test → confirm red for the expected reason → minimal green → refactor → `npm run check`). Never weaken or skip a legitimate test to get green. Test externally observable behavior (rendered output, roles, requests), prefer `getByRole`/`getByLabel`.

Two suites:

1. **`tests/` (runs in `npm run check` and in CI)**: Playwright on two projects, `desktop-chromium` and `mobile-webkit` (iPhone 14). The config builds the site and serves `_site` on :4173 with a **blanked environment** (`blankedBuildEnv()` sets `WORDPRESS_URL`, `SITE_ENV`, `BOOKING_URL`, `FORMSPREE_ENDPOINT`, `IMAGE_CACHE_DIR`, `SITE_COMMERCIAL` to empty) so a developer's shell can't change what's tested. A leaked `WORDPRESS_URL` once caused 41 misleading failures, which is why. `tests/global-setup.js` fails fast naming missing routes. Notable specs:
   - `cms.spec.js`, `cms-build.spec.js`: the CMS client and full builds against a **mock WordPress** (`tests/helpers/mock-wp.js`, an in-process `http` server that mimics the plugin's REST shape, pagination headers and downloads; synthetic images from `tests/fixtures/images.js`).
   - `booking.spec.js`, `booking-config.spec.js`: the form journey, payload, errors, duplicates, keyboard, prefill and config validation. **Formspree is always mocked via `page.route`; tests never hit it.**
   - `layout.spec.js`: resolves every image's `sizes` at 390-2560px and fails if it asks for less than the rendered width or more than 1.3x of it; fails if any content image lacks reserved size. If a layout changes, update the preset, never loosen the test.
   - `design.spec.js`: visitor-facing design promises (self-hosted fonts, one light ground, gallery counts, next-gallery links, each pricing fact once, no load animation).
   - `services.spec.js`: builds the site both with commercial on and off and checks every link resolves.
   - `ci-config.spec.js`: fails if a GitHub Action loses its SHA pin or Node stops reading `.nvmrc`. `smoke-live.spec.js` tests `scripts/smoke.mjs` against the local build and a fake server. `a11y.spec.js` runs axe. `keyboard.spec.js`, `nav.spec.js`, `inventory.spec.js`, `smoke.spec.js` cover the rest. The page inventory is `tests/pages.js`.
   - Visual snapshot tests are intentionally absent (baselines must be generated on Linux once photos and design settle).
   - Intentional skips: Node/build/site-level specs run once on desktop only (mobile dedup). Two `test.fixme` cover "the built site shows real photos" (blocked on production WordPress).
2. **`tests-wp/` (`npm run test:wp`, NOT in CI)**: boots a throwaway **real** WordPress stack (own project name, port 8089, own volumes, removed afterwards), and drives admin screens and the REST API. It is the only thing that exercises the plugin's PHP (role caps, upload cleaning, metadata removal, REST contract). About 4 to 5 minutes. Rules: each test creates its own content (a test run alone sees empty galleries); `client-workflow.spec.js` is a serial flow that fails if run with `-g`; test admin screens by clicking menus _as the Photo Manager_, because admin-only checks hid a real permission bug. The docs recommend adding a separate non-required `wp-tests.yml` workflow once production WordPress work starts.

Lint pipeline (`npm run lint`): Prettier check → ESLint → Stylelint → build → html-validate on `_site/**/*.html`. Prettier doesn't format `.njk`, so template mistakes surface only in html-validate on built output.

---

## 9. CI/CD pipeline

| Trigger                    | Workflow     | Jobs                                                                                                                                            |
| -------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| PR, push to `redesign`     | `ci.yml`     | one `check` job: `npm ci` → lint → cached Playwright browsers → `npm test`; failure uploads the HTML report (14 days)                           |
| Push to `main` (or manual) | `deploy.yml` | `check` (reuses ci.yml) → `build` (`npm ci`, `npm run build`, upload `_site`) → `deploy` (GitHub Pages) → `smoke` (HTTP checks on the live URL) |

Design choices (all Read):

- Least privilege: `contents: read` by default; only `deploy` gets `pages: write` and `id-token: write`.
- `concurrency` group `pages` with `cancel-in-progress: false`, so a deploy in progress is never cancelled mid-publish. CI runs for the same ref are cancelled when superseded.
- **Supply-chain pinning**: every action is pinned to a full commit SHA with a `# vX.Y.Z` comment (a tag can be moved, a SHA can't); Dependabot updates them. Node is pinned in `.nvmrc`; bumping Node is a deliberate manual change.
- **Smoke test** (`scripts/smoke.mjs`, built-ins only): checks fixed pages (200, HTML, minimum size, expected title), `style.css`, `script.js`, one home image, and that `/package.json`, `/CLAUDE.md`, `/README.md` return 404; retries 6 times 10 s apart for CDN lag. It can't roll back; rollback is a revert on `main`.
- Branch protection on `main`: PR required (0 approvals), status check `check` required and up-to-date, admins enforced, no force-push or deletion. The `github-pages` environment only accepts deployments from `main`. Pages source is "GitHub Actions" (`build_type: workflow`).
- History: first deploy 2026-11-26 (PR #1); PR #4 merged 2026-12-15. The approval for the first merge is spent, so **each future merge needs fresh user approval**.

Known weakness (documented, planned fix): the same commit is built 3-4 times and the tested output is not byte-identical to the deployed one. With placeholder content that's harmless; once WordPress feeds the build, a photo published between the test build and the deploy build means what ships was never tested. Target design: build once, test that artifact, deploy it (`needs: [build, test]`), plus `actions/cache` for `.cache/`.

---

## 10. Remaining production requirements (what stands between today and launch)

**Blocking, needs the user:**

1. **D8 – production WordPress hosting** (recurring cost). Recommendation in docs: a small managed WordPress host or VPS with HTTPS and daily backups.
2. **D9 – enforce `SITE_ENV: production`** in `deploy.yml` so deploys fail instead of shipping placeholders. The change is prepared but awaits approval, and enabling it without a real WordPress would break every deploy.
3. **Real photographs** from Miranda, with alt text she writes herself. Also a logo (yin-yang), contact email, social links and service area if she wants them shown (anything missing is omitted, never invented).
4. **One manual live booking test**: submit a labelled TEST inquiry on the deployed site from the real origin and confirm it reaches Miranda's inbox (Formspree may need her to confirm the form on first use). An empty POST or one with `_gotcha` filled proves nothing about delivery.
5. The user's visual review of the redesign, then approval of the merge `redesign` → `main`.

**Engineering (T20 and friends):**

- Production WordPress host requirements (cms.md): PHP 8.1+ with `imagick` and `fileinfo`; an ImageMagick **allow-list** `policy.xml` (JPEG/PNG/WebP only, delegates and `@*` paths denied) with raised width/height/area limits (20 KP, 110 MP) on stock Debian; PHP `upload_max_filesize`/`post_max_size` 64M, `memory_limit` 256M, `max_execution_time` ≥ 30 (prefer 60); HTTPS only with HSTS; `WP_ENVIRONMENT_TYPE` unset or `production` and **no** `BOG_ALLOW_APP_PASSWORDS`; login rate limiting; delete WordPress's sample content; two-factor for both accounts; backups of database and uploads; never deploy from `compose.yaml` or copy a local volume.
- Repo variable `WORDPRESS_URL` and the production build env in `deploy.yml`.
- **Automatic rebuild on publish** (designed, not built): plugin hooks `save_post`, debounces with `wp_schedule_single_event`, POSTs a GitHub `repository_dispatch` event `wordpress-content-changed` using a fine-grained token kept as a constant in `wp-config.php`; `deploy.yml` gains the trigger; consider a nightly cron fallback. Tradeoffs documented: the token's blast radius (GitHub requires Contents read/write for that endpoint; a relay function is a safer variant), and failed strict builds leave the old site live silently (GitHub emails the repo owner).
- Build-once-test-once-deploy pipeline and `actions/cache` for `.cache/`.
- Optional `wp-tests.yml` for the real-WordPress tests.
- **T15 SEO**: sitemap, robots, canonical, Open Graph/Twitter image, JSON-LD from real data only, favicon, `404.html` (also fixes the live `/commercial.html` returning a bare 404 after the next deploy).
- **T16** manual keyboard/screen-reader pass and performance budgets (LCP < 2.5 s, CLS < 0.1, home transfer < 1.5 MB, Performance ≥ 90). **T17** CSP and `referrer` meta, `npm audit`, optionally enable "require actions pinned to SHA". **T18** final release steps.
- Flip the two `test.fixme` tests once production WordPress feeds a real build.
- T2 (centralise prices/facts into `_data`) and T3 (`docs/brief.md`) are unticked in the roadmap. T5 has a leftover sweep of raw px spacing into tokens, T7 (component macros) and T12 (404) are open.

**Known gaps:** a single deleted gallery is silently omitted from the build because the anonymous API never returns drafts (a draft and a deleted one look identical; only "no galleries at all" is fatal); this needs the plugin to expose gallery names publicly.

---

## 11. Development workflows and commands

| Command                                                       | Meaning                                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run check`                                               | Everything CI runs: lint, then tests. Run before declaring work done         |
| `npm run lint` / `format`                                     | Prettier, ESLint, Stylelint, build, html-validate / auto-fix formatting      |
| `npm test`                                                    | Build then Playwright on both projects (reuses a server on :4173 if present) |
| `npm run serve`                                               | Eleventy dev server with live reload on :4173                                |
| `npm run build`                                               | Empties `_site/`, builds. `.cache/` survives                                 |
| `npm run wp:setup/start/stop/status/logs`, `wp:cli -- <args>` | Local WordPress via Docker                                                   |
| `npm run test:wp`                                             | Real-WordPress integration tests (not in `check`)                            |
| `node scripts/smoke.mjs https://beautyofgreyy.com/`           | Read-only live smoke check                                                   |
| `/verify` (assistant skill)                                   | Checks plus screenshots at 3 widths for visual changes                       |

Branching: `redesign` is the long-lived working branch; `main` is deploy-only and protected. Dependabot branches exist for Actions and npm dev-dependencies.

Operational gotchas worth teaching (all from CLAUDE.md):

- After a fresh clone or Playwright upgrade: `npm ci && npx playwright install chromium webkit`.
- Stop the dev server before `npm ci` (Windows keeps sharp's DLL loaded, breaking the install). Stop servers by PID, never by killing `node.exe`.
- Docker Desktop's memory use can crash the WebKit tests; `npm run wp:stop` first.
- A stale server on :4173 gets reused by Playwright; restart it if pages look out of date.
- The assistant can't create `.env*` files (hence `env.example`); reads of `node_modules`, `package-lock.json` and `_site/` are denied by policy to save tokens.
- `permalink: /index.html` makes `page.url` equal `/`; match pages by `page.filePathStem`.
- `picture { display: contents }` plus `source { display: none }` in CSS keeps `<source>` elements from becoming grid/flex items; keep both rules.
- Regression-guard check: stash only the fixed source file and confirm the new test fails, then restore it.

---

## 12. Decisions and their rationale (for "why did they do it that way?")

- **Eleventy + Nunjucks over a framework**: simple macros and layouts, static output, easy to reason about. Cost: Prettier can't format `.njk`, so HTML is validated post-build.
- **`.html` URLs kept**: GitHub Pages can't 301; unchanged URLs let the migration be verified byte-for-byte.
- **Headless WordPress for photos only**: a familiar free dashboard with native media and drag-to-reorder galleries; the public site stays static and fast. Strict builds and no CI credentials keep the blast radius small.
- **Public read-only REST, no auth**: drafts can't leak, and no secret has to live in CI.
- **Content-addressed caching**: correctness (hash verification) and speed (a warm build under 1 s; cold about 20 s).
- **Fixed entries, no create/delete**: the site can never reference a gallery that doesn't exist or lose one by accident.
- **Commercial switch rather than deletion**: reversible, WordPress content preserved.
- **Booking as inquiry, not appointment**: wording says availability is confirmed by Miranda.
- **No analytics** (deferred by the user): keeps a strict CSP possible later.

---

## 13. Suggested teaching order for the tutor

1. The one-line mental model and the static-vs-dynamic split (section 1).
2. Eleventy fundamentals using `index.njk`, layouts and a data file (sections 4, 5.5).
3. The build data flow: `src/_data/photos.js` → `config/cms.js` → `cms-media.js` → `photos.js` (5.2, 5.3). Exercise: trace one photo from upload to `<picture>`.
4. Why metadata stripping happens at two layers (6.2).
5. The WordPress plugin as a security boundary: roles, capabilities, fixed entries (6).
6. The test strategy: mocked WordPress vs real WordPress, why the environment is blanked (8).
7. CI/CD and supply-chain pinning (9).
8. Production gaps and the rebuild-on-publish design (10).

Good comprehension questions: Why can a missing `WORDPRESS_URL` never ship placeholders in production? Why does the plugin refuse an upload before WordPress resizes it? Why must `sizes` change whenever a CSS layout changes? Why is `main` merge approval re-requested every time?

---

## 14. Source-of-truth map

If the tutor's owner has the repo and needs authority beyond this summary: `CLAUDE.md` (standing rules and gotchas), `docs/roadmap.md` (tasks `T#` and decisions `D#`), `docs/cms.md` (WordPress, the longest), `docs/ci-cd.md`, `docs/booking.md`, `docs/design.md`, `docs/photos.md`, `docs/architecture.md`, `docs/client-guide.md` (Miranda's non-technical guide), `docs/audit.md` (a dated baseline from 2026-11-26, not current).
