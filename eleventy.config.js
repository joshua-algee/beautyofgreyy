import { join } from "node:path";
import { photo, publishImages, resetUsedImages } from "./config/photos.js";

// Eleventy 3 config. Pages are Nunjucks templates in src/; output is _site/,
// which is exactly what gets deployed (nothing outside src/ ships except CNAME).
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/style.css");
  eleventyConfig.addPassthroughCopy("src/script.js");
  // Photos go through the {% photo %} shortcode (config/photos.js). Processed
  // files are cached in .cache/img; each build copies in only what it used.
  eleventyConfig.addAsyncShortcode("photo", photo);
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
