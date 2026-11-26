// Eleventy 3 config. Pages are Nunjucks templates in src/; output is _site/,
// which is exactly what gets deployed (nothing outside src/ ships except CNAME).
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/style.css");
  eleventyConfig.addPassthroughCopy("src/script.js");
  // Photos are CSS background-images for now; T6 replaces this with
  // processed output from eleventy-img so originals never ship.
  eleventyConfig.addPassthroughCopy("src/images");
  // CNAME lives at the repo root and is never edited, only copied.
  eleventyConfig.addPassthroughCopy({ CNAME: "CNAME" });
}

export const config = {
  dir: { input: "src", output: "_site" },
  templateFormats: ["njk"],
  htmlTemplateEngine: "njk",
};
