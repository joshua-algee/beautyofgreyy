import { photo } from "./config/photos.js";

// Eleventy 3 config. Pages are Nunjucks templates in src/; output is _site/,
// which is exactly what gets deployed (nothing outside src/ ships except CNAME).
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/style.css");
  eleventyConfig.addPassthroughCopy("src/script.js");
  // Photos go through the {% photo %} shortcode (config/photos.js): only
  // processed output in _site/img/ ships, never the masters in src/images/.
  eleventyConfig.addAsyncShortcode("photo", photo);
  // CNAME lives at the repo root and is never edited, only copied.
  eleventyConfig.addPassthroughCopy({ CNAME: "CNAME" });
}

export const config = {
  dir: { input: "src", output: "_site" },
  templateFormats: ["njk"],
  htmlTemplateEngine: "njk",
};
