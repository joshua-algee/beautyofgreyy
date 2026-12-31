// @ts-check
// Promises the design makes to visitors (docs/design.md): self-hosted type,
// one light ground on every page, the portfolio shows each gallery's own
// frames and size, galleries lead on to the next, and pricing states each fact
// once. The motion promises are in motion.spec.js.
import { test, expect } from "@playwright/test";
import { realContent } from "./helpers/artifact.js";
import { pages } from "./pages.js";

test.skip(({ isMobile }) => isMobile, "rendered once, on desktop");

const galleries = pages.filter((p) => p.path.startsWith("/portfolio-"));

/** What the site writes for a number of photos: "1 photograph", "12 photographs". */
const sized = (n) =>
  new RegExp(`(?<!\\d)${n} photograph${n === 1 ? "(?!s)" : "s"}`);

/** Relative luminance (WCAG) of a computed `rgb()` colour. */
function luminance(rgb) {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The background a visitor sees behind an element (first opaque ancestor). */
function groundOf(el) {
  const win = el.ownerDocument.defaultView;
  for (let n = el; n; n = n.parentElement) {
    const bg = win.getComputedStyle(n).backgroundColor;
    if (bg !== "transparent" && !/,\s*0\)$/.test(bg)) return bg;
  }
  return "rgb(255, 255, 255)";
}

test("type is self-hosted: both families load from the site itself", async ({
  page,
}) => {
  /** @type {string[]} */
  const fontRequests = [];
  page.on("request", (r) => {
    if (r.resourceType() === "font") fontRequests.push(r.url());
  });
  await page.goto("/index.html");
  const loaded = await page.locator("html").evaluate(async (root) => {
    const doc = root.ownerDocument;
    await doc.fonts.ready;
    return {
      serif: doc.fonts.check('1em "Brygada 1918"'),
      sans: doc.fonts.check('1em "Schibsted Grotesk"'),
      h1: doc.defaultView.getComputedStyle(doc.querySelector("h1")).fontFamily,
    };
  });
  expect(loaded.serif, "Brygada 1918 loaded").toBe(true);
  expect(loaded.sans, "Schibsted Grotesk loaded").toBe(true);
  expect(loaded.h1).toMatch(/^"?Brygada 1918/);
  expect(fontRequests.length).toBeGreaterThan(0);
  const origin = new URL(page.url()).origin;
  for (const url of fontRequests) {
    expect(new URL(url).origin, url).toBe(origin);
    expect(url).toMatch(/\.woff2$/);
  }
});

test("every page sits on the same light ground, home included", async ({
  page,
}) => {
  const seen = new Set();
  for (const p of pages) {
    await page.goto(p.path);
    const ground = await page.locator("body").evaluate(groundOf);
    expect(luminance(ground), p.path).toBeGreaterThan(0.8);
    seen.add(ground);
  }
  expect(seen.size, "one ground on every page").toBe(1);
});

test("home sections share the page ground", async ({ page }) => {
  await page.goto("/index.html");
  const grounds = await page.locator("html").evaluate((root) => {
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    return [
      doc.querySelector("header.hero"),
      ...doc.querySelectorAll("main > section"),
      doc.querySelector("footer"),
    ].map((el) => win.getComputedStyle(el).backgroundColor);
  });
  expect(new Set(grounds.map((g) => g)).size).toBe(1);
});

for (const p of pages.filter((p) => p.footer !== false)) {
  test(`${p.path}: ends in the light`, async ({ page }) => {
    await page.goto(p.path);
    const ground = await page.locator("footer").evaluate(groundOf);
    expect(luminance(ground)).toBeGreaterThan(0.8);
  });
}

test("the portfolio shows each gallery's own frames and how many it holds", async ({
  page,
}) => {
  const counts = new Map();
  for (const g of galleries) {
    await page.goto(g.path);
    counts.set(g.path.slice(1), await page.locator("main figure img").count());
  }
  await page.goto("/portfolio.html");
  for (const g of galleries) {
    const href = g.path.slice(1);
    const link = page.locator(`main a[href="${href}"]`);
    await expect(link, href).toHaveCount(1);
    await expect(link).toContainText(g.title);
    await expect(link).toContainText(sized(counts.get(href)));
    const frames = await link.locator("img").count();
    const own = counts.get(href);
    expect(frames, `${href} frames`).toBeGreaterThanOrEqual(Math.min(4, own));
    // A cover chosen from outside the gallery leads the strip as an extra frame.
    expect(frames, `${href} frames`).toBeLessThanOrEqual(
      Math.min(4, own + (realContent ? 1 : 0)),
    );
  }
});

test("each gallery states its size and leads on to the next one", async ({
  page,
}) => {
  for (const [i, g] of galleries.entries()) {
    await page.goto(g.path);
    const n = await page.locator("main figure img").count();
    await expect(page.locator("header")).toContainText(sized(n));
    const next = galleries[(i + 1) % galleries.length];
    if (next === g) {
      // The site's only gallery has nowhere to lead on to.
      await expect(
        page.getByRole("link", { name: /Next gallery/ }),
      ).toHaveCount(0);
      continue;
    }
    const link = page.getByRole("link", {
      name: `Next gallery: ${next.title}`,
    });
    await expect(link, g.path).toHaveAttribute("href", next.path.slice(1));
    await expect(
      page.getByRole("link", { name: "All galleries" }),
    ).toHaveAttribute("href", "portfolio.html");
  }
});

test("pricing states what both sessions share once, and what differs per session", async ({
  page,
}) => {
  await page.goto("/pricing.html");
  const text = (await page.locator("main").innerText()).toLowerCase();
  const count = (s) => text.split(s.toLowerCase()).length - 1;
  for (const shared of ["1–2 people", "1 location", "styling assistance"]) {
    expect(count(shared), shared).toBe(1);
  }
  for (const own of [
    "$200",
    "$125",
    "35+ edited digital images",
    "15+ edited digital images",
    "2–3 week turnaround",
    "1 week turnaround",
  ]) {
    expect(count(own), own).toBe(1);
  }
});
