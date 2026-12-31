# Architecture: Eleventy migration

Status: **approved** (2026-11-26). Implementation follows the phases in [roadmap.md](roadmap.md). Findings that motivate it are in [audit.md](audit.md).

## Decision

Move the site from hand-duplicated HTML to **Eleventy 3.x** (`@11ty/eleventy@^3.1.8`, the current stable line) with **Nunjucks** templates and **`@11ty/eleventy-img` 7.x** for responsive images. Output stays a plain static `_site/` deployed to GitHub Pages by the existing Actions workflow.

Not adopted: Eleventy 4 / "Build Awesome" (alpha as of 2026-11; upgrade later as its own task), WebC, Tailwind, a JS framework, a lightbox library, Git LFS. A CMS was later adopted for photos only (headless WordPress, 2026-12-15; see below).

### Why Nunjucks

- Macros give simple components (`button`, `priceCard`, `picture`, `galleryGrid`) without a component framework.
- It is Eleventy's most documented HTML engine, so future sessions need no extra context.
- Trade-off: Prettier cannot format `.njk`. HTML quality is enforced instead by running `html-validate` on the **built** `_site/**/*.html` (stricter than linting sources, since it sees real output).

## Source layout

```
eleventy.config.js        # ESM; input src, output _site; plugins, passthrough, filters
src/
  _data/
    site.json             # name, url, photographer, tagline, `formspreeEndpoint` (validated by `config/formspree.js`, env override `FORMSPREE_ENDPOINT`), `bookingUrl` (optional external booking destination, validated by `config/booking.js`), social/contact (only real values)
    pricing.json          # ALL prices, package contents, turnaround, travel-fee text (portrait + commercial)
    nav.json              # nav items (label, url, key); "Book Now" flagged as CTA
  _includes/
    layouts/base.njk      # <head>, skip link, nav, footer, script
    layouts/page.njk      # extends base; page header (eyebrow + h1)
    partials/nav.njk, footer.njk, seo.njk (meta, canonical, OG, JSON-LD), cta.njk
    macros/ui.njk         # button, priceCard, processStep, field, picture, galleryGrid
    portfolio.11tydata.json   # tags: gallery, layout, permalink pattern
    portraits.md ...          # front matter: title, description, order, cover, images[{src, alt}]
  style.css  script.js  fonts/   # passthrough, published at the site root
  index.njk about.njk pricing.njk commercial.njk (built only while services.commercial is on) portfolio.njk booking.njk thank-you.njk 404.njk
  sitemap.xml.njk robots.txt.njk
```

`style.css` and `script.js` sit at the `src/` root rather than in `css/`/`js/` folders so their URLs (`/style.css`, `/script.js`) stay unchanged (decided in T1, 2026-11-26). Photos are `<img>` via the `{% photo %}` shortcode (`config/photos.js`, T6 done 2026-12-15); photos come from WordPress (or local placeholders) through `src/_data/photos.js`. See [photos.md](photos.md) and [cms.md](cms.md).

`CNAME` stays at the repo root and is passthrough-copied unchanged (never edited). `scripts/build.mjs` is deleted: Eleventy only emits what is in `src/`, so the "allowlist" property is kept by construction (and asserted by a test).

## Key conventions

- **Business facts** live only in `src/_data/` (`site.json`, `pricing.json`). Pages, the home "starting at" price and JSON-LD all read from there. The `brand` skill's "source of truth" line moves from `pricing.html`/`commercial.html` to these files in Phase 1.
- **Galleries** come from WordPress (`photos.galleries` from `src/_data/photos.js`), in the order the photographer sets there. `src/portfolio-gallery.njk` paginates them into one page per non-empty gallery, and the portfolio index and home cards link to them. Alt text is required in WordPress and written by the photographer.
- **Images**: photos become real `<img>` elements (no CSS `background-image` for photos). `eleventyImageTransformPlugin` with `formats: ["avif", "webp", "jpeg"]`, widths around `[480, 800, 1200, 1800]`, `loading="lazy"`/`decoding="async"` by default; the hero/LCP image overrides with `loading="eager" fetchpriority="high"` and a `sizes` attribute. **No sensitive metadata ships** (user requirement, 2026-11-26: camera/phone files can carry GPS, serials and owner names). Every published image format (AVIF/WebP/JPEG, OG image, favicons) is processed output with EXIF/XMP/IPTC stripped (Sharp's default; never enable `withMetadata`/`keepMetadata`), originals and masters are never passthrough-copied, and SVGs are scrubbed of editor metadata. A test asserts this on `_site`.
- **No photos in the repo.** Originals live in WordPress; builds cache them in `.cache/` (gitignored), which keeps the repo small.
- **URLs**: keep the existing `.html` URLs (decided 2026-11-26). Every current URL is kept byte-for-byte (`permalink: /about.html` etc.), and new pages follow the same scheme (`/portfolio-portraits.html`, `/404.html`). Gallery pages are flat (`/portfolio-<key>.html`, decided 2026-12-15) because every internal link, the stylesheet and the booking config are relative (`booking.html`); a `/portfolio/` subfolder would have meant rewriting them all or adding `<base>`, which breaks `#main` skip links. Why: GitHub Pages cannot issue 301s, so clean URLs would need meta-refresh stubs with `rel=canonical` for no measurable gain, and unchanged URLs keep the migration verifiable on its own.
- **SEO partial** builds `<title>` (`{{ title }} | Beautyofgreyy Photography`), description, canonical (`site.url + page.url`), Open Graph/Twitter image, and one JSON-LD `ProfessionalService` block from `site.json`. Fields without a real value (address, area served, social profiles) are omitted, never guessed. Pages with `noindex: true` are excluded from the sitemap.
- **JS** stays one small deferred `script.js` (nav, booking form, booking prefill). No inline scripts, which keeps a strict CSP possible.

## Tooling integration

Done in T1 (2026-11-26).

| Area                                | Change                                                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                      | `build`: `eleventy`; `serve`: `eleventy --serve --port=4173`; `lint:html`: `npm run build -- --quiet && html-validate "_site/**/*.html"` |
| Playwright                          | `webServer` runs `npm run build && http-server _site -p 4173`, i.e. it tests the deployed artifact, not sources                          |
| `.claude/hooks/format-and-lint.mjs` | unchanged for css/js/md; `.njk` gets no per-edit lint (covered by `npm run check`)                                                       |
| `.claude/rules/html-pages.md`       | rewritten for layouts/partials (nav/footer edited once; `tests/pages.js` still the inventory)                                            |
| `.prettierignore`                   | add `.cache/` (eleventy-img cache)                                                                                                       |
| `.gitignore`                        | add `.cache/`                                                                                                                            |
| ESLint                              | add `eleventy.config.js` (node); browser globals for `src/script.js`                                                                     |
| `ci.yml`                            | unchanged steps; build happens inside `lint:html` and Playwright                                                                         |
| `deploy.yml`                        | build job runs `npm ci` then `npm run build`                                                                                             |
| Dependabot                          | ignore `@11ty/eleventy` major bumps until the v4 upgrade is planned                                                                      |

## Headless WordPress for photos (2026-12-15, approved)

The photographer manages all photography in WordPress; Eleventy, the image pipeline, the design and Formspree are unchanged. Full detail: [cms.md](cms.md).

- **Why WordPress, headless:** a familiar free dashboard with native media handling and a drag-to-reorder Gallery block, so no custom editing UI is needed. Headless keeps the public site static, fast and on GitHub Pages; WordPress never serves visitors.
- **One small plugin, no third-party plugins:** fixed galleries and page photos as post types, a restricted Photo Manager role, upload metadata stripping, deletion protection and hardening. It lives in the repo (`wordpress/beautyofgreyy-cms`).
- **Public, read-only API, no build credentials:** unauthenticated REST only exposes published entries, so drafts can't leak into a build and no secret has to live in CI.
- **Strict builds:** with `WORDPRESS_URL` set, any invalid or missing content fails the build; `SITE_ENV=production` requires it. Placeholders exist only for local work.
- **Content-addressed caching:** originals keyed by sha256, outputs by eleventy-img's content+settings hash in `.cache/`, and only used files copied to `_site/img`.
- **Local stack:** Docker Compose with pinned official images (WordPress 7.2 / PHP 8.4, MySQL 8.4 LTS, WP-CLI), chosen by the user over WordPress Playground for a production-like setup.
- Not done yet: production WordPress (self-hosted on the user's Dell OptiPlex, chosen 2026-12-17) (roadmap Phases 1-2). Automatic rebuild on publish is built and waits for it ([publishing.md](publishing.md)).

## Services switch: commercial photography off (2026-12-17, approved)

Miranda is not offering commercial photography yet. The user asked for a reversible removal that keeps all WordPress content.

- **One switch:** `services.commercial` in `src/_data/site.json` (`false`), overridable with `SITE_COMMERCIAL=true|false`; resolved by `config/services.js` (strict: anything but a boolean fails the build), exposed to templates as `services`.
- **What it controls:** the nav and footer links, the home sessions row and meta description, the pricing-page promo band, and whether `commercial.njk` is written at all (`src/commercial.11tydata.js` computes `permalink: false`; the template stays). While off, the WordPress `commercial-service` page photo is not required (`buildSiteContent(content, { services })` in `config/cms.js`); the plugin, its slot and any uploaded photo are untouched.
- **To switch back on:** set `"commercial": true`, build, and set the Commercial photo in WordPress. `tests/services.spec.js` builds the site both ways and checks the page, links and booking path return and every link resolves.
- The live `/commercial.html` returns 404 after the next deploy (GitHub Pages has no redirects; `404.html` now answers it, T21).

## Deployment

GitHub Pages via Actions (`upload-pages-artifact` → `deploy-pages`). The custom domain is configured in repo settings; with Actions deploys the `CNAME` file is informational only. Repo Settings → Pages → Source must be **GitHub Actions** before the first merge to `main` (see [audit.md](audit.md) for the current state).

**First deploy right after Phase 1** (approved by the user 2026-11-26, placeholder photos included). Why: it proves `deploy.yml` end to end and replaces the stale live build, which publishes repo files, early rather than at the end. Later merges to `main` each need fresh user approval. The first deploy happened 2026-11-26 (PR #1); see [ci-cd.md](ci-cd.md) for the current pipeline, pinning and settings.
