# Photos and the image pipeline

Photos come from WordPress ([cms.md](cms.md)). The photographer's guide, including export settings, is [client-guide.md](client-guide.md). This page covers how photos become website images.

## Sources

- **WordPress mode** (`WORDPRESS_URL` set): the cleaned originals of published galleries and page photos, downloaded into `.cache/cms/<sha256>.<ext>`.
- **Local mode** (no `WORDPRESS_URL`): generated, clearly labelled tonal placeholders (`PLACEHOLDER …`) in mixed portrait, landscape and square shapes. Four page photos and three or four per gallery, from `localContent()` in `config/photos.js`. They are never committed and never pass as photos. Production (`SITE_ENV=production`) refuses this mode.

## Export settings (for whoever uploads)

sRGB JPEG, quality 90+, about 2400 px on the long edge (larger is fine, never upscaled), no watermark or output sharpening. Metadata is removed on upload and again in the build, so files don't need scrubbing by hand.

## Delivery (`config/photos.js`)

`{% photo item, "preset" %}` renders the photo's own alt text. `{% photo item, "preset", "" %}` marks that use as decorative. `{% photo item, "preset", null, true %}` loads it first (`fetchpriority`, the page's LCP).

| Preset                                                | Used for                                                          | Widths (px) | Shape                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------- | ----------- | ---------------------------------------------------------- |
| `hero`                                                | Home hero, 7/12 of the frame to the right screen edge (eager)     | 640–2400    | Full-height box, cropped (`object-fit`)                    |
| `print`                                               | Home Recent work: covers at one shared height (`printRow`)        | 480–1600    | 4:5, 1:1 or 3:2 box by shape, at most 72vh tall, cropped   |
| `card`                                                | Home sessions photo, from the left screen edge to the middle      | 640–2400    | Spans the section's height plus the seam above, cropped    |
| `aboutSmall`                                          | Home "hello" portrait, a quarter of the frame                     | 400–960     | 4:5 box, cropped                                           |
| `about`                                               | About page portrait, 5/12 of the frame                            | 480–1600    | 4:5 box, at most 85vh tall, cropped                        |
| `strip`                                               | Portfolio index: the cover, then up to three more (`stripPhotos`) | 320–960     | Natural shape at the strip's height                        |
| `plateWide`/`plateSingle`/`plateIntimate`/`platePair` | Gallery pages, by row (`galleryRows`)                             | 480–2400    | Natural shape, never cropped, at most 88vh (intimate 60vh) |

Every photo is output as AVIF q55, WebP q75 and JPEG q80 (mozjpeg). `width`/`height` attributes plus the CSS box (or `height: auto` for natural photos) reserve space, so there is no layout shift. Sharp drops EXIF/XMP/IPTC; never pass `withMetadata`/`keepMetadata`. A test checks the built files.

Boxed slots crop around the centre (the hero slightly above it), so keep subjects central. Gallery pages show each photo whole at its own shape, no taller than 88vh: two consecutive photos of the same shape and a similar ratio share a row, a lone landscape spans the frame, and lone portraits and squares alternate sides with every third set smaller (`config/gallery.js`, rationale in [design.md](design.md)).

**`sizes` must match the layout.** Each preset's `sizes` mirrors `style.css` (the frame is `min(100vw - 2 * clamp(20px, 4.5vw, 80px), 1920px)`); the gallery, strip and print presets compute it per photo from its ratio, its height cap or its share of the row. `tests/layout.spec.js` resolves every image's `sizes` at 390-2560px and fails if it asks for less than the rendered width or more than 1.3x of it, and fails if any content image has no reserved size before it loads. Change a layout, then update its preset.

## Caching

- Originals: content-addressed by the sha256 WordPress reports, which is verified on download. An unchanged photo is never downloaded again, and a replaced file has a new hash, so it is.
- Processed images: `.cache/img`, named by eleventy-img's hash of source content **and** settings. Unchanged photos are skipped. A replaced photo or a changed setting (quality, widths, formats) produces new files. Custom `filenameFormat`s break this disk cache, so don't add one.
- Each build copies only the files it used into `<output>/img` and deletes anything else there, so removed photos disappear even without emptying the output folder.
- Cold local build: about 20 s. Warm: under 1 s. Delete `.cache/` to force a cold build.

## Adding a new photo slot

1. Add the slot to `BOG_SLOTS` in `wordpress/beautyofgreyy-cms/includes/content.php` and `SLOTS` in `config/cms.js` (same slug), and bump `BOG_CMS_VERSION`.
2. Add its placeholder shape to `SLOT_SHAPES` in `config/photos.js`.
3. Render it inside a positioned box (`position: relative; isolation: isolate`) with `{% photo photos.slots["slug"], "preset" %}`. Pick or add a preset whose `sizes` match the layout in `src/style.css`.
