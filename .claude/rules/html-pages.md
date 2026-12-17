---
paths:
  - "src/**/*.njk"
  - "eleventy.config.js"
---

# Page template conventions (Eleventy 3 + Nunjucks)

- Pages are `src/<name>.njk` with front matter and an explicit `permalink: /<name>.html` (URLs stay `.html`; see `docs/architecture.md`). Output goes to `_site/`; never edit `_site/`.
- Layouts: `layouts/page.njk` (inner pages) renders `<header class="page-header">` with nav + `heading` (the page's only `h1`) + optional `intro` (no eyebrow above headings) and wraps the body in `<main id="main">`. `layouts/base.njk` (home, thank-you) renders only `<head>` and the footer, so the page writes its own `<header>` and includes `partials/nav.njk` inside it, then its own `<main id="main">` (the skip link in `base.njk` targets it). Exactly one `h1` per page. Front matter `footerInvite: false` drops the footer's booking invitation. Visual rules (no eyebrows, no all-caps labels, no `→` in link text, no per-section CTA bands) are in `docs/design.md`.
- Nav and footer are edited once, in `src/_includes/partials/`. The nav marks the current page `active` by comparing `page.filePathStem`; "Book Now" carries `nav-book`.
- Front matter: `title` (rendered as `<title>{title} | Beautyofgreyy Photography</title>`; empty on home), `description` (required on indexable pages), `noindex: true` for non-indexable pages (thank-you), `footer: false` to drop the footer (thank-you).
- Output is HTML-validated after build (`npm run lint:html`), not per edit, and Prettier does not format `.njk`: keep the 2-space indentation and self-closed void elements (`<meta ... />`) by hand. Encode `&` as `&amp;` in markup; front-matter strings are escaped by the layout.
- Scripts: only `script.js` with `defer`. No inline scripts/styles; styling goes in `src/style.css`.
- Adding, renaming or removing a page: update `tests/pages.js` and the nav partial.
- The booking form contract with `script.js`: `#booking-form` (action = Formspree URL), `#submit-button`, `#form-status`. Changing these ids breaks submission and `tests/booking.spec.js`.
