# Design direction: "the tonal range"

Implemented 2026-12-17 on `redesign`, replacing both earlier passes ("the tonal scale" of 2026-12-15 and its "wide frame" revision). The user's 2026-12-17 brief delegated the creative direction ("do not ask me to choose between directions"), so D3 was decided here; the user approved the result as the frontend baseline on 2026-12-17.

## Refinement 2026-12-17 (supersedes the tonal progression below)

The user did not approve the tonal-range pass: it felt worse than the previous design, and Pricing and Booking were the strongest pages. A focused refinement made them the reference for everything:

- **One ground.** Every page and section sits on paper (`--ground` #f1efeb, ink #161513). The `.tone-*` steps, the black-to-white walk on home, the dark photo grounds, the view transition and the hero "develop" animation are gone. Sections are separated by a hairline and whitespace.
- **Restrained type.** `--h1` 36-56px, `--h2` 26-36px, `--h3` 20-24px, hero headline up to 76px, prices up to 76px (was up to 160px). The oversized "Beautyofgreyy" name and its annotation lines on About are removed; the name story is an ordinary heading and three paragraphs.
- **Margins.** `--pad` is `clamp(24px, 6vw, 112px)` and `--max` 1600px. Nothing bleeds to the viewport edge any more: the home hero photo, the sessions photo and the portfolio strips all sit inside the frame.
- **Layouts kept:** Pricing and Booking unchanged apart from the type scale. Portfolio is a header, a lede and hairline-ruled rows (name and count, then a strip inside the frame). About is the intro (portrait and text), "Why Beautyofgreyy?", then "What to expect". Home is hero, Recent work, sessions, hello and the footer invitation, all on the one ground.
- **Tests:** `tests/design.spec.js` now asserts one light ground on every page and no load animation; `tests/layout.spec.js` asserts the hero photo keeps the page margins.

The sections below describe the original pass; where they mention tones, dark grounds, edge-bleeding photos, the develop moment or the About name treatment, this section wins.

## Idea

"Beauty in the in-between" is the whole idea, so the brand's grey is the material, not an accent. Every page sits on one step of a nine-step neutral scale from ink to paper: **dark where photographs are looked at, light where people read and decide.** Home walks the scale from black to white as you scroll, so the in-between is something you pass through. Every page ends in the light, on the footer that holds the one booking invitation.

The old site had the scale as an ornament (a nine-swatch strip under the headline). This direction promotes it to structure and removes the ornament.

### Direction contract

- **Thesis:** the grey between black and white is the site's ground, not its decoration. It refuses the category default: a cream page, a script or fashion serif, a full-screen slider, three service cards.
- **Own world:** warm neutral greys only (no accent hue), an ink-on-paper button that inverts on hover like a negative, hairlines for grouping, no boxes. It is recognisable with the photos removed: a page that changes tone as you go.
- **Story:** see the work (dark), learn what a session is and costs (the middle grey), meet Miranda (light grey), book (paper).
- **First viewport (home):** ink ground; the hero photo runs from the frame's 5/12 line to the screen's right edge at full height; a short sans line says what is offered and by whom; the tagline is set very large, low on the left; "Book a session" and "Sessions from $125" sit under it.
- **Signature moment:** the hero "develops" once on load, from black and grey to its full tones, like a print in the tray.

## Directions explored

Seven candidates came from the audience's world (portrait clients, couples, graduates; mostly arriving on phones from social media). They were the contact sheet, the darkroom test strip, the Zone System and grey card, the photobook, the gallery wall with its labels, instant prints pinned up, and the yin-yang logo. Three became full directions:

1. **Proof sheet.** A black ground with frames in strips, frame numbers, and a grease-pencil circle on the "select". It has a strong link to "the frames in between". It was declined: it is a film costume, the red pencil is the generic signal-red accent, small frames shrink the photographs, and it needs more photos than the CMS guarantees. **Kept:** the strip as the portfolio index, and honest photo counts.
2. **Plate book.** A photobook on off-white paper, with plates at different scales, a plate list and a preface. It is excellent for galleries, but light paper with a serif and hairlines is both the old site and the generic editorial default. **Kept:** gallery pages hung as plates of varied scale and side.
3. **Tonal range (chosen).** It is the only one built from the brand's own idea rather than a photography costume. It gives every page a purpose-led ground, it keeps photos on dark grounds where they read best, and its memorable moment (the page gets lighter as you go) needs no decoration.

The category standard (a full-screen photo slider, a centred logo, cream, a script font, service cards, a testimonial carousel) was kept as the yardstick to avoid.

## What changed from the previous site, and why

**Retained:** the tagline as the headline; no accent hue; left-aligned text; hairlines instead of boxes; the italic as Miranda's secondary voice; the photo pipeline, CMS slots and gallery order; every fact, price and line of Miranda's copy; the "Menu" toggle and accessibility behaviour.

**Rejected:**

- the fog-paper ground everywhere: one tone made every page and section feel the same;
- the split hero with a decorative swatch strip;
- italic eyebrows above every `h1`: a generic pattern, removed;
- the same header and rule on every inner page;
- four different dark CTA bands ("Want to set up a shoot?", "Like what you see?"…): repetitive, now one footer invitation;
- photo-left and photo-right alternating rows on home;
- a grid of equal 4:5 cover cards on the portfolio;
- three equal step columns on About;
- pricing cards that repeated identical facts;
- system fonts that rendered as Palatino and Segoe UI on Windows;
- the "Home" nav link: the wordmark leads home.

## Tokens (`:root` and `.tone-*` in `src/style.css`)

| Step      | Ground    | Text / muted          | Used for                                                               |
| --------- | --------- | --------------------- | ---------------------------------------------------------------------- |
| `.tone-1` | `#131211` | `#f1efeb` / `#b3ada5` | Home hero, portfolio, galleries                                        |
| `.tone-3` | `#2b2926` | `#f1efeb` / `#b3ada5` | Home Recent work, the commercial promo                                 |
| `.tone-5` | `#5e5a55` | `#f1efeb` / `#e2ddd6` | The middle grey: home sessions, About's name story, the thank-you page |
| `.tone-7` | `#b7b2aa` | `#161513` / `#3f3b37` | Home "hello", the About page                                           |
| `.tone-9` | `#f1efeb` | `#161513` / `#56514b` | Pricing, booking, About's "What to expect", every footer               |

Each `.tone-*` sets `--ground`, `--fg`, `--muted`, `--rule` and `--field-line`, and every component uses those, so buttons, focus rings, links and form fields work on any step. All text meets AA: light text reads at 5.96:1 even on the middle grey, and muted text at 4.7:1 or better. A page's tone is front matter (`tone: 1`), set on `<body>`, and sections override it. Home uses only the odd steps so each one is visibly different. The full nine are defined conceptually; add `.tone-2/4/6/8` only when a page needs them.

The other tokens are:

- **Layout:** `--pad` `clamp(20px, 4.5vw, 80px)`, `--max` 1920px, `--side` (space outside the frame, for full-width elements) and `--gap`.
- **Spacing:** `--section`, and `--seam`, the overlap of the home sessions photo into the section above.
- **Type:** `--display`, `--h1`, `--h2`, `--h3`, `--price` and `--text-*`.

`config/photos.js` mirrors the layout values in every `sizes`.

## Type

Two self-hosted WOFF2 families (OFL, in `src/fonts/` with their licences; about 95 KB in all). They were chosen from a rendered specimen of seven pairings on both dark and light grounds.

- **Brygada 1918** (variable 400-700, roman and italic) carries every word Miranda says: headings, prose, prices. It is a revival of a 1918 Polish typeface, warm and slightly irregular, so it reads as personal and hand-made rather than luxurious. Its italic carries her asides (the hero line, the footer tagline, step numbers). The roman is preloaded.
- **Schibsted Grotesk** (variable 400-700) carries facts and wayfinding: the nav, buttons, labels, counts, the hero fact line, form labels and the footer.

The faces that were rejected:

- **Gloock:** fashion contrast, "luxury" by styling alone.
- **Source Serif:** bland.
- **Young Serif:** a cookbook voice.
- **Archivo condensed:** sporty.
- **Piazzolla:** close, but colder.

impeccable's list of overused faces (Playfair, Cormorant, Fraunces, Inter, DM Sans…) was excluded from the start. Display text tracks -0.025 to -0.045em and every heading balances. Prices use lining figures.

## Composition by page

- **Home** (tones 1 → 3 → 5 → 7 → footer 9). The hero is a print on the dark: a 5fr/7fr grid that starts at the frame and runs to the screen's right edge. The headline is capped at 7vw so "in-between." fits its column. **Recent work** sets up to three gallery covers side by side at one shared height, each as wide as its shape (`printRow` in `config/gallery.js`), capped at 72vh; it stacks on phones. The **sessions** photo runs from the screen's left edge to its middle and reaches up across the seam into the darker section above, so the photograph literally sits in the in-between. **Hello** is a small, close portrait beside a few lines set like a letter. Each section has its own shape; none repeats.
- **Portfolio** (tone 1) reads like a proof sheet. Each gallery takes one line: its name, "12 photographs", then a strip of its frames at their own shapes, running off the screen's right edge. The strip starts with Miranda's chosen cover, then the gallery's other photos (`stripPhotos`), up to four. Pointing at one line quiets the others.
- **Gallery pages** (tone 1). The header has "All galleries", the name and the count on one baseline. The photos are hung as plates, in Miranda's order (`galleryRows`):
  - Two consecutive same-shape portraits or squares become a pair that meets in the middle.
  - A lone landscape spans the frame.
  - Lone portraits and squares alternate left (7/12) and right (7/12), and every third is set smaller ("intimate", 5/12 and at most 60vh), so a long gallery has a rhythm.

  Every photo is whole and at most 88vh tall, and `object-position` keeps it on its side of its box. The page ends with "Next gallery: X", which wraps round and is left out when only one gallery exists.

- **About** (7 → 5 → 9). The `h1` is "Hi, I'm Miranda Grey Yax.", with her portrait (5/12) beside the story, whose first paragraph is set larger. On the middle grey, the name is spelled out once at up to 17rem: "Beautyof" a step dimmer (3.25:1, large-text AA), "grey" and "y" in full ink, each with a ruled note ("my middle name", "for Yax"). It is hidden from screen readers because the prose beside it says the same. **What to expect** is a numbered list (the steps happen in order), not three equal columns.
- **Pricing** (tone 9) states each fact once. Full and Mini sit side by side with only what differs (length, price, images, turnaround) and the price set huge. "Both sessions include" lists the shared facts once. The notes follow.
- **Booking** (tone 9): "What happens next" beside the form, with short fields paired. The footer leaves out its invitation here (`footerInvite: false`).
- **Thank you** (tone 5): the wait between sending and hearing back.
- **Nav:** the wordmark "Beautyofgreyy" plus a small sans "Photography", then Portfolio, Pricing, About and a bordered "Book Now", which is filled on the booking page. At 950px and below it becomes a "Menu" toggle that opens a full-screen menu in the page's own tone with large serif links. Page scroll is locked while it is open.
- **Footer** (tone 9): "Have a shoot in mind?" set large, a line of Miranda's voice and "Book a session", then the name and tagline, the links and the copyright.

## Motion

There are two moments, and both are off under `prefers-reduced-motion`:

- **The hero develops.** The home hero's `filter` runs from near-black greyscale to full tone over 2.4s (`@keyframes develop`) on load. It animates `filter`, not `opacity`, so the photo still counts as painted for LCP.
- **Pages cross-fade.** `@view-transition { navigation: auto; }` runs for 0.35s, which matters because pages change tone.

Hover states stay quiet: buttons invert, underlines thicken, and in Recent work and the portfolio index, pointing at one item dims the others. Nothing fades in on scroll and there is no parallax.

## AI-generated patterns removed

- Eyebrow labels above headings.
- Formulaic split hero plus decorative strip.
- Alternating zigzag rows.
- Equal-card grids for the portfolio and the steps.
- Repeated, re-worded CTA bands.
- Duplicated pricing facts.
- Uniform section spacing on one ground.
- Generic system type.
- Marketing headings ("Let's create something worth remembering.").

Still never: all-caps tracked labels, pills, `→` in link text, gradients over photos, shadows, hover lifts, scroll reveals, glyph icons, rounded corners. Copy stays in sentence case, except proper nouns and package names.

## Accessibility

- **Skip link and focus:** every page has a skip link (`main#main`), and a global `:focus-visible` ring drawn in the current step's ink, so it shows on every tone. Form fields always show their focus ring.
- **Menu toggle:** Escape closes the mobile menu and returns focus to the toggle. The toggle reads "Menu" in both states, with `aria-controls` and `aria-expanded` (WCAG 2.5.3).
- **Landmarks:** the main nav is labelled "Main", the footer nav "Footer" and the gallery's next link "Next gallery".
- **Test coverage:** `tests/keyboard.spec.js`, `tests/nav.spec.js` (768-1024px), axe in `tests/a11y.spec.js`, and the design promises in `tests/design.spec.js`.

## Waiting on real photography

The layout is written for any mix of shapes, so nothing is tuned to the current test images. These need real photos to judge:

- the hero crop (the box is near-square on desktop, which crops a 4:5 portrait; `object-position: 50% 30%` favours faces);
- how strong the hero's develop moment feels on a real portrait;
- whether 72vh is the right Recent work height;
- the plate rhythm on a long, mixed gallery;
- whether colour photos sit as well as black and white ones on the warm-neutral grounds.
