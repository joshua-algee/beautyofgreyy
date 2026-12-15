# Photos and the image pipeline

Photos come from WordPress ([cms.md](cms.md)). The photographer's guide, including export settings, is [client-guide.md](client-guide.md). This page covers how photos become website images.

## Sources

- **WordPress mode** (`WORDPRESS_URL` set): the cleaned originals of published galleries and page photos, downloaded into `.cache/cms/<sha256>.<ext>`.
- **Local mode** (no `WORDPRESS_URL`): generated, clearly labelled tonal placeholders (`PLACEHOLDER …`) in mixed portrait, landscape and square shapes. Four page photos and three or four per gallery, from `localContent()` in `config/photos.js`. They are never committed and never pass as photos. Production (`SITE_ENV=production`) refuses this mode.

## Export settings (for whoever uploads)

sRGB JPEG, quality 90+, about 2400 px on the long edge (larger is fine, never upscaled), no watermark or output sharpening. Metadata is removed on upload and again in the build, so files don't need scrubbing by hand.

## Delivery (`config/photos.js`)

`{% photo item, "preset" %}` renders the photo's own alt text. `{% photo item, "preset", "" %}` marks that use as decorative.

| Preset                       | Used for                           | Widths (px) | Shape                                   |
| ---------------------------- | ---------------------------------- | ----------- | --------------------------------------- |
| `hero`                       | Home hero (eager, `fetchpriority`) | 640–2400    | Box 4:5 desktop, cropped (`object-fit`) |
| `about`                      | About portrait                     | 480–1200    | Box, cropped                            |
| `card`                       | Home service cards                 | 480–1600    | 5:4 box, cropped                        |
| `tile`/`gallery`             | Home featured / portfolio cards    | 480–1600    | 3:4 / 4:5 box, cropped                  |
| `galleryLead`/`galleryPhoto` | Gallery pages (first eager)        | 480–1800    | Natural shape, never cropped            |

Every photo is output as AVIF q55, WebP q75 and JPEG q80 (mozjpeg). `width`/`height` attributes plus the CSS box (or `height: auto` for natural photos) reserve space, so there is no layout shift. Sharp drops EXIF/XMP/IPTC; never pass `withMetadata`/`keepMetadata`. A test checks the built files.

Boxed slots crop around the centre, so keep subjects central. Gallery pages show each photo at its own shape in one column. Portrait photos are capped at `min(640px, 64vh)` wide so they fit the screen.

## Caching

- Originals: content-addressed by the sha256 WordPress reports, which is verified on download. An unchanged photo is never downloaded again, and a replaced file has a new hash, so it is.
- Processed images: `.cache/img`, named by eleventy-img's hash of source content **and** settings. Unchanged photos are skipped. A replaced photo or a changed setting (quality, widths, formats) produces new files. Custom `filenameFormat`s break this disk cache, so don't add one.
- Each build copies only the files it used into `<output>/img` and deletes anything else there, so removed photos disappear even without emptying the output folder.
- Cold local build: about 20 s. Warm: under 1 s. Delete `.cache/` to force a cold build.

## Adding a new photo slot

1. Add the slot to `BOG_SLOTS` in `wordpress/beautyofgreyy-cms/includes/content.php` and `SLOTS` in `config/cms.js` (same slug), and bump `BOG_CMS_VERSION`.
2. Add its placeholder shape to `SLOT_SHAPES` in `config/photos.js`.
3. Render it inside a positioned box (`position: relative; isolation: isolate`) with `{% photo photos.slots["slug"], "preset" %}`. Pick or add a preset whose `sizes` match the layout in `src/style.css`.
