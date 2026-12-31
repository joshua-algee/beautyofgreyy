// @ts-check
import { test, expect } from "@playwright/test";
import { pages } from "./pages.js";

test.describe("mobile navigation", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("toggle opens and closes the menu with correct ARIA state", async ({
    page,
  }) => {
    await page.goto("/index.html");
    const toggle = page.locator(".nav-toggle");
    const links = page.locator(".nav-links");

    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(links).toBeHidden();

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    // Visible text matches the accessible name in both states (WCAG 2.5.3).
    await expect(toggle).toHaveText("Menu");
    await expect(links).toBeVisible();

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveText("Menu");
    await expect(links).toBeHidden();
  });

  for (const { path } of pages) {
    test(`${path}: toggle keeps one accessible name and controls the links`, async ({
      page,
    }) => {
      await page.goto(path);
      // The state is carried by aria-expanded; a label that also flips to
      // "Close" would be announced twice ("Close navigation, expanded").
      const toggle = page.getByRole("button", { name: "Menu" });
      await expect(toggle).toHaveAttribute("aria-expanded", "false");

      const controlled = await toggle.getAttribute("aria-controls");
      expect(controlled).toBeTruthy();
      await expect(page.locator(`#${controlled}`)).toHaveClass(/nav-links/);

      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
    });
  }

  test("Home is the first link, the current page is marked, and the menu only fades", async ({
    page,
  }) => {
    await page.goto("/index.html");
    await page.locator(".nav-toggle").click();
    const links = page.locator(".nav-links a");
    await expect(links.first()).toHaveText("Home");
    await expect(links.first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".nav-links [aria-current]")).toHaveCount(1);
    // Links never slide in: no transform is transitioned.
    const props = await links
      .first()
      .evaluate(
        (el) =>
          el.ownerDocument.defaultView.getComputedStyle(el).transitionProperty,
      );
    expect(props).not.toMatch(/transform|all/);
  });

  test("clicking a link navigates and the menu starts closed", async ({
    page,
  }) => {
    await page.goto("/index.html");
    await page.locator(".nav-toggle").click();
    await page
      .locator(".nav-links")
      .getByRole("link", { name: "About" })
      .click();
    await expect(page).toHaveURL(/about\.html$/);
    await expect(page.locator(".nav-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(page.locator(".nav-links")).toBeHidden();
  });
});

// Widths around the point where the inline links stop fitting. Whichever
// layout is showing must not wrap the logo or the Book Now button.
const WIDTHS = [768, 800, 801, 820, 875, 950, 951, 1024];

for (const { path } of pages) {
  test(`${path}: navigation is usable and nothing wraps from 768 to 1024px`, async ({
    page,
  }) => {
    await page.goto(path);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expectNavFits(page, `${width}px`);
    }
  });
}

/**
 * Whichever nav layout shows must be usable and must not wrap.
 * @param {import("@playwright/test").Page} page
 * @param {string} label shown in failure messages
 */
async function expectNavFits(page, label) {
  const state = await page.locator("html").evaluate((root) => {
    const doc = root.ownerDocument;
    /**
     * Text lines inside an element. A new line starts only below the
     * previous one's bottom, so words of different sizes sharing a baseline
     * (the wordmark's name and "Photography") count as one line.
     */
    const lines = (el) => {
      const range = doc.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()]
        .filter((r) => r.width > 0)
        .sort((a, b) => a.top - b.top);
      let count = 0;
      let bottom = -Infinity;
      for (const r of rects) {
        if (r.top >= bottom - 1) count++;
        bottom = Math.max(r.top >= bottom - 1 ? r.bottom : bottom, r.bottom);
      }
      return count;
    };
    const shown = (el) => el.getClientRects().length > 0;
    const links = doc.querySelector(".nav-links");
    const book = doc.querySelector(".nav-links .nav-book");
    return {
      toggle: shown(doc.querySelector(".nav-toggle")),
      links: shown(links),
      logoLines: lines(doc.querySelector(".navbar .logo")),
      bookLines: shown(book) ? lines(book) : 1,
      overflow:
        doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
    };
  });

  // Either the toggle or the inline links, never both or neither.
  expect(state.toggle, `${label}: toggle xor links`).not.toBe(state.links);
  expect(state.logoLines, `${label}: logo lines`).toBe(1);
  expect(state.bookLines, `${label}: Book Now lines`).toBe(1);
  expect(state.overflow, `${label}: horizontal overflow`).toBe(0);
}

test.describe("desktop navigation", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("links are visible and the toggle is hidden", async ({ page }) => {
    await page.goto("/index.html");
    await expect(page.locator(".nav-toggle")).toBeHidden();
    await expect(page.locator(".nav-links")).toBeVisible();
    // Home sits just left of Portfolio; the wordmark leads home too.
    await expect(page.locator(".nav-links a")).toHaveText([
      "Home",
      "Portfolio",
      "Pricing",
      "About",
      "Book Now",
    ]);
  });

  test("the wordmark links home on every page", async ({ page }) => {
    for (const { path } of pages) {
      await page.goto(path);
      await expect(
        page.getByRole("navigation", { name: "Main" }).getByRole("link", {
          name: /^Beautyofgreyy/,
        }),
        path,
      ).toHaveAttribute("href", "index.html");
    }
  });
});
