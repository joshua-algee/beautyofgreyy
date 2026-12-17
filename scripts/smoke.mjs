#!/usr/bin/env node
// Post-deploy smoke test: a few cheap HTTP checks against a live (or local) site.
//
//   node scripts/smoke.mjs https://beautyofgreyy.com/ [--retries 6] [--delay 10000]
//
// It proves the deployment is serving the site, not that every feature works
// (Playwright already did that before deploy). Uses only Node built-ins, so the
// deploy workflow can run it without `npm ci`.
import { pathToFileURL } from "node:url";
import { pages } from "../tests/pages.js";

// Gallery pages exist only for non-empty galleries, so a CMS change could
// legitimately remove one. Check the fixed pages only.
const CORE_PAGES = pages.filter((p) => !p.path.startsWith("/portfolio-"));
const ASSETS = ["/style.css", "/script.js"];
// Repo files must never be served (the build ships only src/ output).
const PRIVATE_PATHS = ["/package.json", "/CLAUDE.md", "/README.md"];

// A truncated or error-template body is usually tiny. These floors are far below
// the real sizes, so they only catch "something is badly wrong".
const MIN_HTML_BYTES = 1000;
const MIN_ASSET_BYTES = 500;
const TIMEOUT_MS = 15_000;

/** @param {string} url */
async function get(url) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Ask intermediaries not to answer from cache (best effort).
    headers: { "cache-control": "no-cache" },
  });
  const body = Buffer.from(await res.arrayBuffer());
  return {
    status: res.status,
    type: res.headers.get("content-type") ?? "",
    body,
  };
}

/**
 * One pass of all checks.
 * @param {string} baseUrl Site root, e.g. https://beautyofgreyy.com/
 * @returns {Promise<string[]>} Human-readable problems; empty means healthy.
 */
export async function checkSite(baseUrl) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const at = (/** @type {string} */ p) =>
    new URL(p.replace(/^\//, ""), base).href;
  /** @type {string[]} */
  const problems = [];
  /** @param {string} label @param {() => Promise<void>} fn */
  const attempt = async (label, fn) => {
    try {
      await fn();
    } catch (err) {
      problems.push(`${label}: ${err instanceof Error ? err.message : err}`);
    }
  };

  let homeHtml = "";
  for (const page of CORE_PAGES) {
    await attempt(page.path, async () => {
      const r = await get(at(page.path));
      if (r.status !== 200)
        return void problems.push(`${page.path}: status ${r.status}`);
      if (!r.type.includes("text/html"))
        problems.push(`${page.path}: content-type "${r.type}"`);
      if (r.body.length < MIN_HTML_BYTES)
        problems.push(`${page.path}: only ${r.body.length} bytes`);
      const html = r.body.toString("utf8");
      const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "(none)";
      if (!title.startsWith(page.title))
        problems.push(
          `${page.path}: title "${title}", expected "${page.title}…"`,
        );
      if (page.path === "/index.html") homeHtml = html;
    });
  }

  for (const asset of ASSETS) {
    await attempt(asset, async () => {
      const r = await get(at(asset));
      if (r.status !== 200)
        return void problems.push(`${asset}: status ${r.status}`);
      if (r.body.length < MIN_ASSET_BYTES)
        problems.push(`${asset}: only ${r.body.length} bytes`);
    });
  }

  // The image pipeline copies photos into img/; one image proves that step ran.
  await attempt("home page image", async () => {
    const src = homeHtml.match(/<img[^>]+src="([^"]+)"/)?.[1];
    if (!src) return void problems.push("/index.html: no <img> found");
    const r = await get(new URL(src, at("/index.html")).href);
    if (r.status !== 200 || !r.type.startsWith("image/") || r.body.length === 0)
      problems.push(
        `${src}: status ${r.status}, type "${r.type}", ${r.body.length} bytes`,
      );
  });

  for (const p of PRIVATE_PATHS) {
    await attempt(p, async () => {
      const r = await get(at(p));
      if (r.status !== 404)
        problems.push(`${p}: expected 404, got ${r.status}`);
    });
  }

  return problems;
}

/**
 * Runs the checks, retrying because GitHub Pages and its CDN can take a minute
 * to start serving a fresh deployment. Throws if it never becomes healthy.
 * @param {string} baseUrl
 * @param {{ retries?: number, delayMs?: number }} [opts]
 */
export async function runSmoke(
  baseUrl,
  { retries = 6, delayMs = 10_000 } = {},
) {
  /** @type {string[]} */
  let problems = [];
  for (let attempt = 1; attempt <= retries; attempt++) {
    problems = await checkSite(baseUrl);
    if (problems.length === 0) {
      console.log(`Smoke test passed for ${baseUrl} (attempt ${attempt}).`);
      return;
    }
    console.log(
      `Attempt ${attempt}/${retries} found ${problems.length} problem(s):\n  - ${problems.join("\n  - ")}`,
    );
    if (attempt < retries) await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(
    `Smoke test failed for ${baseUrl}:\n  - ${problems.join("\n  - ")}`,
  );
}

// CLI entry point (skipped when imported by tests).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [url, ...rest] = process.argv.slice(2);
  /** @param {string} flag @param {number} fallback */
  const num = (flag, fallback) => {
    const i = rest.indexOf(flag);
    return i >= 0 ? Number(rest[i + 1]) : fallback;
  };
  if (!url) {
    console.error(
      "Usage: node scripts/smoke.mjs <site-url> [--retries n] [--delay ms]",
    );
    process.exit(2);
  }
  runSmoke(url, {
    retries: num("--retries", 6),
    delayMs: num("--delay", 10_000),
  }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
