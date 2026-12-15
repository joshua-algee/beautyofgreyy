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
import { basename, join } from "node:path";
import Image from "@11ty/eleventy-img";
import { GALLERIES, SLOTS } from "./cms.js";

export const CACHE_DIR = process.env.IMAGE_CACHE_DIR || ".cache";

/** Encoding settings; part of every output file's hash. */
export const IMAGE_OPTIONS = {
  formats: ["avif", "webp", "jpeg"],
  sharpAvifOptions: { quality: 55 },
  sharpWebpOptions: { quality: 75 },
  sharpJpegOptions: { quality: 80, mozjpeg: true },
};

// Per-slot delivery settings. `sizes` mirrors the layout in style.css.
// `natural` photos keep their own shape (gallery pages); the rest fill a
// CSS-sized box with object-fit: cover.
const PRESETS = {
  hero: {
    widths: [640, 1024, 1600, 2400],
    sizes: "(width <= 800px) 100vw, 58vw",
    priority: true,
  },
  about: { widths: [480, 800, 1200], sizes: "(width <= 950px) 100vw, 45vw" },
  card: {
    widths: [480, 800, 1200, 1600],
    sizes: "(width <= 800px) 100vw, 50vw",
  },
  tile: { widths: [480, 800, 1200], sizes: "(width <= 800px) 100vw, 40vw" },
  gallery: {
    widths: [480, 800, 1200, 1600],
    sizes: "(width <= 800px) 100vw, 50vw",
  },
  galleryPhoto: {
    widths: [480, 800, 1200, 1800],
    sizes: "(width <= 900px) 100vw, 900px",
    natural: true,
  },
  galleryLead: {
    widths: [480, 800, 1200, 1800],
    sizes: "(width <= 900px) 100vw, 900px",
    natural: true,
    priority: true,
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
  { cacheDir = CACHE_DIR, options = IMAGE_OPTIONS } = {},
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

  const html = Image.generateHTML(metadata, {
    alt,
    sizes: preset.sizes,
    class: preset.natural ? "photo-natural" : "photo",
    loading: preset.priority ? "eager" : "lazy",
    decoding: preset.priority ? "sync" : "async",
    ...(preset.priority ? { fetchpriority: "high" } : {}),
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
 * `{% photo item, "preset", "" %}` marks this use as decorative.
 */
export async function photo(item, presetName, altOverride) {
  if (!item) throw new Error(`photo: missing photo for preset "${presetName}"`);
  const alt = altOverride ?? item.alt;
  if (typeof alt !== "string") {
    throw new Error(`photo: alt is required (use "" if decorative)`);
  }
  return (await renderPhoto(item, presetName, alt)).html;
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
}

/* Local development without WordPress: labelled tonal placeholders. */

const SLOT_SHAPES = {
  hero: [2000, 2500, "#4f4842"],
  about: [1600, 2000, "#8a7d72"],
  "portrait-service": [2000, 1600, "#766c64"],
  "commercial-service": [2000, 1600, "#5d5650"],
};
// Mixed shapes so gallery layouts are exercised with portrait, landscape and square photos.
const GALLERY_SHAPES = [
  [960, 1200],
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
