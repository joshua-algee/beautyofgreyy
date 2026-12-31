# Design direction: "the tonal range"

Implemented 2026-12-17 on `redesign`, replacing both earlier passes ("the tonal scale" of 2026-12-15 and its "wide frame" revision). The user's 2026-12-17 brief delegated the creative direction ("do not ask me to choose between directions"), so D3 was decided here; the user approved the result as the frontend baseline on 2026-12-17.

## Refinement 2026-12-17 (supersedes the tonal progression below)

The user did not approve the tonal-range pass: it felt worse than the previous design, and Pricing and Booking were the strongest pages. A focused refinement made them the reference for everything:

- **One ground.** Every page and section sits on paper (`--ground` #f1efeb, ink #161513). The `.tone-*` steps, the black-to-white walk on home, the dark photo grounds, the view transition and the hero "develop" animation are gone. Sections are separated by a hairline and whitespace.
- **Restrained type.** `--h1` 36-56px, `--h2` 26-36px, `--h3` 20-24px, hero headline up to 76px, prices up to 76px (was up to 160px). The oversized "Beautyofgreyy" name and its annotation lines on About are removed; the name story is an ordinary heading and three paragraphs.
- **Margins.** `--pad` is `clamp(24px, 6vw, 112px)` and `--max` 1600px. Nothing bleeds to the viewport edge any more: the home hero photo, the sessions photo and the portfolio strips all sit inside the frame.
- **Layouts kept:** Pricing and Booking unchanged apart from the type scale. Portfolio is a header, a lede and hairline-ruled rows (name and count, then a strip inside the frame). About is the intro (portrait and text), "Why Beautyofgreyy?", then "What to expect". Home is hero, Recent work, sessions, hello and the footer invitation, all on the one ground.
- **Tests:** `tests/design.spec.js` now asserts one light ground on every page (its "no load animation" test was retired by the 2026-12-21 motion system, see Motion); `tests/layout.spec.js` asserts the hero photo keeps the page margins.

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
- the "Home" nav link (restored 2026-12-22 at the user's request; the wordmark also leads home).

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

## Motion (2026-12-21, refined and slowed 2026-12-22)

The user's 2026-12-21 brief asked for a motion system ("a luxury photography studio that happens to have beautiful animations"); it replaced the earlier rule of no load animation and no scroll reveals (the hero "develop" and the view transition stay retired). A second brief on 2026-12-22 made type **opacity-only** and the photo hover slower. A third pass the same day made every fade about 25 to 35% slower and softer, started reveals earlier and overlapped related elements; the timings below are the result of watching filmstrips, not just the suggested numbers. Motion is soft and editorial, plays once per visit, and never makes anyone wait. The photograph is always there; motion only lets it arrive.

**Type fades; it never moves.** Headings fade in word by word, left to right, with overlapping timing (`script.js`, `split()` and `playHeading()`): each word fades over 1100ms and the next starts 90ms later, capped at 400ms in all (a long heading tightens its gap rather than hold the page). Supporting copy begins when the heading is about a third of the way through its fade, before the heading has finished, and paragraphs fade as whole elements (1150ms). On the home page the soft portrait joins 150ms after the text starts (`data-reveal-delay`), and the sessions photograph unveils from its foot alongside the heading, so a section arrives in overlapping layers, never all at once. Every fade uses `--ease-fade`, `cubic-bezier(0.25, 0.1, 0.25, 1)`: a smooth start and a soft, gradual finish. There is no rise, slide, mask or letter splitting (letters were tried on 2026-12-21 and retired: they needed kerning repair and still drifted up to 0.9px in WebKit). Headings stay wrapped in plain inline word spans after they have faded in, because swapping the original text back could only shift a word that is already showing; the split is abandoned (the heading fades whole) if it would change the heading's height.

**Photos.**

| Effect                                                                                 | Where                                                                                                 |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Scale settle (1.03 to 1, 1.8s, CSS only, the photo visible from the first frame)       | Home hero, About portrait, the first row of each gallery                                              |
| Clip reveal from the foot (1.45s, `--ease-mask` 0.5/0/0.2/1, starts with the text)     | Home sessions photo only                                                                              |
| Soft fade (1.25s, joins 150ms after the text)                                          | Home hello portrait                                                                                   |
| Staggered entrance (130ms apart, capped at 400ms)                                      | Recent work prints, portfolio strips, gallery rows, About steps, commercial columns, pricing sessions |
| Hover: a slow zoom to 1.035 inside the frame (1.2s, `--ease-hover` in both directions) | Recent work prints, on fine pointers only                                                             |

The hover is one CSS transition (never a keyframe animation), so entering, leaving and moving between prints all retarget from wherever the zoom has got to and nothing snaps. The dimming of the other prints and strips (700ms) and the name underlines (a colour fade, not a sudden line) use the same slow curve. The portfolio strips do not zoom: their frames are separate images with no frame of their own to contain a zoom.

**First screen.** The nav is usable at once and nothing loads behind a veil; the hero photograph is never held back (only a scale settle). The `h1` plays first, the copy above it comes with it, and the copy and actions below follow with overlap. The headline is readable by about 0.5s and the whole first screen has finished by about 1.8s (a test caps the timeline at 2s). The script waits at most 150ms for the fonts.

**One reveal on every page (2026-12-22, fourth pass).** Portfolio and Pricing are the approved reference: a one-word title fades over `--dur-word` on `--ease-fade`, then the line under it follows. Every other title is the same reveal, one word at a time (`--stagger-word` apart), so About, Book a Session and the Home hero differ from the reference only in having more words. Three things had made them look unlike it, and were fixed:

- **Text already on screen when a page opens never played.** `start()` used to leave anything in view alone unless it had `data-enter`, so About's description beside the photograph (and any block on a tall window) simply appeared. A `data-reveal="text"` block in view at load is now held by CSS like the first screen (`html:not(.motion-ready) [data-reveal="text"]:not([data-enter])`, with the same 1s failsafe) and played by `enter()` `LOAD_LEAD` (400ms) after the title, each further block `LOAD_STEP` (200ms) later, at most three steps. Photographs, lists and anything with `data-settle` in view at load still stay still (the LCP image is never held).
- **Copy above a title came with it, not after it.** The Home hero's tagline faded in with the first word, while every other page says the title first. Everything in a text block except its heading now follows the heading in reading order. The exception is a link above the heading (the gallery page's "All galleries"): wayfinding arrives with the title.
- **Booking's "What happens next" had no reveal.** Its aside now fades as a text block (the form, the nav and every button stay immediate and are never held).

**Nav.** Home is the first link (left of Portfolio) on desktop and in the mobile menu, with the wordmark also leading home. The current page carries `class="active"` and `aria-current="page"`.

**Microinteractions.**

- Text, nav and footer links draw a 1px line from the left on hover and focus, and it leaves to the right.
- Buttons invert on the micro tempo and press down 1px.
- The mobile menu fades in with `@starting-style` and its links fade in one after another (opacity only); it fades out faster on close (the `.closing` class).
- Form fields darken their underline on hover. The focus ring is instant.

**Tokens** (`:root`; phones get smaller scales and staggers in the 600px block):

| Token                                  | Value                                              |
| -------------------------------------- | -------------------------------------------------- |
| `--ease` (micro-interactions, settle)  | `cubic-bezier(0.22, 1, 0.36, 1)`                   |
| `--ease-fade` (every reveal fade)      | `cubic-bezier(0.25, 0.1, 0.25, 1)`                 |
| `--ease-hover`                         | `cubic-bezier(0.4, 0, 0.2, 1)` (gentle in and out) |
| `--ease-mask`                          | the clip reveal's curve                            |
| `--dur-micro` / `--dur-micro-out`      | 300 / 220ms                                        |
| `--dur-content` (paragraphs)           | 1150ms (was 950; phones 1050)                      |
| `--dur-word`                           | 1100ms (was 850; phones 1000)                      |
| `--dur-photo-fade`                     | 1250ms (was 950; phones 1100)                      |
| `--dur-photo` (settle, clip)           | 1450ms (was 1300; phones 1250)                     |
| `--dur-menu` (mobile menu links)       | 950ms (unchanged)                                  |
| `--dur-settle`                         | 1800ms                                             |
| `--dur-hover` / `--dur-dim`            | 1200 / 700ms                                       |
| `--stagger-word` / `-item` / `-group`  | 90 (was 70) / 130 / 90ms                           |
| `--stagger-cap`                        | 400ms (was 480)                                    |
| `--scale-photo` / `-settle` / `-hover` | 1.035 / 1.03 / 1.035                               |

**Markup.**

| Attribute                                 | Effect                                          |
| ----------------------------------------- | ----------------------------------------------- |
| `data-reveal="text"`                      | Heading (by word) plus grouped paragraph fades  |
| `data-reveal="list"`                      | Staggered items                                 |
| `data-reveal="photo"`, `"clip"`, `"soft"` | Photo effects                                   |
| `data-enter`                              | First screen, held by CSS until the script runs |
| `data-settle`                             | CSS scale settle                                |
| `data-reveal-delay`                       | Offset in ms                                    |

**Still.** The nav, the footer's links, the booking form and its heading, the pricing and commercial price lists and every hover underline stay as they were.

**Safety rules:**

- **Reduced motion.** Under `prefers-reduced-motion` nothing is held, split or animated, and switching it on mid-visit finishes everything.
- **No script.** Without JavaScript, nothing is hidden: `rv-wait` is only added by the script, and the first-screen hold applies only under `scripting: enabled`. If the script fails, a CSS failsafe shows the first screen after 1s, and a late script picks up from wherever the failsafe is instead of replaying.
- **Trigger.** A reveal starts when its top edge is 5% inside the foot of the screen (was 12%); on a slow scroll the end-of-page observer starts it the moment it first touches the screen, so either way it is well under way by reading height. Sections play once and never hide again on the way back up.
- **Never left invisible.** Content already on screen or above it when the script starts stays still. A second observer with a 300ms grace (was 450) reveals what sits in the last strip of the page. A scroll listener (`showPassed()`) shows, without animating, anything that now lies wholly above the screen, so a jump to the end leaves no held sections behind and scrolling back finds them whole. Focus inside a held block reveals it, and print shows everything.
- **Only opacity, scale and clip-path animate** (WAAPI with `fill: backwards`, so no flash and no CSP issue). The LCP photo is never hidden.
- **Tests.** `tests/motion.spec.js` covers all of this, including that no type animation uses a transform and that quick moves between prints never jump. Axe audits in `a11y.spec.js` and `seo.spec.js` run at rest (reduced motion), because mid-fade text reads as low contrast; the moving heading is audited separately.

Never: parallax, scroll hijacking, smooth scrolling, page transitions, bounce, rotation, blur, custom cursors, replays on scrolling back, or a reveal on every section.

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

Still never: all-caps tracked labels, pills, `→` in link text, gradients over photos, shadows, hover lifts, a reveal on every section, glyph icons, rounded corners. Copy stays in sentence case, except proper nouns and package names.

## Logo and favicon

Added 2026-12-30 from the client's file (an aperture with a yin-yang, the only red on the site).

- **Files:** `src/brand/logo.svg` is the client's SVG byte-for-byte (never edit it, never recolour it); the site uses it as an `<img>`, so the CSP needs nothing new. Raster fallbacks come from `node scripts/make-favicons.mjs` (`brand/favicon-32.png`, `brand/apple-touch-icon.png` on the paper ground because iOS paints transparency black, and `favicon.ico` with 16/32/48 px, served at the root). Not under `img/`, which each build empties of anything it did not use.
- **Navigation:** the mark sits immediately left of the wordmark, inside the same single link home (`alt=""`, the wordmark names the link). 40px, 36px at 800px and under, 32px at 600px and under. Vertically centred on the line, wordmark and "Photography" keep their baseline. Hover or focus dims the mark to 0.78 over the micro tempo; nothing moves. Below 380px "Photography" stacks under the name so the header fits at 320px. The Home tab stays.
- **Footer:** a 30px mark (28px on a phone) leads the footer name, decorative and not a second link. The footer's three columns need about 1300px once the mark is in, so from 1280px down the legal line takes its own row, and from 950px down the tagline stacks under the name.
- **Red stays in the logo.** It is a brand mark, not a palette entry: no red appears in `style.css` (`tests/brand.spec.js` checks).
- **Not changed:** the home hero.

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
