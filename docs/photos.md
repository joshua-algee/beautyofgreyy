# Photo intake

How photography gets onto the site. The pipeline is `config/photos.js` (the `{% photo %}` shortcode, built on `@11ty/eleventy-img`). Masters live in `src/images/` and are **never published**; only processed AVIF/WebP/JPEG output in `_site/img/` ships, with EXIF/XMP/IPTC stripped.

## Export settings

- sRGB JPEG, quality 90 or higher, at the master size below. Do not pre-sharpen for the web and do not watermark.
- Metadata is stripped at build, so there is no need to scrub files by hand.
- Use the exact filename and folder from the table. Replacing a file in place is all that is needed; the build regenerates every size.
- Keep the subject near the centre. Slots crop with `object-fit: cover`, and the crop differs between desktop and mobile.

## Delivered output (set per slot in `config/photos.js`)

AVIF q55, WebP q75, JPEG q80 (mozjpeg), at 480 to 2400 px wide depending on the slot. Hero images are `loading="eager"` with `fetchpriority="high"`; every other photo is lazy. `width`/`height` come from the master, and the parent box's CSS size reserves the space, so there is no layout shift.

## Photos to provide

| File (in `src/images/`)    | Master size | Ratio | Where it appears                                      |
| -------------------------- | ----------- | ----- | ----------------------------------------------------- |
| `hero.jpg`                 | 2000×2500   | 4:5   | Home hero, beside the headline (portrait orientation) |
| `about/miranda.jpg`        | 1600×2000   | 4:5   | Home about preview, About page                        |
| `portrait.jpg`             | 2000×1600   | 5:4   | Home "Portrait Photography" card                      |
| `commercial.jpg`           | 2000×1600   | 5:4   | Home "Commercial Photography" card                    |
| `portfolio/portraits.jpg`  | 2000×2000   | 1:1   | Portfolio card and home mini-gallery                  |
| `portfolio/couples.jpg`    | 2000×2000   | 1:1   | Portfolio card                                        |
| `portfolio/lifestyle.jpg`  | 2000×2000   | 1:1   | Portfolio card                                        |
| `portfolio/graduation.jpg` | 2000×2000   | 1:1   | Portfolio card and home mini-gallery                  |
| `portfolio/creative.jpg`   | 2000×2000   | 1:1   | Portfolio card and home mini-gallery                  |
| `portfolio/events.jpg`     | 2000×2000   | 1:1   | Portfolio card                                        |

Larger masters are fine; smaller ones are never upscaled.

## Placeholders

Until a master is a real file (non-empty), the build generates a tonal SVG labelled `PLACEHOLDER <file>` so layout, srcset and LCP can be tested. They are generated at build time and not committed. `test.fixme("all photo masters are real photos")` in `tests/smoke.spec.js` flips to `test` once real photos land.

## Alt text

`{% photo "file.jpg", "alt text", "preset" %}`: the alt argument is required. Use `""` only when the photo is decorative or the same information is in adjacent visible text (hero backdrop, labelled cards and tiles). The About portrait currently says "Portrait of Miranda Grey Yax" and should be reviewed with the real photo. Never write descriptions of photos nobody has seen; alt text for real work is written with and approved by the photographer.

## Adding a new slot

1. Add the file and its recommended size/tone to `MASTERS` in `config/photos.js`.
2. Pick (or add) a preset there; its `sizes` must match the slot's layout width in `src/style.css`.
3. Put `{% photo ... %}` inside a positioned container (`position: relative; isolation: isolate`); `.photo` fills it.
