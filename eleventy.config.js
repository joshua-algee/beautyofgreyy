import { join } from "node:path";
import {
  galleryRows,
  photoCount,
  printRow,
  shapeOf,
  stripPhotos,
} from "./config/gallery.js";
import {
  photo,
  publishImages,
  resetUsedImages,
  shareImage,
} from "./config/photos.js";

// Eleventy 3 config. Pages are Nunjucks templates in src/; output is _site/,
// which is exactly what gets deployed (nothing outside src/ ships except CNAME).
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/style.css");
  eleventyConfig.addPassthroughCopy("src/script.js");
  // Self-hosted WOFF2 type with its OFL licences (docs/design.md).
  eleventyConfig.addPassthroughCopy("src/fonts");
  // The client's logo (also the SVG favicon) and the raster favicon fallbacks.
  // Never under img/, which publishImages empties of anything a build did not
  // use. favicon.ico sits at the root, where browsers look for it unasked.
  eleventyConfig.addPassthroughCopy("src/brand");
  eleventyConfig.addPassthroughCopy("src/favicon.ico");
  // Photos go through the {% photo %} shortcode (config/photos.js). Processed
  // files are cached in .cache/img; each build copies in only what it used.
  eleventyConfig.addAsyncShortcode("photo", photo);
  // The link-preview image, from the real hero photo only (seo.njk).
  eleventyConfig.addAsyncShortcode("shareImage", shareImage);
  // Photo composition, order always kept (config/gallery.js): gallery-page
  // rows, the home Recent work row, shapes and "12 photographs" counts.
  eleventyConfig.addFilter("galleryRows", galleryRows);
  eleventyConfig.addFilter("printRow", printRow);
  eleventyConfig.addFilter("stripPhotos", stripPhotos);
  eleventyConfig.addFilter("shapeOf", shapeOf);
  eleventyConfig.addFilter("photoCount", photoCount);
  eleventyConfig.on("eleventy.before", resetUsedImages);
  eleventyConfig.on("eleventy.after", ({ directories }) =>
    publishImages(join(directories.output, "img")),
  );
  // CNAME lives at the repo root and is never edited, only copied.
  eleventyConfig.addPassthroughCopy({ CNAME: "CNAME" });
}

export const config = {
  dir: { input: "src", output: "_site" },
  templateFormats: ["njk"],
  htmlTemplateEngine: "njk",
};
