// The commercial page is built only while commercial work is offered
// (src/_data/site.json `services.commercial`, config/services.js). Switched
// off, Eleventy skips writing it; the template stays, ready to switch back on.
export default {
  eleventyComputed: {
    permalink: (data) =>
      data.services.commercial ? "/commercial.html" : false,
  },
};
