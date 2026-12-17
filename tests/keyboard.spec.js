// @ts-check
// Keyboard access: a skip link on every page, a visible focus indicator on
// links and form fields, and Escape closing the mobile menu.
import { test, expect } from "@playwright/test";
import { pages } from "./pages.js";

/** Visible outline (style not none, width > 0) on the focused element. */
async function focusRing(locator) {
  return locator.evaluate((el) => {
    const s = el.ownerDocument.defaultView.getComputedStyle(el);
    return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
  });
}

for (const p of pages) {
  test(`${p.path}: first Tab reaches a visible skip link to main`, async ({
    page,
    browserName,
  }) => {
    await page.goto(p.path);
    // WebKit follows Safari's default of Tab skipping links, so tab order is
    // asserted in Chromium; WebKit still checks the focused skip link appears.
    if (browserName === "webkit") {
      await page.getByRole("link", { name: "Skip to content" }).focus();
    } else {
      await page.keyboard.press("Tab");
    }
    const skip = page.locator(":focus");
    await expect(skip).toHaveText("Skip to content");
    await expect(skip).toHaveAttribute("href", "#main");
    await expect(skip).toBeInViewport();
    expect(await focusRing(skip)).toBe(true);
    await expect(page.locator("main#main")).toHaveCount(1);
  });
}

test("booking form fields show a visible focus ring", async ({ page }) => {
  await page.goto("/booking.html");
  for (const id of ["#name", "#package", "#details"]) {
    const field = page.locator(id);
    await field.focus();
    expect(await focusRing(field), id).toBe(true);
  }
});

test.describe("mobile menu", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Escape closes the menu and returns focus to the toggle", async ({
    page,
  }) => {
    await page.goto("/about.html");
    const toggle = page.locator(".nav-toggle");
    await toggle.click();
    await expect(page.locator(".nav-links")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".nav-links")).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  });
});
