// @ts-check
// The page inventory (tests/pages.js) and the served local build agree, and no
// internal link on any page points at a page that does not exist. Failures name
// the route, so a missing page never surfaces as a null reference elsewhere.
import { test, expect } from "@playwright/test";
import { GALLERIES } from "../config/cms.js";
import { realContent } from "./helpers/artifact.js";
import { allPages, pages } from "./pages.js";

test.skip(({ isMobile }) => isMobile, "site-level checks run once");

test("the inventory lists exactly the galleries the site defines", () => {
  const byPath = (a, b) => a.path.localeCompare(b.path);
  const listed = allPages
    .filter((p) => p.path.startsWith("/portfolio-"))
    .map(({ path, title }) => ({ path, title }))
    .sort(byPath);
  const defined = GALLERIES.map((g) => ({
    path: `/portfolio-${g.key}.html`,
    title: g.name,
  })).sort(byPath);
  expect(listed).toEqual(defined);
});

test("the suite knows whether the site shows placeholders or real photos", async ({
  request,
}) => {
  // Read wrongly, tests/helpers/artifact.js would skip checks without a word.
  let placeholders = 0;
  for (const { path } of pages) {
    const html = await (await request.get(path)).text();
    placeholders += html.split('alt="Placeholder').length - 1;
  }
  expect(placeholders > 0).toBe(!realContent);
});

test("the portfolio links to exactly the gallery pages the site has", async ({
  request,
}) => {
  const html = await (await request.get("/portfolio.html")).text();
  const linked = [...html.matchAll(/<a\b[^>]*\bhref="(portfolio-[^"]+)"/g)].map(
    (m) => `/${m[1]}`,
  );
  const listed = pages
    .map((p) => p.path)
    .filter((p) => p.startsWith("/portfolio-"));
  expect(listed.length).toBeGreaterThan(0);
  expect([...new Set(linked)].sort()).toEqual(listed.sort());
});

test("every inventory route is served", async ({ request }) => {
  for (const { path } of pages) {
    const res = await request.get(path);
    expect(res.status(), `route ${path}`).toBe(200);
  }
});

test("every internal link and image on every page resolves", async ({
  request,
}) => {
  const checked = new Set();
  for (const { path } of pages) {
    const html = await (await request.get(path)).text();
    const refs = [
      ...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g),
      ...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g),
    ].map((m) => m[1]);
    for (const ref of refs) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(ref)) continue;
      const target = new URL(ref, `http://localhost${path}`).pathname;
      if (checked.has(target)) continue;
      checked.add(target);
      const res = await request.get(target);
      expect(res.status(), `${path} links to ${ref}`).toBe(200);
    }
  }
});
