// Photo pipeline: turns a photo (a downloaded CMS original or a local
// placeholder) into AVIF/WebP/JPEG at several widths and returns a <picture>.
//
// Caching (docs/photos.md): processed files go to <IMAGE_CACHE_DIR>/img with
// eleventy-img's default content+options hash in the name, so an unchanged
// photo is never processed twice, a replaced photo or a changed setting gets
// new files, and the cache survives `npm run build` emptying _site/. After
// each build only the files this build used are copied into <output>/img and
// anything else there is removed, so deleted photos disappear.
//
// Sharp strips EXIF/GPS/XMP by default: never pass keepMetadata/withMetadata.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import Image from "@11ty/eleventy-img";
import sharp from "sharp";
import { GALLERIES, SLOTS } from "./cms.js";

export const CACHE_DIR = process.env.IMAGE_CACHE_DIR || ".cache";

/**
 * The deploy pipeline keeps the cache on GitHub between runs, so there it holds
 * only what the current site uses: a photo Miranda removes is removed there too.
 */
export const PRUNE_CACHE = process.env.IMAGE_CACHE_PRUNE === "true";

/** Encoding settings; part of every output file's hash. */
export const IMAGE_OPTIONS = {
  formats: ["avif", "webp", "jpeg"],
  sharpAvifOptions: { quality: 55 },
  sharpWebpOptions: { quality: 75 },
  sharpJpegOptions: { quality: 80, mozjpeg: true },
};

// Per-slot delivery settings. `sizes` mirrors the layout in style.css: the
// frame is min(100% - 2 * pad, 1600px), pad clamp(24px, 6vw, 112px), and
// `side` is the space outside it. tests/layout.spec.js checks every value
// against the rendered width at 390-2560px. `natural` photos keep their own
// shape (gallery pages, portfolio strips); the rest fill a CSS-sized box with
// object-fit: cover.
const PAD = "clamp(24px, 6vw, 112px)";
const FRAME = `min(100vw - 2 * ${PAD}, 1600px)`;
const GAP = "clamp(16px, 2vw, 32px)";
const vh = (n) => `${Math.round(n * 10) / 10}vh`;
const ratio = (p) => p.width / p.height;
const px = (n) => `${Math.round(n)}px`;
const GALLERY_WIDTHS = [480, 800, 1200, 1800, 2400];

const PRESETS = {
  // Home hero: the 7fr column of a 5fr/7fr grid inside the frame; the full
  // frame width on phones.
  hero: {
    widths: [640, 1024, 1600, 2400],
    sizes: `(width <= 800px) ${FRAME}, calc((${FRAME} - clamp(24px, 4vw, 72px)) * 7 / 12)`,
    priority: true,
  },
  // Home Recent work: covers at one shared height, each taking its share of
  // the frame (config/gallery.js printRow), never taller than 60vh; stacked
  // full width on phones.
  print: {
    widths: [480, 800, 1200, 1600],
    sizes: ({ print }) =>
      `(width <= 600px) calc(100vw - 2 * ${PAD}), min((${FRAME} - ${print.count - 1} * ${GAP}) * ${print.share.toFixed(4)}, ${vh(60 * print.ratio)})`,
  },
  // Home sessions: the left half of the frame; the full frame on phones.
  card: {
    widths: [640, 1024, 1600, 2400],
    sizes: `(width <= 800px) ${FRAME}, calc(${FRAME} / 2 - ${GAP} / 2)`,
  },
  // Home about teaser: a small, close portrait (a quarter of the frame).
  aboutSmall: {
    widths: [400, 640, 960],
    sizes: `(width <= 800px) calc(${FRAME} * 0.6), calc(${FRAME} * 0.25)`,
  },
  // About page: 5/12 of the frame, never taller than 85vh (68vh wide at
  // 4:5); full frame width on tablets and phones, same height cap.
  about: {
    widths: [480, 800, 1200, 1600],
    sizes: `(width <= 800px) min(${FRAME}, 68vh), min((${FRAME} - ${GAP}) * 5 / 12, 68vh)`,
  },
  // Portfolio index: each gallery's first frames at one strip height, at
  // their own shape.
  strip: {
    widths: [320, 640, 960],
    sizes: (p) =>
      `(width <= 600px) ${px(132 * ratio(p))}, calc(clamp(130px, 13vw, 220px) * ${ratio(p).toFixed(3)})`,
    natural: true,
  },
  // Gallery pages (config/gallery.js galleryRows). Every photo is whole and
  // at most 88vh tall. A lone landscape spans the frame; a lone portrait or
  // square takes up to 58% of it (the frame below 800px); the intimate one
  // is at most 60vh tall and 40% wide (75% below 800px); a pair halves it
  // (stacked on phones). The first photo of a page is its LCP (priority).
  plateWide: {
    widths: GALLERY_WIDTHS,
    sizes: (p) => `min(${FRAME}, ${vh(88 * ratio(p))})`,
    natural: true,
  },
  plateSingle: {
    widths: GALLERY_WIDTHS,
    sizes: (p) =>
      `(width <= 800px) min(${FRAME}, ${vh(88 * ratio(p))}), min(${FRAME} * 0.58, ${vh(88 * ratio(p))})`,
    natural: true,
  },
  plateIntimate: {
    widths: GALLERY_WIDTHS,
    sizes: (p) =>
      `(width <= 800px) min(${FRAME} * 0.75, ${vh(60 * ratio(p))}), min(${FRAME} * 0.4, ${vh(60 * ratio(p))})`,
    natural: true,
  },
  platePair: {
    widths: GALLERY_WIDTHS,
    sizes: (p) =>
      `(width <= 600px) min(${FRAME}, ${vh(88 * ratio(p))}), min((${FRAME} - ${GAP}) / 2, ${vh(88 * ratio(p))})`,
    natural: true,
  },
};

/** Output files used by the current build (absolute cache paths). */
const used = new Set();

/**
 * @param {{ file?: string, source?: Buffer | string, alt?: string }} photo
 * @param {string} presetName
 * @param {string} alt
 * @param {{ cacheDir?: string, options?: typeof IMAGE_OPTIONS }} [opts]
 */
export async function renderPhoto(
  photo,
  presetName,
  alt,
  { cacheDir = CACHE_DIR, options = IMAGE_OPTIONS, lead = false } = {},
) {
  const preset = PRESETS[presetName];
  if (!preset) throw new Error(`photo: unknown preset "${presetName}"`);
  const source = photo.file ?? photo.source;
  if (!source) throw new Error("photo: no file or source to process");

  const metadata = await Image(source, {
    widths: preset.widths,
    ...options,
    outputDir: join(cacheDir, "img"),
    urlPath: "/img/",
  });
  const files = Object.values(metadata)
    .flat()
    .map((entry) => entry.outputPath);
  files.forEach((f) => used.add(f));

  const priority = preset.priority || lead;
  const html = Image.generateHTML(metadata, {
    alt,
    sizes:
      typeof preset.sizes === "function" ? preset.sizes(photo) : preset.sizes,
    class: preset.natural ? "photo-natural" : "photo",
    loading: priority ? "eager" : "lazy",
    decoding: priority ? "sync" : "async",
    ...(priority ? { fetchpriority: "high" } : {}),
  });
  // The project self-closes void elements (html-validate void-style).
  return {
    // Quoted values are skipped, so a ">" inside alt text cannot end the tag.
    html: html.replace(
      /<(source|img)\b((?:[^>"']|"[^"]*"|'[^']*')*?)\s*\/?>/g,
      "<$1$2 />",
    ),
    files: files.map((f) => basename(f)),
  };
}

/**
 * `{% photo item, "preset" %}` uses the photo's own alt text;
 * `{% photo item, "preset", "" %}` marks this use as decorative;
 * `{% photo item, "preset", null, true %}` loads it first (the page's LCP).
 */
export async function photo(item, presetName, altOverride, lead = false) {
  if (!item) throw new Error(`photo: missing photo for preset "${presetName}"`);
  const alt = altOverride ?? item.alt;
  if (typeof alt !== "string") {
    throw new Error(`photo: alt is required (use "" if decorative)`);
  }
  return (await renderPhoto(item, presetName, alt, { lead: lead === true }))
    .html;
}

/**
 * The link-preview image: the photo cropped to 1200x630 (the shape social
 * networks show), JPEG, no metadata. Returns its site path.
 * @param {{ file?: string, source?: Buffer | string, sha256?: string }} item
 */
export async function shareImage(item, cacheDir = CACHE_DIR) {
  const source = item.file ?? item.source;
  if (!source) throw new Error("shareImage: no file or source to process");
  const name = `share-${(item.sha256 ?? "hero").slice(0, 16)}.jpg`;
  const out = join(cacheDir, "img", name);
  if (!existsSync(out)) {
    mkdirSync(dirname(out), { recursive: true });
    await sharp(source)
      .rotate()
      .resize(1200, 630, { fit: "cover", position: "attention" })
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(out);
  }
  used.add(out);
  return `/img/${name}`;
}

export function resetUsedImages() {
  used.clear();
}

/** Copies this build's images into `targetDir` and removes stale ones. */
export function publishImages(targetDir) {
  mkdirSync(targetDir, { recursive: true });
  const wanted = new Map([...used].map((f) => [basename(f), f]));
  for (const name of readdirSync(targetDir)) {
    if (!wanted.has(name)) rmSync(join(targetDir, name), { force: true });
  }
  for (const [name, from] of wanted) {
    const to = join(targetDir, name);
    if (!existsSync(to) || statSync(to).size !== statSync(from).size) {
      copyFileSync(from, to);
    }
  }
  if (PRUNE_CACHE && wanted.size > 0) {
    const cache = join(CACHE_DIR, "img");
    for (const name of readdirSync(cache)) {
      if (!wanted.has(name)) rmSync(join(cache, name), { force: true });
    }
  }
}

/* Local development without WordPress: labelled tonal placeholders. */

const SLOT_SHAPES = {
  hero: [2000, 2500, "#4f4842"],
  about: [1600, 2000, "#8a7d72"],
  "portrait-service": [2000, 1600, "#766c64"],
  "commercial-service": [2000, 1600, "#5d5650"],
};
// Mixed shapes so gallery layouts are exercised with portrait, landscape and square photos.
// The cycle gives same-ratio portrait pairs (Portraits, Events), lone
// portraits next to a different ratio (Lifestyle) and odd counts.
const GALLERY_SHAPES = [
  [960, 1200],
  [800, 1000],
  [1200, 800],
  [1000, 1000],
  [800, 1200],
];
const GALLERY_COUNTS = [4, 3, 4, 3, 4, 3];
const TONES = [
  "#a89b8f",
  "#9a8c80",
  "#b3a699",
  "#8f8277",
  "#7d7168",
  "#6e635b",
];

function placeholder(label, [w, h, tone], alt) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="${tone}"/>` +
    `<text x="${Math.round(w / 40)}" y="${Math.round(w / 20)}" fill="#ffffff" fill-opacity="0.45" font-family="sans-serif" ` +
    `font-size="${Math.round(w / 40)}" text-anchor="start">PLACEHOLDER ${label} (${w}x${h})</text></svg>`;
  return { source: Buffer.from(svg), width: w, height: h, alt, caption: "" };
}

/** Same shape as fetchCmsContent() output, built from placeholders. */
export function localContent() {
  return {
    slots: Object.fromEntries(
      Object.entries(SLOTS).map(([key, label]) => [
        key,
        placeholder(key, SLOT_SHAPES[key], `Placeholder: ${label}`),
      ]),
    ),
    galleries: GALLERIES.map(({ key, name }, g) => ({
      key,
      cover: null,
      photos: Array.from({ length: GALLERY_COUNTS[g] }, (_, i) =>
        placeholder(
          `${key} ${i + 1}`,
          [...GALLERY_SHAPES[(g + i) % GALLERY_SHAPES.length], TONES[g]],
          `Placeholder photo ${i + 1} of ${GALLERY_COUNTS[g]}, ${name}`,
        ),
      ),
    })),
  };
}
