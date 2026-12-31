// @ts-check
// Layout across the widths the design is reviewed at (390 to 2560px): no
// sideways scrolling, photos at their own shape where they promise it, gallery
// pairs, the hero kept inside the margins, and `sizes` attributes that match what is
// actually rendered (so browsers download the right file, not a guess).
import { test, expect } from "@playwright/test";
import { realContent } from "./helpers/artifact.js";
import { galleryPath, pages } from "./pages.js";

test.skip(({ isMobile }) => isMobile, "widths are set explicitly here");

const WIDTHS = [390, 768, 1024, 1440, 1920, 2560];
const height = (w) =>
  w <= 390 ? 844 : w <= 1024 ? 1024 : w >= 2560 ? 1440 : 900;

for (const { path } of pages) {
  test(`${path}: no horizontal overflow and photos sized as declared`, async ({
    page,
  }) => {
    await page.goto(path);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: height(width) });
      const result = await page.locator("html").evaluate(measure);
      expect(result.overflow, `${width}px: horizontal overflow`).toBe(0);
      for (const img of result.images) {
        const where = `${width}px ${img.alt || img.src}`;
        // Space is reserved before the photo loads (lazy ones included).
        expect(img.width, `${where}: no reserved size`).toBeGreaterThan(0);
        if (img.natural) {
          // Natural photos keep their own shape: never cropped or stretched.
          // Either the box has the photo's ratio, or the box is height-capped
          // and `contain` shows the whole photo inside it.
          const exact = Math.abs(img.boxRatio - img.ratio) / img.ratio < 0.02;
          expect(
            exact || img.objectFit === "contain",
            `${where}: cropped or distorted (${img.objectFit})`,
          ).toBe(true);
        }
        // `sizes` may round up (one breakpoint of slack), never under-ask.
        expect(img.sizesPx, `${where}: sizes too small`).toBeGreaterThanOrEqual(
          img.width * 0.94,
        );
        expect(img.sizesPx, `${where}: sizes too large`).toBeLessThanOrEqual(
          img.width * 1.3 + 40,
        );
      }
    }
  });
}

test("gallery pairs sit side by side on wide screens and stack on phones", async ({
  page,
}) => {
  test.skip(realContent, "needs a gallery known to hold a pair");
  await page.goto(galleryPath);
  const pairs = page.locator(".gallery-row.is-pair");
  expect(await pairs.count()).toBeGreaterThan(0);
  for (const [width, sideBySide] of [
    [1440, true],
    [1024, true],
    [390, false],
  ]) {
    await page.setViewportSize({ width: Number(width), height: 900 });
    const boxes = await pairs
      .first()
      .locator("img")
      .evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, right: r.right, bottom: r.bottom, top: r.top };
        }),
      );
    expect(boxes).toHaveLength(2);
    if (sideBySide) {
      expect(boxes[1].left, `${width}px`).toBeGreaterThan(boxes[0].right);
    } else {
      expect(boxes[1].top, `${width}px`).toBeGreaterThan(boxes[0].bottom);
    }
  }
});

test("a panorama and a long caption never distort or widen a phone page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/img/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="800"/>',
    }),
  );
  await page.goto("/portfolio.html");
  const frame = page.locator(".index-strip img").first();
  await frame.scrollIntoViewIfNeeded();
  await expect
    .poll(async () => {
      const box = await frame.boundingBox();
      return box ? Math.round((box.width / box.height) * 10) / 10 : 0;
    })
    .toBe(5);

  await page.goto(galleryPath);
  const overflow = await page
    .locator(".gallery-photo")
    .first()
    .evaluate((el) => {
      const doc = el.ownerDocument;
      const caption = doc.createElement("figcaption");
      caption.textContent = "sunrise".repeat(20);
      el.append(caption);
      const root = doc.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
  expect(overflow).toBe(0);
});

test("gallery photos fit within one screen's height on desktop", async ({
  page,
}) => {
  for (const [width, h] of [
    [1440, 900],
    [2560, 1440],
  ]) {
    await page.setViewportSize({ width, height: h });
    await page.goto(galleryPath);
    const heights = await page
      .locator(".gallery-row img")
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const ht of heights) expect(ht, `${width}px`).toBeLessThanOrEqual(h);
  }
});

test("the home hero photo keeps the page margins", async ({ page }) => {
  for (const width of [1024, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: height(width) });
    await page.goto("/index.html");
    const { right, left, viewport } = await page
      .locator(".hero-photo")
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {
          right: r.right,
          left: r.left,
          viewport: el.ownerDocument.documentElement.clientWidth,
        };
      });
    const margin = Math.min(112, Math.max(24, viewport * 0.06));
    expect(viewport - right, `${width}px margin`).toBeGreaterThanOrEqual(
      margin - 1,
    );
    expect(left, `${width}px photo clear of the left margin`).toBeGreaterThan(
      margin,
    );
  }
});

test("wide screens use their width: content spans most of a 1920px screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  for (const path of ["/index.html", "/portfolio.html", "/pricing.html"]) {
    await page.goto(path);
    const span = await page.locator("html").evaluate((root) => {
      const doc = root.ownerDocument;
      const vw = doc.documentElement.clientWidth;
      const nav = doc.querySelector(".navbar").getBoundingClientRect();
      return (nav.right - nav.left) / vw;
    });
    expect(span, path).toBeGreaterThan(0.85);
  }
});

/** Runs in the page: overflow plus every content image's geometry. */
/** @param {Element} root */
function measure(root) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const probe = doc.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:0;";
  doc.body.append(probe);
  /** The length a `sizes` attribute resolves to at the current viewport. */
  const resolveSizes = (sizes) => {
    const parts = [];
    let depth = 0;
    let cur = "";
    for (const ch of sizes) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    parts.push(cur.trim());
    for (const part of parts) {
      let length = part;
      if (part.startsWith("(")) {
        let d = 0;
        let end = 0;
        for (let i = 0; i < part.length; i++) {
          if (part[i] === "(") d++;
          if (part[i] === ")" && --d === 0) {
            end = i;
            break;
          }
        }
        if (!win.matchMedia(part.slice(0, end + 1)).matches) continue;
        length = part.slice(end + 1).trim();
      }
      probe.style.width = length;
      return probe.getBoundingClientRect().width;
    }
    return NaN;
  };
  const images = [...doc.querySelectorAll("main img, header img")]
    .filter((img) => img.getAttribute("sizes"))
    .map((img) => {
      const r = img.getBoundingClientRect();
      const ratio =
        Number(img.getAttribute("width")) / Number(img.getAttribute("height"));
      const objectFit = win.getComputedStyle(img).objectFit;
      // What the visitor sees: inside a `contain` box the picture is the
      // largest copy of the photo that fits; otherwise it fills the box.
      const shown =
        objectFit === "contain" ? Math.min(r.width, r.height * ratio) : r.width;
      return {
        alt: img.alt,
        src: img.getAttribute("src"),
        natural: img.classList.contains("photo-natural"),
        width: shown,
        ratio,
        boxRatio: r.width / r.height,
        objectFit,
        sizesPx: resolveSizes(img.getAttribute("sizes")),
      };
    });
  probe.remove();
  return {
    overflow: doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
    images,
  };
}
