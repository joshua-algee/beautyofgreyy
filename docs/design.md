# Design direction: "the tonal scale"

Implemented 2026-12-15 on `redesign` as the working creative direction. It answers roadmap D3 provisionally: the user asked for a full design pass but has not yet signed off on the look, so D3 stays open until they confirm it.

## Idea

"Beauty in the in-between" is the whole idea. Grey is the concept, so the palette has no accent hue. The one signature element is a **nine-step tonal scale**, from ink to paper (`.tonal-scale`): the grey between black and white. It appears in two places only, under the home headline and on the thank-you page. On home it "develops" once on load, step by step from black, like a print. Everything else stays quiet so the photographs lead.

## Tokens (`:root` in `src/style.css`)

| Token                         | Value                 | Use                                               |
| ----------------------------- | --------------------- | ------------------------------------------------- |
| `--paper`                     | `#eeece8`             | Page background: cool fog, deliberately not cream |
| `--paper-deep`                | `#e2dfd9`             | Alternate sections, light/dark rhythm             |
| `--ink`                       | `#262321`             | Text, buttons, dark CTA bands                     |
| `--muted`                     | `#5f5852`             | Secondary text (AA on both papers)                |
| `--rule`                      | `#c9c3bb`             | Hairlines                                         |
| `--field-line`                | `#8a827b`             | Form field underline (≥3:1 non-text contrast)     |
| `--on-ink` / `--on-ink-muted` | `#eeece8` / `#bdb6ae` | Text on dark bands                                |

Type uses system fonts only (no downloads):

- **Serif** (reading, headings): Iowan Old Style → Palatino Linotype → Palatino → Georgia. Classical, calm and book-like. Italic carries the secondary voice: eyebrows, the hero line, price units and captions.
- **Sans** (wayfinding only: nav, buttons, form labels, captions, footer): Seravek → Avenir Next → Segoe UI. Gill Sans was tried and rejected because its "1" reads as "I" in "Book 1 Hour".

Self-hosted WOFF2 fonts (roadmap T5) can replace these stacks later without layout changes.

## Layout rules

- Left-aligned throughout, on one content width (`--max`, 1180px) with gutters outside it. The nav, page header, sections and footer share the same left edge.
- Home hero: the headline column beside a tall photo (≈4:5), with no darkening overlay. On mobile the copy comes first, then the photo.
- Inner pages: a typographic header (italic eyebrow, large `h1`, hairline). The old dark banner repeated one placeholder photo on every page and was removed.
- Photos are never covered by gradients or text. Captions sit below them in small sans.
- Gentle asymmetry instead of identical cards: the second service is offset, Recent work is 6/4/4, and the portfolio's right column is offset. The portfolio is a grid, so it reads in DOM order.
- Prices are a ledger (rule above, hairline rows), not boxed cards.
- Numbers appear only where content is a real sequence (the about "What to expect" steps and the commercial process).

## Deliberately avoided

All-caps tracked eyebrows, pill buttons, `→` in link text, gradient overlays on photos, drop shadows, hover lifts, and identical boxed cards. Buttons are near-square (1px radius) ink rectangles. The only motion is the tonal scale's load moment plus colour changes on hover, and the load moment respects `prefers-reduced-motion`.

## Accessibility

A skip link on every page (`main#main`), a global `:focus-visible` ring (light on dark bands), and an always-visible focus ring on form fields. Escape closes the mobile menu and returns focus to the toggle. The main nav is labelled "Main" and the footer nav "Footer". The menu toggle has the constant name "Menu" and `aria-controls="nav-links"`; open or closed is carried by `aria-expanded` alone (a label that also flipped to "Close" would be announced twice). The menu collapses at 950px, not 800px, because the logo and six inline links need about 880px and wrapped below that (measured 2026-12-15); the hero and other layouts keep their own breakpoints. `tests/nav.spec.js` checks 768 to 1024px for a wrapping logo or Book Now button. Covered by `tests/keyboard.spec.js` and axe in `tests/a11y.spec.js`.
