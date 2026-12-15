# Site audit — 2026-11-26

Baseline audit of the `redesign` branch (commit `2890853`) and the live site. It drives [architecture.md](architecture.md) and [roadmap.md](roadmap.md).

Evidence labels: **[V]** verified by measurement or by reading the code · **[I]** inference or assumption · **[N]** can't be evaluated yet (blocked by placeholders).

## Baseline measurements [V]

| Check                                                           | Result                                                                                                                                                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`                                                 | Pass. 56 tests passed and 4 are `fixme` (real photo data and the real Formspree ID, × 2 projects).                                                                                                                       |
| Lighthouse, local (index, portfolio, booking; mobile + desktop) | A11y 100 · Best Practices 96 · SEO 100. Performance wasn't measured, and wouldn't mean much with 0-byte images.                                                                                                          |
| Only Lighthouse failure                                         | `errors-in-console`, caused by `/favicon.ico` returning 404.                                                                                                                                                             |
| Live `beautyofgreyy.com`                                        | Serves an older, unformatted build of `main` (last legacy "pages build and deployment" ran 2026-08-11). `/README.md` is public. `package.json`, `CLAUDE.md`, `tests/` and `.claude/` return 404. Every photo is 0 bytes. |
| GitHub Pages                                                    | `build_type: workflow` (Actions), HTTPS enforced, certificate valid to 2027-02-01.                                                                                                                                       |
| Workflows                                                       | `ci.yml` has passed on `redesign` (push and PR). `deploy.yml` has **never run** because nothing has been merged to `main` since it was added.                                                                            |
| Security headers (live)                                         | None. GitHub Pages can't set custom headers.                                                                                                                                                                             |

Lighthouse a11y 100 only means there are no _automatically detectable_ issues. The manual findings below still apply.

## Findings

Each finding gets a verdict: **Keep**, **Improve**, **Redesign**, **Replace** or **Remove**.

### Brand and creative direction

- **Keep:** the story. "Grey" is Miranda's middle name, the second "y" is for Yax, the logo is a yin-yang, and the line is "Beauty in the in-between". It's authentic and memorable, and the copy voice already matches the brand skill. [V]
- **Redesign:** the concept barely shows visually. The logo is plain text, the yin-yang mark isn't in the repo, the typography is the Georgia system stack, and the palette is a generic warm beige. The "in-between" idea could carry the whole design: a warm tonal scale from bone to charcoal, light and dark sections answering each other, and photos as the colour. [V/I]
- **Remove:** duplicated copy. Two About paragraphs and the name story appear word for word on both Home and About. [V]
- **[N]** Whether the art direction suits Miranda's real photos can't be judged until they exist.

### UX, information architecture and journeys

- **Redesign:** Portfolio. It's six category tiles with no images, no links and no galleries (the cards are `<article>`s with a label). For a photographer this is the core product, and right now there isn't one. [V]
- **Improve:** navigation labels. "Pricing" covers portrait sessions only, and Commercial sits beside it, so the two audiences (personal and business) aren't clearly separated. A suggested structure: Portfolio · Sessions (portrait pricing) · Commercial · About · Book. The existing URLs would stay. [I]
- **Improve:** dead ends. On Home, the "Recent Work" tiles aren't links. The service cards link only to pricing. Pricing CTAs ("Book 1 Hour") don't carry the package or shoot type through to the form. [V]
- **Missing:** contact and trust signals. There's no email, Instagram, service area or location anywhere, and no FAQ or testimonials. These must come from the user and can't be invented. [V]
- **Keep:** the "What to expect" steps, the reassuring tone, the commercial process steps, and the early display of starting prices. [V]

### Typography, layout and visual hierarchy

- **Replace:** the single Georgia stack used for everything. It needs a deliberate type pairing (a display serif plus a readable text or UI face), self-hosted as WOFF2, plus a defined type scale. Right now sizes are ad hoc across about 40 declarations. [V]
- **Improve:** the layout CSS is page-specific (`about-preview`, `about-layout`, `story-section`, `commercial-intro`…) rather than built from components. Spacing uses raw px values and there are no spacing or type tokens; only colour tokens exist. [V]
- **Replace:** every sub-hero and the thank-you page reuse `images/hero.jpg`. [V]

### Mobile and accessibility (manual review)

- Form fields have `outline: none`, and the only focus cue is a bottom-border colour change. That's a weak focus indicator under WCAG 2.4.7 / 2.4.11. There's also no global `:focus-visible` style for the dark hero and CTA bands. [V]
- No skip link. [V]
- `scroll-behavior: smooth` has no `prefers-reduced-motion` guard, and the site has no reduced-motion handling anywhere. [V]
- Nav toggle: the `aria-label` stays "Open navigation" while the menu is open, Escape doesn't close it, and focus isn't managed. The glyph swap (☰/✕) is decorative. [V]
- Photos are CSS backgrounds, so they have no `alt` text. That conflicts with brand conversion priority #3. [V]
- The "✓" icon on thank-you gets announced by screen readers, and the required "\*" marker has no explanation. [V]
- **[N]** Text contrast over real photos (hero, service cards, gallery overlays) can't be checked until real photos exist.

### Booking and conversion

- **Blocker:** the form `action` is `https://formspree.io/f/YOUR_FORM_ID`, so live submissions can't succeed. [V]
- **Improve:** there's no email field. Phone is the only way to reply, and Formspree uses an `email` field for reply-to. Adding an optional field would keep the brand's required set (name, phone, shoot type, dates). [V/I]
- **Improve:** there's no spam protection (Formspree `_gotcha` honeypot), no `_subject`, and no prefill from the CTA that sent the visitor (e.g. `?type=Commercial`). [V]
- **Improve:** there's no privacy note saying where the data goes. [V]
- **[I]** Without JS, the form posts straight to Formspree and the visitor lands on Formspree's own page. That's acceptable. Formspree's free-plan limits and features must be confirmed against the account Miranda chooses.

### Portfolio presentation and image optimisation

- **Replace:** CSS `background-image` photos. They have no `srcset`, no modern formats, no width/height, and the LCP image is only discovered once CSS has loaded. They should become `<img>`/`<picture>` elements generated by eleventy-img (AVIF/WebP/JPEG, responsive widths, lazy loading below the fold, `fetchpriority` on the hero). [V]
- **Risk:** client photos straight off a camera or phone can carry EXIF GPS data, which can expose clients' home locations. The pipeline must publish only processed (metadata-stripped) output, never the originals. [I]
- **Risk:** committing full-resolution originals will bloat the repo and slow CI builds. Commit pre-sized masters instead (see architecture). [I]
- **[N]** Real page weight, LCP and CLS.

### SEO

- **[V]** Missing: favicon, `robots.txt`, `sitemap.xml`, canonical links, Open Graph/Twitter tags, structured data (`ProfessionalService`/`LocalBusiness`) and a 404 page.
- **[V]** The home `<title>` is just the brand name, with no service or location terms. The meta descriptions are generic.
- **[V/N]** Local SEO needs a real service area or city, which isn't stated anywhere. That's a user input.

### Performance

- **[V]** The current baseline is tiny (about 17 KB CSS, system fonts, one small script). The risk lies entirely ahead: real photos without a pipeline, and web fonts added carelessly.
- **[N]** Core Web Vitals.

### Code quality, maintainability and architecture

- **[V]** Nav and footer are copied into 7 files, so every change has to be made 7 times. This is the main motivation for Eleventy.
- **[V]** Business facts (prices, turnaround times, the travel-fee policy) are spread across pages, and the $125 starting price is repeated on Home.
- **Keep:** the tooling is good (Prettier/ESLint/Stylelint/html-validate, Playwright plus axe on two engines, an edit hook, a page inventory in `tests/pages.js`, an allowlist build). It just needs adapting.
- **[V]** `deploy.yml`'s build job runs `node scripts/build.mjs` with no `npm ci`. That works today but breaks once the build needs Eleventy.
- **[V]** The smoke test that checks `url(...)` paths in CSS stops meaning anything once photos move to `<img>`, so it needs replacing with an `<img>`-based check.

### Security and privacy

- **[V]** The attack surface is small: static pages, no inline scripts, one third-party POST (Formspree).
- **[V]** There are no security headers, and Pages can't add them. A `<meta http-equiv="Content-Security-Policy">` (`default-src 'self'; form-action`/`connect-src` Formspree) plus `<meta name="referrer">` is feasible because there are no inline scripts or styles. Meta CSP can't set `frame-ancestors`, so that one isn't fixable on Pages and is accepted.
- **[V]** The first workflow deploy will stop `README.md` being published.
- **[I]** There's no analytics, which is good for privacy. If analytics are wanted, use a cookieless option. That's a user decision.

### Production and deployment readiness

- **[V]** Pages source is already Actions, so the CLAUDE.md pre-merge prerequisite is met. It's still worth re-checking right before the first merge.
- **[N]** `deploy.yml` hasn't been proven. The first run will happen on the first merge to `main`. Use `workflow_dispatch` on `main`, or a deliberately small first merge, to prove it.
- **[V]** The live site is stale relative to `redesign`. That's expected until the merge.

## Open inputs needed from the user

Real photos with alt-text intent · the logo or yin-yang mark as a vector or high-res file · contact email and Instagram/social handles · service area/city · Formspree account and form ID · whether to add an email field · any real testimonials · analytics yes/no.
