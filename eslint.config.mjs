import js from "@eslint/js";
import globals from "globals";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores([
    "playwright-report/",
    "playwright-report-wp/",
    "test-results/",
    "test-results-wp/",
    "_site/",
    ".cache/",
    // Vendored third-party skills (see .prettierignore).
    ".agents/",
    ".claude/skills/impeccable/",
    ".claude/skills/design-taste-frontend/",
  ]),
  {
    files: ["**/*.{js,mjs}"],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    // Browser code (classic scripts, not modules): the site's own and the dashboard's.
    files: ["src/script.js", "wordpress/beautyofgreyy-cms/assets/*.js"],
    languageOptions: { sourceType: "script", globals: globals.browser },
  },
]);
