# Roadmap

Ordered plan from today's `redesign` branch to a production site. Background: [audit.md](audit.md) (findings) and [architecture.md](architecture.md) (Eleventy decision). The plan and roadmap were approved on 2026-11-26. This is a living plan: reorder, split, add or drop tasks when findings justify it, and note why in the same change.

Priority: **P0** blocks everything after it · **P1** core product · **P2** polish/hardening. Each task (`T#`) is sized for one Claude Code session: start it with "Do T# from docs/roadmap.md", and finish with `npm run check` (plus `/verify` for visual work). Tick tasks off here as they merge.

Phases 1 and 2 can run in parallel: 1 is engineering-only, 2 is mostly conversation with the user.

---

## Phase 0: Unblock (P0, user-led)

**Objective:** collect the inputs nothing else can invent.
**You:** Formspree account + form ID · logo/yin-yang file (SVG ideal) · contact email, Instagram/socials, service area · first batch of real photos (≈5–8 per category plus a hero and an About portrait) · any real testimonials. Analytics: deferred until relevant.
**Status (2026-11-26):** the user will supply these when available. This phase blocks nothing: build every slot so a real value drops in through `_data` or `images/`, and omit anything missing from the site rather than faking it.

## Phase 1: Eleventy migration, parity only (P0)

**Objective:** same pages, same URLs, same look, now built by Eleventy. No visual changes.
**Depends on:** nothing.
**Verify:** `npm run check` green with the **unchanged** test suite. Built `_site/*.html` matches the current pages after whitespace normalisation (one-off diff script). Screenshots before and after are identical.

- [x] **T1 Scaffold + layouts.** Done 2026-11-26: built HTML matched the old pages after whitespace normalisation (only `'` → `&#39;` differs, which parses identically) and screenshots at 390/768/1440 were byte-identical. Install `@11ty/eleventy@^3.1.8`. Add `eleventy.config.js`, move to `src/`, create `base.njk`/`page.njk` + nav/footer partials, `.html` permalinks, passthrough css/js/images/CNAME. Delete `scripts/build.mjs`. Update the `package.json` scripts, the Playwright `webServer` (serve `_site`), `lint:html` on `_site`, `deploy.yml` (`npm ci` + `npm run build`), ESLint/Prettier/gitignore (`.cache/`), Dependabot ignore for the Eleventy major. Add a test that `/package.json`, `/CLAUDE.md` and `/README.md` are 404 in `_site`. Acceptance: as above.
- [ ] **T2 Centralise data.** `src/_data/site.json`, `pricing.json`, `nav.json`. Every price, package line, turnaround time and travel-fee sentence is read from data. Update the `brand` skill, `.claude/rules/html-pages.md` and CLAUDE.md (Architecture section) to point at the new sources. Acceptance: output still unchanged; `grep '\$[0-9]' src --include=*.njk` returns nothing.

- [ ] **T2b First deploy.** The merge is approved (see architecture.md → Deployment). Re-check the Pages source (`gh api repos/joshua-algee/beautyofgreyy/pages` → `build_type: workflow`), run `code-review`, open a PR from `redesign` to `main` and merge it. Then watch `deploy.yml`, `curl -sI` the pages plus `/CLAUDE.md` and `/package.json` (expect 404s), and update CLAUDE.md's CI/CD note.

**Skills/tools:** `find-docs` (Eleventy 3 API), `verify`, `code-review` before merging.

## Phase 2: Product requirements and creative direction (P1)

**Objective:** agree what the site must do and how it should feel before building components.
**Depends on:** Phase 0 inputs (partially; photos help a lot).
**You:** choose a direction, approve the IA and nav labels, and confirm the tagline/logo usage.

- [ ] **T3 Brief.** Write `docs/brief.md`: audiences (personal sessions vs. businesses), primary journeys (discover → portfolio → price → book), the page list and IA (proposed: Home · Portfolio + category pages · Sessions · Commercial · About · Book · Thank-you · 404), the content inventory with owner for each item, and success metrics (booking requests per month, Lighthouse budgets below). Use the `grilling` skill to stress-test it with the user.
- [ ] **T4 Creative directions.** Two or three distinct directions built around "beauty in the in-between" (tonal scale, light/dark rhythm, type pairing, photo treatment), each shown as a home-page hero + one inner section in an Artifact for comparison. Use the `frontend-design` and `brand` skills. Record the chosen direction in `docs/brief.md`.

## Phase 3: Design system and components (P1)

**Objective:** the tokens, components and image pipeline that every redesigned page is built from.
**Depends on:** T1–T2, T4.

- [ ] **T5 Tokens + base styles.** Partly done 2026-12-15 in the design pass ([design.md](design.md)): colour and type tokens, a global `:focus-visible`, a skip link and `prefers-reduced-motion`. Still open: self-hosted WOFF2 fonts (system stacks for now) and a spacing/radius token sweep. Original spec: Colour (tonal scale), type scale, spacing and radius tokens; self-hosted WOFF2 fonts (≤2 families, preload the display face, `font-display: swap`); global `:focus-visible`; a skip link; `prefers-reduced-motion`. Replace raw px spacing with tokens. Consider a Stylelint rule that bans raw hex outside `:root`.
- [x] **T6 Image pipeline.** Done 2026-12-15 (see [photos.md](photos.md)): `{% photo %}` shortcode in `config/photos.js`, photos are `<img>` in the existing boxes, `src/images` is no longer published, build-time labelled SVG placeholders, `<img>`/metadata/masters-404 tests. The design-driven parts (final `sizes` and aspect ratios) get revisited with the redesign. Original spec: `eleventyImageTransformPlugin` (AVIF/WebP/JPEG, widths, lazy loading by default, eager + `fetchpriority` for the hero), a `picture` macro with required `alt`, and photos moved from CSS backgrounds to `<img>`. Then drop the `src/images` passthrough in `eleventy.config.js` so only processed output ships. Until real photos arrive, generate clearly labelled tonal placeholder JPEGs at realistic sizes (a sharp script), so layout and LCP can actually be tested. Replace the CSS-`url()` smoke test with an `<img>` test (alt present, width/height set, non-empty) and add a test that no image in `_site` (any format) carries EXIF/XMP/IPTC metadata.
- [ ] **T7 Components.** Nunjucks macros for button, section/heading, CTA band, price card, process step, form field and gallery grid. Add a `noindex` component page (excluded from the sitemap) for visual review.

**Verify:** `/verify` on the component page; axe passes; keyboard walkthrough.

## Phase 4: Redesign implementation (P1)

**Objective:** rebuild each page in the chosen direction using only Phase 3 components.
**Depends on:** Phase 3. Real photos make review far more meaningful (Phase 5 can interleave).
**Acceptance per page:** `/verify` at 390/768/1440 with no overflow; axe clean; one `h1`; every CTA path reaches booking; copy follows the brand voice; facts come from `_data`.

- [ ] **T8 Global chrome:** 2026-12-15: Escape closes the menu and returns focus, the nav is labelled, and the footer has links and the tagline. Still open: logo mark, contact/social links (no real values yet). Original spec: nav (accessible toggle: label state, Escape, focus), footer (contact and social from `site.json`, only the real values), logo mark.
- [ ] **T9 Home:** hero, short intro (no duplicated About copy), two service paths with starting prices, featured work linking to galleries, CTA.
- [ ] **T10 Portfolio:** Mostly done 2026-12-15 with the CMS (T19): six gallery pages `/portfolio-<key>.html` (flat URLs, see architecture.md) built from WordPress, photos in the photographer's order at their natural shape with captions, linked portfolio and home cards, empty galleries omitted. Still open: a `<dialog>` viewer only if the user wants one (D6). Original spec: `gallery` collection, index page, and category pages (`/portfolio/<category>.html`), with large single-column or masonry-style images and no lightbox library. Add a `<dialog>` viewer only if the user wants one.
- [ ] **T11 Sessions (pricing) + Commercial:** price cards and package tables from `pricing.json`; CTAs link to `booking.html?type=…&package=…`. (Booking-side `type` prefill already exists, see T14; T11 still owes the CTA links and any `package` field.)
      Booking part done 2026-12-15: pricing cards and the commercial CTA link to `booking.html?type=…&package=…` via `booking.attrsFor` (see [booking.md](booking.md)). Still open: price cards and tables generated from `pricing.json`.
- [ ] **T12 About, Thank-you, 404.**

## Phase 5: Photography and content integration (P1)

**Objective:** real work on the site, optimised.
**Depends on:** T6 and the Phase 0 photos.

- [ ] **T13 Photo intake.** Now happens in WordPress (2026-12-15): the photographer uploads, orders and describes photos herself ([client-guide.md](client-guide.md)); export settings are in [photos.md](photos.md). Still open: the first real batch, alt text reviewed with the photographer, and flipping the `fixme` "the built site shows real photos" test once CI builds from the production WordPress (T20). Original spec: Write `docs/photos.md` (export settings: ≈2400 px long edge, sRGB, JPEG q≈85; naming; how to add an image + alt text to a gallery). Add the first batch and write alt text with the user, who approves it. Flip the `fixme` "real photo data" test.

**Verify:** the site-auditor agent (Lighthouse mobile). Budgets: LCP < 2.5 s, CLS < 0.1, home transfer < 1.5 MB, Performance ≥ 90, A11y/SEO/BP = 100.

## Phase 5b: Photo CMS (P1)

**Objective:** the photographer manages every photo herself, without code, Git or a developer.

- [x] **T19 Headless WordPress CMS.** Done 2026-12-15 ([cms.md](cms.md), [client-guide.md](client-guide.md)). Docker Compose WordPress 7.2 + MySQL 8.4 (localhost only, persistent volumes, `npm run wp:*`); plugin `wordpress/beautyofgreyy-cms` (fixed galleries and page photos, Photo Manager role, metadata stripped from uploads before they are public, in-use photos undeletable, headless hardening); Eleventy reads the public REST API strictly (pagination, timeouts, validation, same-origin downloads with hash checks), content-addressed image cache, gallery pages. Tests: 25 mocked CMS tests in `npm run check`; 28 real-WordPress tests incl. the full client workflow in `npm run test:wp`.
- [ ] **T20 Production WordPress + automatic rebuilds.** Needs D8. Host WordPress over https, set the `WORDPRESS_URL` repo variable and the deploy build env (`SITE_ENV: production`, needs D9), add a publish webhook (`repository_dispatch`) and an `actions/cache` for `.cache/`. Steps in cms.md → Next milestone.

## Phase 6: Booking (P1)

**Objective:** a short form that works and actually reaches Miranda.
**Depends on:** the Formspree ID (Phase 0); T11 for prefill links.

- [x] **T14a Booking destination (done 2026-12-15).** Every booking CTA reads one config: `bookingUrl` in `src/_data/site.json` (or the `BOOKING_URL` env var). Empty → the on-site `booking.html` form (the only destination the docs name; no external provider has been chosen). A real absolute `https://` URL → every CTA links there with `rel="external noopener noreferrer"` (same tab). Anything else fails the build (`config/booking.js`). To switch providers, set `bookingUrl`; nothing else changes. Tested offline; no live external destination exists yet to verify. A future headless-WordPress source only needs to feed that same value.
- [ ] **T14 Booking form.** Code done 2026-12-15, **live delivery not yet verified** (needs the real submission below). Done: endpoint from `site.json` `formspreeEndpoint` / `FORMSPREE_ENDPOINT` (validated by `config/formspree.js`; a missing or placeholder value fails the build), `_gotcha` honeypot, `_subject`, optional `email` field (Formspree uses it as reply-to), busy/error/success states, no double submit, answers kept on failure, Formspree 422 messages shown, "inquiry, not a confirmed appointment" note, `fixme` flipped. Also done 2026-12-15: `?type=<session type>` preselects the shoot type (case-insensitive, matched only against the select's own options from `config/booking-form.js`; invalid/unknown values and any personal-data params are ignored; changeable), required-field legend with decorative `*` plus native `required`, and a privacy note naming Formspree with a link to its privacy policy (no retention/encryption/compliance claims). Also done: optional Package field with `?package=` prefill, contextual CTAs (T11 booking part), full journey/payload/error/duplicate/keyboard tests, [booking.md](booking.md). **2026-12-15 diagnosis (generic error report):** no code defect found. Live `beautyofgreyy.com` serves the real endpoint, Formspree sends `Access-Control-Allow-Origin: https://beautyofgreyy.com`, and one labelled diagnostic POST returned `200 {"ok":true}`; the site was first deployed minutes earlier, so the error was most likely seen on the old placeholder build. Whether Formspree actually emailed Miranda is unconfirmed (see booking.md). **Only open item:** a real test submission confirmed in the client inbox (manual procedure in booking.md); T14 stays unchecked until then. Original spec: Real form ID from `site.json`; `_gotcha` honeypot; `_subject`; optional `type="email"` field (approved 2026-11-26, so Miranda can reply by email to people who prefer it; not required, to keep the form short); prefill shoot type/package from the query string; clearer required-field legend; privacy note naming Formspree; Formspree error messages surfaced in `#form-status`. Flip the `fixme` Formspree test. Tests cover prefill, the honeypot, and error display (Formspree always mocked).

**Verify:** Playwright plus **one real submission by the user** on the deployed site, received in Miranda's inbox.

## Phase 7: SEO, accessibility and performance (P2)

**Depends on:** Phases 4–6.

- [ ] **T15 SEO partial.** Titles and descriptions per page, canonical, OG/Twitter image, `ProfessionalService` JSON-LD from real data only, `sitemap.xml`, `robots.txt`, favicon set from the logo, and `404.html`. Tests: unique titles, canonical present, JSON-LD parses, and the sitemap lists exactly the indexable pages in `tests/pages.js`.
- [ ] **T16 Accessibility and performance pass.** Manual keyboard and screen-reader pass (VoiceOver/NVDA), contrast over real photos, the `a11y-debugging` and `debug-optimize-lcp` skills, and a page-weight budget test in Playwright (no new tooling).

## Phase 8: Security and production readiness (P2)

- [ ] **T17 Hardening.** Meta CSP (`default-src 'self'`; Formspree in `connect-src`/`form-action`; font/img `'self'`), `<meta name="referrer" content="strict-origin-when-cross-origin">`, the `security-review` skill, `npm audit`, and a review of GitHub Actions versions. No analytics (deferred by the user; if added later, use a cookieless option and update the CSP). Re-confirm Pages source = Actions and HTTPS enforced.

## Phase 9: Final verification and deployment (P0 at the end)

- [ ] **T18 Release.** Run the site-auditor locally, a `code-review` of `redesign` vs `main`, then a cross-device check by the user. **You:** approve and perform the merge of `redesign` → `main`. Afterwards: watch the `deploy.yml` run, re-run site-auditor against the live site, `curl -sI` key assets (check `Content-Length`), confirm `README.md` is no longer public, and submit the sitemap in Google Search Console (you).

---

## Decisions needed from the user

Only brand-taste calls stay here. Claude decides UX and technical questions itself and records each one in the matching doc.

| #   | Decision                                           | Recommendation                                                                                                          | Needed by |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------- |
| D3  | Creative direction and type pairing                | Confirm or revise the direction implemented 2026-12-15 ([design.md](design.md))                                         | T5        |
| D8  | Production WordPress hosting (recurring cost)      | A small managed WordPress host or VPS with https and daily backups; the Docker setup is portable                        | T20       |
| D9  | Enforce `SITE_ENV: production` in `deploy.yml` now | Yes: until D8, deploys then fail instead of shipping placeholders (change prepared in cms.md, blocked pending approval) | T20       |

Resolved 2026-11-26: D1 keep `.html` URLs and D7 deploy after Phase 1 (both in [architecture.md](architecture.md)), D4 optional email (T14), D5 analytics deferred (T17). D2 (nav label "Pricing" → "Sessions") and D6 (gallery lightbox) are delegated to Claude in T3 and T10.
