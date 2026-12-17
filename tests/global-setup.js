// @ts-check
// Runs once before any test, after the web server is up. If a page in the
// inventory is missing from the served site, fail here with a route-level
// message instead of letting dozens of specs fail on missing elements.
import { pages } from "./pages.js";

export default async function globalSetup(config) {
  const base = config.projects[0].use.baseURL ?? "http://localhost:4173";
  const missing = [];
  for (const { path } of pages) {
    const res = await fetch(new URL(path, base));
    if (res.status !== 200) missing.push(`${path} -> HTTP ${res.status}`);
  }
  if (missing.length === 0) return;
  throw new Error(
    `The site served at ${base} is missing ${missing.length} page(s) from tests/pages.js:\n` +
      missing.map((m) => `  ${m}`).join("\n") +
      "\n\nLikely causes: the server on this port was built from a different " +
      "source (a stale `npm run serve`, or a build made with WORDPRESS_URL set, " +
      "which omits empty galleries); or tests/pages.js lists a page that no " +
      "longer exists. Stop the server on the port and rerun.",
  );
}
