// Photo pipeline: turns a master in src/images/ into AVIF/WebP/JPEG at several
// widths and returns a <picture>. Only the processed output in _site/img/ ships;
// masters never do (see docs/photos.md). Sharp strips EXIF/GPS by default, so
// never pass keepMetadata/withMetadata here.
import fs from "node:fs";
import path from "node:path";
import Image from "@11ty/eleventy-img";

const IMAGE_DIR = "src/images";

// Recommended master size [w, h] and placeholder tone for each photo slot.
export const MASTERS = {
  "hero.jpg": { size: [2400, 1600], tone: "#4f4842" },
  "about/miranda.jpg": { size: [1600, 2000], tone: "#8a7d72" },
  "portrait.jpg": { size: [2000, 1600], tone: "#766c64" },
  "commercial.jpg": { size: [2000, 1600], tone: "#5d5650" },
  "portfolio/portraits.jpg": { size: [2000, 2000], tone: "#a89b8f" },
  "portfolio/couples.jpg": { size: [2000, 2000], tone: "#9a8c80" },
  "portfolio/lifestyle.jpg": { size: [2000, 2000], tone: "#b3a699" },
  "portfolio/graduation.jpg": { size: [2000, 2000], tone: "#8f8277" },
  "portfolio/creative.jpg": { size: [2000, 2000], tone: "#7d7168" },
  "portfolio/events.jpg": { size: [2000, 2000], tone: "#6e635b" },
};

// Per-slot delivery settings. `sizes` mirrors the layout in style.css.
const PRESETS = {
  hero: {
    widths: [640, 1024, 1600, 2400],
    sizes: "100vw",
    priority: true,
  },
  banner: {
    widths: [640, 1024, 1600, 2400],
    sizes: "100vw",
    priority: true,
  },
  about: {
    widths: [480, 800, 1200],
    sizes: "(width <= 800px) 100vw, 40vw",
  },
  card: {
    widths: [480, 800, 1200, 1600],
    sizes: "(width <= 800px) 100vw, 50vw",
  },
  tile: {
    widths: [480, 800, 1200],
    sizes: "(width <= 800px) 100vw, 33vw",
  },
  gallery: {
    widths: [480, 800, 1200, 1600],
    sizes: "(width <= 800px) 100vw, 50vw",
  },
};

function isRealPhoto(file) {
  try {
    return fs.statSync(file).size > 0;
  } catch {
    return false;
  }
}

// A clearly labelled tonal SVG stands in until the real master exists, so
// layout, srcset and LCP can be tested. It is never a photo substitute.
function placeholder(key) {
  const { size, tone } = MASTERS[key];
  const [w, h] = size;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" fill="${tone}"/>` +
      `<text x="${Math.round(w / 40)}" y="${Math.round(w / 20)}" fill="#ffffff" fill-opacity="0.45" font-family="sans-serif" ` +
      `font-size="${Math.round(w / 60)}" text-anchor="start">PLACEHOLDER ${key} (${w}x${h})</text></svg>`,
  );
}

export async function photo(key, alt, presetName) {
  const preset = PRESETS[presetName];
  if (!preset) throw new Error(`photo: unknown preset "${presetName}"`);
  if (typeof alt !== "string") {
    throw new Error(`photo "${key}": alt is required (use "" if decorative)`);
  }
  const file = path.join(IMAGE_DIR, key);
  const real = isRealPhoto(file);
  if (!real && !MASTERS[key]) {
    throw new Error(`photo: no master or placeholder defined for "${key}"`);
  }

  const base = key.replace(/\.[^.]+$/, "").replaceAll("/", "-");
  const metadata = await Image(real ? file : placeholder(key), {
    widths: preset.widths,
    formats: ["avif", "webp", "jpeg"],
    outputDir: "_site/img/",
    urlPath: "/img/",
    sharpAvifOptions: { quality: 55 },
    sharpWebpOptions: { quality: 75 },
    sharpJpegOptions: { quality: 80, mozjpeg: true },
    filenameFormat: (id, _src, width, format) =>
      `${base}-${width}w-${id}.${format}`,
  });

  const html = Image.generateHTML(metadata, {
    alt,
    sizes: preset.sizes,
    class: "photo",
    loading: preset.priority ? "eager" : "lazy",
    decoding: preset.priority ? "sync" : "async",
    ...(preset.priority ? { fetchpriority: "high" } : {}),
  });
  // The project self-closes void elements (html-validate void-style).
  return html.replace(/<(source|img)\b([^>]*?)\s*\/?>/g, "<$1$2 />");
}
