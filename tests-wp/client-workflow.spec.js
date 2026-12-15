// @ts-check
// End-to-end, on the REAL WordPress in Docker: the photographer's workflow in
// the dashboard UI (as the restricted Photo Manager), then a real Eleventy
// build against that WordPress, checked after every change.
// Only the four page photos are prepared through the API (background setup).
import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { makeImage } from "../tests/fixtures/images.js";
import { ADMIN, CLIENT, WP, env, postId, rest, upload } from "./helpers.js";

test.describe.configure({ mode: "serial", timeout: 240_000 });

const run = promisify(execFile);
const cache = mkdtempSync(join(tmpdir(), "wf-cache-"));
const out = mkdtempSync(join(tmpdir(), "wf-site-"));

/** Builds the real site from this WordPress; returns the gallery's alt texts in order. */
async function buildAndReadGallery(key) {
  try {
    await run(
      process.execPath,
      ["node_modules/@11ty/eleventy/cmd.cjs", `--output=${out}`, "--quiet"],
      {
        env: {
          ...process.env,
          WORDPRESS_URL: WP,
          IMAGE_CACHE_DIR: cache,
          BOOKING_URL: "",
          SITE_ENV: "",
        },
      },
    );
  } catch (err) {
    throw new Error(`build failed:\n${err.stderr || err.message}`, {
      cause: err,
    });
  }
  let html;
  try {
    html = readFileSync(join(out, `portfolio-${key}.html`), "utf8");
  } catch {
    return null; // page not built (empty gallery)
  }
  const main = html.slice(html.indexOf("<main"));
  return [...main.matchAll(/<img\b[^>]*?alt="([^"]*)"/g)].map((m) => m[1]);
}

/** @param {import("@playwright/test").Page} page */
async function login(page) {
  await page.goto(`${WP}/wp-login.php`);
  await page.getByLabel("Username or Email Address").fill(CLIENT);
  await page
    .getByLabel("Password", { exact: true })
    .fill(env.WP_CLIENT_PASSWORD);
  await page.getByRole("button", { name: "Log In" }).click();
  await page.waitForURL(/wp-admin/);
}

/** Opens a gallery in the block editor; returns the editor canvas. */
async function openGallery(page, key) {
  await page.goto(
    `${WP}/wp-admin/post.php?post=${postId("bog_gallery", key)}&action=edit`,
  );
  const guide = page.getByRole("dialog", { name: "Welcome to the editor" });
  await guide
    .getByRole("button", { name: "Close" })
    .click({ timeout: 15_000 })
    .catch(() => {});
  return page.frameLocator('iframe[name="editor-canvas"]');
}

const canvasImages = (canvas) =>
  canvas.locator(".wp-block-gallery figure.wp-block-image img");

async function waitForUploads(canvas, count) {
  await expect(canvasImages(canvas)).toHaveCount(count, { timeout: 60_000 });
  await expect
    .poll(
      async () =>
        (
          await canvasImages(canvas).evaluateAll((els) =>
            els.map((e) => e.getAttribute("src") ?? ""),
          )
        ).every((s) => s.startsWith("http")),
      { timeout: 60_000 },
    )
    .toBe(true);
}

async function setAlt(page, canvas, index, alt) {
  await canvasImages(canvas).nth(index).click();
  const field = page.getByLabel("Alternative text");
  await field.fill(alt);
}

async function save(page) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText(/Portfolio gallery updated|updated\./).first(),
  ).toBeVisible({ timeout: 30_000 });
}

async function fixture(testInfo, name, opts) {
  const file = testInfo.outputPath(name);
  writeFileSync(file, await makeImage(opts));
  return file;
}

test.beforeAll(async () => {
  // Background: every page photo set (the build requires them) and the
  // Couples gallery empty, so the workflow below starts from a known state.
  for (const [i, slug] of [
    "hero",
    "about",
    "portrait-service",
    "commercial-service",
  ].entries()) {
    const up = await upload(
      ADMIN,
      `slot-${slug}.jpg`,
      await makeImage({ label: slug, width: 400, height: 500 }),
    );
    await rest(`/wp/v2/media/${up.json.id}`, {
      user: ADMIN,
      method: "POST",
      body: { alt_text: `Slot ${i}` },
    });
    const res = await rest(`/wp/v2/bog-slots/${postId("bog_slot", slug)}`, {
      user: ADMIN,
      method: "POST",
      body: { featured_media: up.json.id },
    });
    expect(res.status, res.text).toBe(200);
  }
  await rest(`/wp/v2/bog-galleries/${postId("bog_gallery", "couples")}`, {
    user: ADMIN,
    method: "POST",
    body: { content: "", featured_media: 0, status: "publish" },
  });
});

test("1. upload two photos into a gallery, add alt text, save, build", async ({
  page,
}, testInfo) => {
  // No gallery has photos yet: the build refuses to publish an empty portfolio.
  await expect(buildAndReadGallery("couples")).rejects.toThrow(
    /No published gallery has photos/,
  );

  await login(page);
  const canvas = await openGallery(page, "couples");
  const chooser = page.waitForEvent("filechooser");
  await canvas.getByRole("button", { name: "Upload" }).first().click();
  await (
    await chooser
  ).setFiles([
    await fixture(testInfo, "first.jpg", {
      label: "FIRST",
      width: 900,
      height: 600,
    }),
    await fixture(testInfo, "second.jpg", {
      label: "SECOND",
      width: 600,
      height: 900,
    }),
  ]);
  await waitForUploads(canvas, 2);
  await setAlt(page, canvas, 0, "First test photo");
  await setAlt(page, canvas, 1, "Second test photo");
  await save(page);

  expect(await buildAndReadGallery("couples")).toEqual([
    "First test photo",
    "Second test photo",
  ]);
  const portfolio = readFileSync(join(out, "portfolio.html"), "utf8");
  expect(portfolio).toContain('href="portfolio-couples.html"');
});

test("2. saving a photo without alt text is blocked with a clear message", async ({
  page,
}, testInfo) => {
  await login(page);
  const canvas = await openGallery(page, "couples");
  await canvasImages(canvas).first().click();
  // Add a third photo via the gallery's own toolbar, leave its alt empty.
  const chooser = page.waitForEvent("filechooser");
  const tools = page.getByRole("toolbar", { name: "Block tools" });
  await tools.getByRole("button", { name: /Select parent block/ }).click();
  await tools.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: /Upload/ }).click();
  await (
    await chooser
  ).setFiles([await fixture(testInfo, "noalt.jpg", { label: "NO ALT" })]);
  await waitForUploads(canvas, 3);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText(/needs alt text|Every photo needs alt text/).first(),
  ).toBeVisible({ timeout: 30_000 });
  // Nothing changed on the website.
  expect(await buildAndReadGallery("couples")).toEqual([
    "First test photo",
    "Second test photo",
  ]);
});

test("3. reorder, replace and remove photos; each change reaches the website", async ({
  page,
}, testInfo) => {
  await login(page);
  const canvas = await openGallery(page, "couples");
  const tools = page.getByRole("toolbar", { name: "Block tools" });

  // Reorder: move the second photo before the first.
  await canvasImages(canvas).nth(1).click();
  await tools
    .getByRole("button", { name: /Move left|Move up|Move backward/ })
    .click();
  await save(page);
  expect(await buildAndReadGallery("couples")).toEqual([
    "Second test photo",
    "First test photo",
  ]);

  // Replace: swap the first photo's file for a new upload, keep its place.
  await canvasImages(canvas).nth(0).click();
  const chooser = page.waitForEvent("filechooser");
  await tools.getByRole("button", { name: "Replace" }).click();
  await page.getByRole("menuitem", { name: /Upload/ }).click();
  await (
    await chooser
  ).setFiles([
    await fixture(testInfo, "replacement.jpg", {
      label: "REPLACEMENT",
      width: 800,
      height: 800,
    }),
  ]);
  await waitForUploads(canvas, 2);
  await setAlt(page, canvas, 0, "Replacement test photo");
  await save(page);
  expect(await buildAndReadGallery("couples")).toEqual([
    "Replacement test photo",
    "First test photo",
  ]);

  // Remove from the gallery (the photo stays in the Media Library).
  await canvasImages(canvas).nth(1).click();
  await tools.getByRole("button", { name: "Options" }).click();
  await page.getByRole("menuitem", { name: /^Delete/ }).click();
  await expect(canvasImages(canvas)).toHaveCount(1);
  await save(page);
  expect(await buildAndReadGallery("couples")).toEqual([
    "Replacement test photo",
  ]);
});

test("4. a photo removed from every gallery can then be deleted from the Media Library", async ({
  page,
}) => {
  await login(page);
  await page.goto(`${WP}/wp-admin/upload.php?mode=list&s=first`);
  const row = page.locator("#the-list tr").filter({ hasText: "first" }).first();
  await expect(row).toContainText("Not used");
  const rowId = await row.getAttribute("id");
  await row.hover();
  page.once("dialog", (d) => d.accept());
  await row.locator(".row-actions .delete a").click();
  await expect(page.locator(`#${rowId}`)).toHaveCount(0, { timeout: 15_000 });

  // A photo still in use offers no delete link.
  await page.goto(`${WP}/wp-admin/upload.php?mode=list&s=replacement`);
  const used = page
    .locator("#the-list tr")
    .filter({ hasText: "replacement" })
    .first();
  await expect(used).toContainText("Couples");
  await expect(used.locator(".row-actions .delete a")).toHaveCount(0);

  // And the site still builds with the remaining photo.
  expect(await buildAndReadGallery("couples")).toEqual([
    "Replacement test photo",
  ]);
});
