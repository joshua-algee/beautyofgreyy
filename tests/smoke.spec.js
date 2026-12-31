// @ts-check
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pages } from "./pages.js";

// The built site on disk: the artifact under test in CI (playwright.config.js).
const SITE = process.env.SITE_DIR || "_site";

for (const p of pages) {
  test.describe(p.path, () => {
    test("loads with title, one h1, nav, footer and no errors", async ({
      page,
    }) => {
      /** @type {string[]} */
      const problems = [];
      page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
      page.on("console", (msg) => {
        if (msg.type() === "error") problems.push(`console: ${msg.text()}`);
      });
      page.on("response", (res) => {
        if (res.status() >= 400) problems.push(`${res.status()} ${res.url()}`);
      });

      const response = await page.goto(p.path);
      expect(response?.status()).toBe(200);
      await page.waitForLoadState("networkidle");

      await expect(page).toHaveTitle(new RegExp(`^${p.title}`));
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("nav.navbar")).toHaveCount(1);
      await expect(page.locator("footer")).toHaveCount(
        p.footer === false ? 0 : 1,
      );
      if (p.noindex) {
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
          "content",
          /noindex/,
        );
      } else {
        await expect(page.locator('meta[name="description"]')).toHaveAttribute(
          "content",
          /\S{10,}/,
        );
      }

      const active = page.locator(".nav-links a.active");
      if (p.nav) {
        await expect(active).toHaveCount(1);
        await expect(active).toHaveAttribute("href", p.nav);
        await expect(active).toHaveAttribute("aria-current", "page");
      } else {
        await expect(active).toHaveCount(0);
      }

      expect(problems).toEqual([]);
    });

    test("internal links resolve", async ({ page, request }) => {
      await page.goto(p.path);
      const hrefs = await page
        .locator("a[href]")
        .evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
      const internal = [
        ...new Set(hrefs.filter((h) => !/^(https?:|mailto:|tel:|#)/.test(h))),
      ];
      for (const href of internal) {
        const res = await request.get(new URL(href, page.url()).href);
        expect(res.status(), `${href} on ${p.path}`).toBe(200);
      }
    });
  });
}

// Photos go through the {% photo %} pipeline, never CSS. The only url() the
// stylesheet may hold is a self-hosted font file.
test("stylesheet references no photos, only its own fonts", async ({
  request,
}) => {
  const css = await (await request.get("/style.css")).text();
  const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)/g)].map((m) => m[1]);
  for (const url of urls) expect(url).toMatch(/^fonts\/[\w-]+\.woff2$/);
  for (const url of urls) {
    expect((await request.get(`/${url}`)).status(), url).toBe(200);
  }
});

for (const p of pages) {
  test(`${p.path}: every <img> has alt, dimensions and loads`, async ({
    page,
    request,
  }) => {
    await page.goto(p.path);
    const imgs = await page.locator("img").evaluateAll((els) =>
      els.map((el) => ({
        alt: el.getAttribute("alt"),
        width: el.getAttribute("width"),
        height: el.getAttribute("height"),
        src: el.getAttribute("src"),
        srcset: el.getAttribute("srcset"),
        loading: el.getAttribute("loading"),
      })),
    );
    for (const img of imgs) {
      expect(img.alt, `alt on ${img.src}`).not.toBeNull();
      expect(Number(img.width), `width on ${img.src}`).toBeGreaterThan(0);
      expect(Number(img.height), `height on ${img.src}`).toBeGreaterThan(0);
      expect(["lazy", "eager"]).toContain(img.loading);
      const res = await request.get(img.src ?? "");
      expect(res.status(), img.src ?? "").toBe(200);
      expect((await res.body()).length, img.src ?? "").toBeGreaterThan(0);
    }
  });
}

test("home hero image is prioritised and below-the-fold images are lazy", async ({
  page,
}) => {
  await page.goto("/");
  const hero = page.locator("header.hero img.photo");
  await expect(hero).toHaveAttribute("fetchpriority", "high");
  await expect(hero).toHaveAttribute("loading", "eager");
  const lazy = page.locator("main img.photo");
  expect(await lazy.count()).toBeGreaterThan(0);
  for (const img of await lazy.all()) {
    await expect(img).toHaveAttribute("loading", "lazy");
  }
});

test("photo masters are not published", async ({ request }) => {
  for (const p of ["/images/hero.jpg", "/images/about/miranda.jpg"]) {
    expect((await request.get(p)).status(), p).toBe(404);
  }
});

const METADATA_MARKERS = [
  "Exif",
  "ns.adobe.com/xap",
  "Photoshop 3.0",
  "<x:xmpmeta",
];

test("processed images carry no EXIF/XMP/IPTC metadata", () => {
  const dir = path.resolve(SITE, "img");
  const files = fs.readdirSync(dir);
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f));
    const head = buf.toString("latin1", 0, Math.min(buf.length, 65536));
    for (const marker of METADATA_MARKERS) {
      expect(head, `${f} contains ${marker}`).not.toContain(marker);
    }
  }
});

// The deploy pipeline sets SITE_ENV=production once the site is built from
// WordPress (docs/publishing.md). Until then, and locally, builds show labelled
// placeholders on purpose.
test("a production site shows real photos, not placeholders", () => {
  test.skip(
    process.env.SITE_ENV !== "production",
    "placeholders are expected without a production WordPress",
  );
  for (const f of fs.readdirSync(SITE).filter((n) => n.endsWith(".html"))) {
    const html = fs.readFileSync(path.join(SITE, f), "utf8");
    expect(html, f).not.toContain('alt="Placeholder');
  }
});

// Only Eleventy output ships: repo files must never be reachable on the site.
for (const path of [
  "/package.json",
  "/CLAUDE.md",
  "/README.md",
  "/eleventy.config.js",
  "/src/index.njk",
]) {
  test(`repo file ${path} is not published`, async ({ request }) => {
    expect((await request.get(path)).status()).toBe(404);
  });
}
