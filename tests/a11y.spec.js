// @ts-check
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pages } from "./pages.js";

// Audit each page at rest: with motion, text is mid-fade on load (a
// transient colour axe would read as low contrast) and sections below the
// fold wait at opacity 0, which axe skips. At rest everything is checked.
// The moving state's accessibility is covered in motion.spec.js.
test.use({ reducedMotion: "reduce" });

for (const p of pages) {
  test(`${p.path} has no detectable WCAG 2.2 AA violations`, async ({
    page,
  }) => {
    await page.goto(p.path);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const summary = results.violations.map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
    expect(summary).toEqual([]);
  });
}
