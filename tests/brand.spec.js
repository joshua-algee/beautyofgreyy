// @ts-check
// The logo: one homepage link with the wordmark, a quiet mark in the footer,
// and the favicon set. What a visitor, a browser tab and the CSP can observe.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { pages } from "./pages.js";

const WITH_NAV = [...pages, { path: "/404.html", title: "Page not found" }];
const LOGO = "brand/logo.svg";

test.describe("logo in the navigation", () => {
  for (const { path } of WITH_NAV) {
    test(`${path}: the mark and the wordmark are one link home`, async ({
      page,
    }) => {
      await page.goto(path);
      const home = page.locator(".navbar a.logo");
      await expect(home).toHaveCount(1);
      await expect(home).toHaveAttribute("href", "index.html");
      // The mark is decoration: the wordmark next to it names the link.
      await expect(home).toHaveAccessibleName("Beautyofgreyy Photography");
      const mark = home.locator("img");
      await expect(mark).toHaveCount(1);
      await expect(mark).toHaveAttribute("alt", "");
      await expect(mark).toHaveAttribute("src", /(^|\/)brand\/logo\.svg$/);
      // Reserved space: no layout shift while the SVG loads.
      await expect(mark).toHaveAttribute("width", /^\d+$/);
      await expect(mark).toHaveAttribute("height", /^\d+$/);
      expect(
        await mark.evaluate(
          (img) =>
            /** @type {HTMLImageElement} */ (img).complete &&
            /** @type {HTMLImageElement} */ (img).naturalWidth,
        ),
      ).toBeGreaterThan(0);
    });
  }

  test("the mark sits immediately left of the wordmark, on its centre line", async ({
    page,
  }) => {
    await page.goto("/about.html");
    const mark = await page.locator(".navbar .logo img").boundingBox();
    const name = await page.locator(".navbar .logo-name").boundingBox();
    if (!mark || !name) throw new Error("logo not rendered");
    expect(mark.x + mark.width).toBeLessThanOrEqual(name.x);
    expect(name.x - (mark.x + mark.width)).toBeLessThan(24);
    expect(Math.abs(mark.width - mark.height)).toBeLessThan(0.5);
    const markMid = mark.y + mark.height / 2;
    expect(markMid).toBeGreaterThan(name.y);
    expect(markMid).toBeLessThan(name.y + name.height);
  });

  test("the Home tab stays in the navigation", async ({ page }) => {
    await page.goto("/about.html");
    await expect(page.locator(".nav-links a[href='index.html']")).toHaveText(
      "Home",
    );
  });

  test("the mark is 36 to 42px on a wide screen and 30 to 34px on a phone", async ({
    page,
  }) => {
    const size = () =>
      page
        .locator(".navbar .logo img")
        .evaluate((img) => img.getBoundingClientRect().height);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/index.html");
    const desktop = await size();
    expect(desktop).toBeGreaterThanOrEqual(36);
    expect(desktop).toBeLessThanOrEqual(42);
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await size();
    expect(phone).toBeGreaterThanOrEqual(30);
    expect(phone).toBeLessThanOrEqual(34);
  });

  test("the mark never animates and the header does not overflow at 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/index.html");
    const state = await page.locator(".navbar .logo img").evaluate((img) => {
      const view = img.ownerDocument.defaultView;
      const style = view.getComputedStyle(img);
      return {
        animation: style.animationName,
        transform: style.transform,
        running: img.getAnimations().length,
        overflow:
          img.ownerDocument.documentElement.scrollWidth -
          img.ownerDocument.documentElement.clientWidth,
      };
    });
    expect(state.animation).toBe("none");
    expect(state.transform).toBe("none");
    expect(state.overflow).toBe(0);
  });
});

test.describe("logo in the footer", () => {
  test("a quiet, decorative mark leads the footer name; it is not a second link", async ({
    page,
  }) => {
    await page.goto("/about.html");
    const mark = page.locator(".site-footer .footer-name img");
    await expect(mark).toHaveCount(1);
    await expect(mark).toHaveAttribute("alt", "");
    await expect(mark).toHaveAttribute("src", /(^|\/)brand\/logo\.svg$/);
    await expect(page.locator(".site-footer a:has(img)")).toHaveCount(0);
    const box = await mark.boundingBox();
    if (!box) throw new Error("footer mark not rendered");
    expect(box.height).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeLessThanOrEqual(40);
  });

  test("the footer brand line does not wrap its mark off the name on a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/about.html");
    const mark = await page
      .locator(".site-footer .footer-name img")
      .boundingBox();
    const text = await page
      .locator(".site-footer .footer-name")
      .evaluate((p) => p.textContent.trim().split(/\s+/)[0]);
    expect(text).toBe("Beautyofgreyy");
    if (!mark) throw new Error("footer mark not rendered");
    expect(mark.x).toBeGreaterThanOrEqual(0);
    expect(mark.x + mark.width).toBeLessThanOrEqual(320);
  });
});

test.describe("favicon", () => {
  for (const { path } of WITH_NAV) {
    test(`${path}: declares the SVG icon with PNG, ICO and Apple fallbacks`, async ({
      page,
    }) => {
      await page.goto(path);
      const icons = await page
        .locator("head link[rel~='icon'], head link[rel='apple-touch-icon']")
        .evaluateAll((links) =>
          links.map((l) => ({
            rel: l.getAttribute("rel"),
            href: l.getAttribute("href"),
            type: l.getAttribute("type"),
            sizes: l.getAttribute("sizes"),
          })),
        );
      const byHref = (re) => icons.find((i) => re.test(i.href ?? ""));
      expect(byHref(/brand\/logo\.svg$/)?.type).toBe("image/svg+xml");
      expect(byHref(/favicon-32\.png$/)?.type).toBe("image/png");
      expect(byHref(/favicon\.ico$/)).toBeTruthy();
      expect(byHref(/apple-touch-icon\.png$/)?.rel).toBe("apple-touch-icon");
    });
  }

  test("every icon file is served with the right type", async ({
    page,
    request,
  }) => {
    await page.goto("/index.html");
    const expected = {
      "brand/logo.svg": "image/svg+xml",
      "brand/favicon-32.png": "image/png",
      "brand/apple-touch-icon.png": "image/png",
      "favicon.ico": /image\/(x-icon|vnd\.microsoft\.icon)/,
    };
    for (const [file, type] of Object.entries(expected)) {
      const res = await request.get(`/${file}`);
      expect(res.status(), file).toBe(200);
      expect(res.headers()["content-type"], file).toMatch(type);
      expect((await res.body()).length, file).toBeGreaterThan(100);
    }
  });

  test("the served SVG is the client's file, colours and proportions intact", async ({
    request,
  }) => {
    const svg = await (await request.get(`/${LOGO}`)).text();
    expect(svg).toContain('viewBox="0 0 2707 2707"');
    expect(svg).toContain("rgb(185,44,44)");
    expect(svg).toContain("rgb(235,235,235)");
    expect(svg).not.toMatch(/<script|<image|href="http/i);
  });

  test("the PNG fallbacks are square with the right sizes", async ({
    request,
  }) => {
    const size = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    const small = await (await request.get("/brand/favicon-32.png")).body();
    const apple = await (
      await request.get("/brand/apple-touch-icon.png")
    ).body();
    expect(size(small)).toEqual([32, 32]);
    expect(size(apple)).toEqual([180, 180]);
  });
});

test.describe("brand safety", () => {
  test("the logo's red stays in the logo: the stylesheet has no red of its own", () => {
    const css = readFileSync(
      new URL("../src/style.css", import.meta.url),
      "utf8",
    );
    expect(css).not.toMatch(/b92c2c|rgb\(\s*185[ ,]+44[ ,]+44/i);
  });

  test("the logo and icons load under the CSP without a console error", async ({
    page,
  }) => {
    const problems = [];
    page.on("console", (m) => {
      // `npm run serve` injects a live-reload socket the CSP refuses; that is
      // the dev server, not the page.
      if (m.text().includes("ws://")) return;
      if (m.type() === "error" || m.type() === "warning")
        problems.push(m.text());
    });
    page.on("requestfailed", (r) => problems.push(`failed: ${r.url()}`));
    await page.goto("/index.html");
    await page.locator(".navbar .logo img").evaluate((img) => img.decode());
    expect(problems).toEqual([]);
  });
});
