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
    // Browser code shipped to visitors (classic <script defer>, not a module).
    files: ["src/script.js"],
    languageOptions: { sourceType: "script", globals: globals.browser },
  },
]);
