// @ts-check
// The motion system's promises to visitors (docs/design.md, "Motion"):
// - each page's h1 fades in word by word on load, left to right, in a
//   bounded time, with opacity alone (nothing typographic moves), while
//   assistive tech hears the heading whole and every word sits where plain
//   text would put it;
// - a photograph's hover is a slow, soft zoom inside its frame, in both
//   directions, with no snapping between neighbours;
// - headings further down wait off-screen and play once, as they arrive;
// - photographs on the first screen are never held back (only a settle);
// - nothing is ever left invisible: not after a fast scroll, not when the
//   keyboard reaches a waiting section, not in print, not without script, not
//   when the script fails, and never under reduced motion.
//
// Page functions get the <html> element (`root`) and reach the document
// through it, because ESLint treats this folder as Node code.
import { test, expect } from "@playwright/test";
import { realContent } from "./helpers/artifact.js";
import { galleryPath, pages } from "./pages.js";

test.use({ reducedMotion: "no-preference" });

/** The parts of a heading while it is split (its words). */
const SPLIT = ".rv-word";

/** The fade curve: smooth start, soft, gradual finish. */
const FADE_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

/** The same curve as an engine may report it (WebKit says `ease`). */
const EASES = [FADE_EASE, "ease"];

/** Elements the motion system may hold back, and everything inside them. */
const HELD = "[data-reveal], [data-reveal] *, [data-enter], [data-enter] *";

/** @param {import("@playwright/test").Page} page */
const html = (page) => page.locator("html");

/**
 * Slows every animation on the page to a tenth (Chromium only), so the
 * mid-reveal state can be inspected without racing it.
 * @param {import("@playwright/test").Page} page
 */
async function slowMotion(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
  return cdp;
}

/** Waits until nothing on the page is animating any more. */
async function settled(page) {
  await expect
    .poll(
      () =>
        html(page).evaluate(
          (root) =>
            root.ownerDocument
              .getAnimations()
              .filter((a) => a.playState === "running").length,
        ),
      { timeout: 8000 },
    )
    .toBe(0);
}

/**
 * Held elements on screen whose effective opacity (their own times every
 * ancestor's) is below 1.
 * @param {Element} root
 * @param {string} selector
 */
function invisibleOnScreen(root, selector) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const vh = win.innerHeight;
  return [...doc.querySelectorAll(selector)]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom <= 0 || r.top >= vh) return false;
      let o = 1;
      for (let n = el; n; n = n.parentElement) {
        o *= Number(win.getComputedStyle(n).opacity);
      }
      return o < 0.99;
    })
    .map((el) => `${el.tagName}.${el.className}`);
}

/**
 * Held elements anywhere on the page with computed opacity 0.
 * @param {Element} root
 * @param {string} selector
 */
function hiddenAnywhere(root, selector) {
  const doc = root.ownerDocument;
  return [...doc.querySelectorAll(selector)]
    .filter((el) => doc.defaultView.getComputedStyle(el).opacity === "0")
    .map((el) => `${el.tagName}.${el.className}`);
}

test.describe("the heading reveal", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "inspects the mid-reveal state through Chromium's animation clock",
  );

  test("the home headline fades in word by word, left to right, and keeps its name", async ({
    page,
  }) => {
    await slowMotion(page);
    await page.goto("/index.html");
    const h1 = page.locator("h1");
    await expect(h1.locator(SPLIT).first()).toBeAttached();

    // Assistive tech hears the heading whole: same text, same name.
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Beauty in the in-between.",
        exact: true,
      }),
    ).toBeVisible();
    const parts = await h1.evaluate((el, split) => {
      const words = [...el.querySelectorAll(split)];
      return {
        text: el.textContent.replace(/\s+/g, " ").trim(),
        words: words.map((w) => w.textContent),
        starts: words.map((w) => {
          const [a] = w.getAnimations();
          return a ? Number(a.effect.getTiming().delay) : NaN;
        }),
        durations: words.map((w) => {
          const [a] = w.getAnimations();
          return a ? Number(a.effect.getTiming().duration) : NaN;
        }),
        easings: words.map(
          (w) => w.getAnimations()[0]?.effect.getTiming().easing,
        ),
      };
    }, SPLIT);
    expect(parts.text).toBe("Beauty in the in-between.");
    expect(parts.words.map((w) => w.trim())).toEqual([
      "Beauty",
      "in",
      "the",
      "in-between.",
    ]);

    // Each word starts no earlier than the one before it, and they overlap:
    // the next begins long before the last has finished.
    expect(parts.starts.every((d) => Number.isFinite(d))).toBe(true);
    for (let i = 1; i < parts.starts.length; i++) {
      expect(parts.starts[i]).toBeGreaterThan(parts.starts[i - 1]);
      expect(parts.starts[i] - parts.starts[i - 1]).toBeGreaterThanOrEqual(70);
      expect(parts.starts[i] - parts.starts[i - 1]).toBeLessThanOrEqual(110);
      expect(parts.starts[i]).toBeLessThan(
        parts.starts[i - 1] + parts.durations[i - 1],
      );
    }
    // A soft, unhurried fade that starts at once and eases out gently.
    expect(parts.starts[0]).toBe(0);
    parts.durations.forEach((d) => {
      expect(d).toBeGreaterThanOrEqual(1000);
      expect(d).toBeLessThanOrEqual(1300);
    });
    parts.easings.forEach((e) => expect(e).toBe(FADE_EASE));
  });

  test("the first screen is whole within two seconds", async ({ page }) => {
    await slowMotion(page);
    await page.goto("/index.html");
    await expect(page.locator("h1 .rv-word").first()).toBeAttached();
    const end = await page.locator("[data-enter]").evaluate((el) =>
      Math.max(
        ...el.getAnimations({ subtree: true }).map((a) => {
          const t = a.effect.getComputedTiming();
          return Number(t.endTime);
        }),
      ),
    );
    expect(end).toBeLessThanOrEqual(2000);
  });

  test("the greeting fades in word by word", async ({ page }) => {
    await slowMotion(page);
    await page.goto("/index.html");
    const greeting = page.getByRole("heading", {
      name: "Hi, I'm Miranda Grey Yax.",
    });
    await greeting.scrollIntoViewIfNeeded();
    await expect(greeting.locator(SPLIT).first()).toBeAttached();
    await expect(greeting.locator(SPLIT)).toHaveCount(5);
  });

  test("nothing typographic moves: every reveal animates opacity alone", async ({
    page,
  }) => {
    await slowMotion(page);
    await page.goto("/index.html");
    await expect(page.locator("h1 .rv-word").first()).toBeAttached();
    // Walk the page so every reveal has started.
    await html(page).evaluate(async (root) => {
      const win = root.ownerDocument.defaultView;
      for (let y = 0; y < root.scrollHeight; y += 400) {
        win.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
    });
    const moved = await html(page).evaluate((root) =>
      root.ownerDocument
        .getAnimations()
        .filter((a) => a.effect?.target)
        .filter((a) => {
          const target = a.effect.target;
          // Photographs may settle or be unveiled; type may only fade.
          if (target.tagName === "IMG" || target.querySelector("img")) {
            return false;
          }
          return a.effect
            .getKeyframes()
            .some((k) => "transform" in k || "translate" in k);
        })
        .map((a) => a.effect.target.tagName + "." + a.effect.target.className),
    );
    expect(moved).toEqual([]);
  });

  test("the split heading passes axe while it fades", async ({ page }) => {
    const { default: AxeBuilder } = await import("@axe-core/playwright");
    await slowMotion(page);
    await page.goto("/index.html");
    await expect(page.locator("h1 .rv-word").first()).toBeAttached();
    const results = await new AxeBuilder({ page })
      .include("h1")
      .disableRules(["color-contrast"]) // mid-fade colours are transient
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

for (const path of ["/index.html", "/about.html"]) {
  test(`${path}: the words sit where the typeset heading puts them, and the text is unchanged`, async ({
    page,
  }) => {
    await page.goto(path);
    const h1 = page.locator("h1");
    await expect(h1.locator(SPLIT).first()).toBeAttached();
    await settled(page);

    // Lay an unsplit copy of the heading over the real one and compare.
    const result = await h1.evaluate((el, split) => {
      const doc = el.ownerDocument;
      const copy = el.cloneNode(true);
      copy
        .querySelectorAll(split)
        .forEach((w) => w.replaceWith(...w.childNodes));
      copy.normalize();
      // Beside the real heading, so the same style rules apply to it.
      copy.style.visibility = "hidden";
      el.after(copy);
      const box = el.getBoundingClientRect();
      const copyBox = copy.getBoundingClientRect();
      const range = doc.createRange();
      const words = [...el.querySelectorAll(split)].map((w) => {
        // The same word in the copy: walk its text nodes in order.
        return { word: w.textContent, real: w.getClientRects()[0] };
      });
      const walker = doc.createTreeWalker(
        copy,
        doc.defaultView.NodeFilter.SHOW_TEXT,
      );
      const nodes = [];
      let full = "";
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        nodes.push({ node: n, start: full.length });
        full += n.textContent;
      }
      let pos = 0;
      const out = words.map(({ word, real }) => {
        const at = full.indexOf(word, pos);
        pos = at + word.length;
        const host = nodes.findLast((n) => n.start <= at);
        range.setStart(host.node, at - host.start);
        range.setEnd(host.node, at - host.start + 1);
        const r = range.getClientRects()[0];
        return {
          word,
          dx: Math.abs(r.left - copyBox.left - (real.left - box.left)),
          dy: Math.abs(r.top - copyBox.top - (real.top - box.top)),
        };
      });
      const sameHeight = copyBox.height;
      copy.remove();
      return {
        words: out,
        height: [box.height, sameHeight],
        text: el.textContent.replace(/\s+/g, " ").trim(),
        label: el.getAttribute("aria-label"),
      };
    }, SPLIT);
    expect(result.words.length).toBeGreaterThan(2);
    // Same lines, and each word within a pixel of where plain text puts it
    // (a fraction of that is engine rounding at a span's edge).
    expect(result.height[0]).toBeCloseTo(result.height[1], 0);
    for (const { word, dx, dy } of result.words) {
      expect(dx, `"${word}" left`).toBeLessThan(1);
      expect(dy, `"${word}" top`).toBeLessThan(0.5);
    }
    expect(result.label, "no label is added").toBeNull();
    expect(result.text.length).toBeGreaterThan(5);
  });
}

test.describe("choreography and trigger", () => {
  test("the paragraph begins before the heading has finished, and the photograph joins alongside", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "reads timings through Chromium's animation clock",
    );
    await slowMotion(page);
    await page.goto("/index.html");
    await page.locator(".sessions").scrollIntoViewIfNeeded();
    await expect(
      page.locator(".sessions-text h2 .rv-word").first(),
    ).toBeAttached();
    const t = await page.locator(".sessions").evaluate((section) => {
      const timing = (el) => {
        const a = el.getAnimations()[0];
        const x = a.effect.getTiming();
        return {
          delay: Number(x.delay),
          duration: Number(x.duration),
          easing: x.easing,
        };
      };
      const words = [...section.querySelectorAll("h2 .rv-word")].map(timing);
      return {
        words,
        paragraph: timing(
          section.querySelector(".sessions-text > p:nth-of-type(2)"),
        ),
        photo: timing(section.querySelector(".sessions-photo")),
      };
    });
    const last = t.words[t.words.length - 1];
    const lastEnd = last.delay + last.duration;
    // The copy waits for the heading to be under way, but not for it to end.
    expect(t.paragraph.delay).toBeGreaterThan(t.words[0].delay);
    expect(t.paragraph.delay).toBeLessThan(lastEnd - 300);
    expect(t.paragraph.duration).toBeGreaterThanOrEqual(1000);
    expect(t.paragraph.duration).toBeLessThanOrEqual(1300);
    expect(t.paragraph.easing).toBe(FADE_EASE);
    // The photograph unveils alongside the heading, not after it.
    expect(t.photo.delay).toBeLessThan(lastEnd);
    expect(t.photo.duration).toBeGreaterThanOrEqual(1100);
    expect(t.photo.duration).toBeLessThanOrEqual(1500);
  });

  test("a soft photograph fades for 1.1 to 1.5 seconds on the gentle curve", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "reads timings through Chromium's animation clock",
    );
    await slowMotion(page);
    await page.goto("/index.html");
    await page.locator(".hello").scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        page
          .locator(".hello-photo")
          .evaluate((el) => el.getAnimations().length),
      )
      .toBeGreaterThan(0);
    const t = await page.locator(".hello-photo").evaluate((el) => {
      const x = el.getAnimations()[0].effect.getTiming();
      return {
        delay: Number(x.delay),
        duration: Number(x.duration),
        easing: x.easing,
      };
    });
    // It joins a beat after the text begins, so the two overlap but do not
    // start in step.
    expect(t.delay).toBeGreaterThan(0);
    expect(t.duration).toBeGreaterThanOrEqual(1100);
    expect(t.duration).toBeLessThanOrEqual(1500);
    expect(t.easing).toBe(FADE_EASE);
  });

  /** Scrolls so that the element's top sits `at` of the way down the screen. */
  async function scrollTopTo(page, selector, at) {
    await page.locator(selector).evaluate((el, frac) => {
      const win = el.ownerDocument.defaultView;
      win.scrollTo(
        0,
        el.getBoundingClientRect().top + win.scrollY - win.innerHeight * frac,
      );
    }, at);
  }

  test("a section starts to appear as its top edge rises from the foot of the screen", async ({
    page,
  }) => {
    await page.goto("/index.html");
    await settled(page);
    const text = page.locator(".sessions-text");
    // Just above the foot of the screen: not yet.
    await scrollTopTo(page, ".sessions-text", 0.99);
    await page.waitForTimeout(120);
    expect(await text.evaluate((el) => el.classList.contains("rv-wait"))).toBe(
      true,
    );
    // A little further and it has begun, at once (not on the end-of-page
    // timer), well before reading height.
    await scrollTopTo(page, ".sessions-text", 0.93);
    await expect
      .poll(() => text.evaluate((el) => el.classList.contains("rv-wait")), {
        timeout: 250,
      })
      .toBe(false);
  });

  test("sections a jump carried past are already whole when the visitor scrolls back", async ({
    page,
  }) => {
    await page.goto("/index.html");
    await settled(page);
    await html(page).evaluate((root) =>
      root.ownerDocument.defaultView.scrollTo(0, root.scrollHeight),
    );
    await page.waitForTimeout(250);
    const above = await html(page).evaluate((root) => {
      const win = root.ownerDocument.defaultView;
      return [...root.ownerDocument.querySelectorAll("[data-reveal]")]
        .filter((el) => el.getBoundingClientRect().bottom < 0)
        .map((el) => ({
          name: el.className,
          waiting: el.classList.contains("rv-wait"),
          opacity: win.getComputedStyle(el).opacity,
        }));
    });
    expect(above.length).toBeGreaterThan(2);
    for (const el of above) {
      expect(el.waiting, el.name).toBe(false);
      expect(el.opacity, el.name).toBe("1");
    }
  });
});

test("a heading further down waits off-screen, then plays once as it arrives", async ({
  page,
}) => {
  await page.goto("/index.html");
  const heading = page.getByRole("heading", { name: "Portrait sessions" });
  const section = page.locator(".sessions-text");
  await settled(page);
  // Off-screen it is held back and not yet split.
  await expect(section).toHaveCSS("opacity", "0");
  await expect(heading.locator(SPLIT)).toHaveCount(0);

  await heading.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      heading.evaluate((el, split) => !!el.querySelector(split), SPLIT),
    )
    .toBe(true);
  await settled(page);
  await expect(section).toHaveCSS("opacity", "1");
  await expect(heading).toHaveText("Portrait sessions");

  // Back to the top and down again: it stays put.
  await html(page).evaluate((root) =>
    root.ownerDocument.defaultView.scrollTo(0, 0),
  );
  await page.waitForTimeout(200);
  await heading.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await expect(heading.locator(SPLIT)).toHaveCount(2);
  expect(
    await section.evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

for (const path of ["/index.html", "/about.html", galleryPath]) {
  test(`${path}: a fast scroll never leaves invisible content behind`, async ({
    page,
  }) => {
    await page.goto(path);
    // Straight to the very end: whatever lands in view, even in the last
    // strip of the screen, appears.
    await html(page).evaluate((root) =>
      root.ownerDocument.defaultView.scrollTo(0, root.scrollHeight),
    );
    await page.waitForTimeout(700);
    await settled(page);
    expect(await html(page).evaluate(invisibleOnScreen, HELD)).toEqual([]);
    // And straight back up through everything that was skipped.
    await html(page).evaluate((root) =>
      root.ownerDocument.defaultView.scrollTo(0, 0),
    );
    await page.waitForTimeout(700);
    await settled(page);
    expect(await html(page).evaluate(invisibleOnScreen, HELD)).toEqual([]);
  });
}

test("keyboard focus reveals a waiting section at once", async ({ page }) => {
  await page.goto("/index.html");
  await settled(page);
  const link = page.getByRole("link", { name: "More about me" });
  await expect(page.locator(".hello-text")).toHaveCSS("opacity", "0");
  // Focus without scrolling, so only the focus itself can reveal it.
  await link.evaluate((el) => el.focus({ preventScroll: true }));
  await expect
    .poll(
      () =>
        link.evaluate((el) =>
          el.closest(".hello-text").classList.contains("rv-wait"),
        ),
      { timeout: 500 },
    )
    .toBe(false);
});

test("in print every held section is shown", async ({ page }) => {
  await page.goto("/index.html");
  await settled(page);
  expect(
    (await html(page).evaluate(hiddenAnywhere, ".rv-wait")).length,
  ).toBeGreaterThan(0);
  await page.emulateMedia({ media: "print" });
  expect(await html(page).evaluate(hiddenAnywhere, HELD)).toEqual([]);
});

test.describe("the first screen's photographs", () => {
  test("the hero photograph is there from the first frame and only settles", async ({
    page,
  }) => {
    await page.goto("/index.html", { waitUntil: "commit" });
    const img = page.locator("header.hero img.photo");
    await img.waitFor({ state: "attached" });
    const first = await img.evaluate((el) => {
      const win = el.ownerDocument.defaultView;
      let opacity = 1;
      for (let n = el; n; n = n.parentElement) {
        opacity *= Number(win.getComputedStyle(n).opacity);
      }
      const meta = ["offset", "computedOffset", "easing", "composite"];
      const props = el
        .getAnimations()
        .flatMap((a) =>
          a.effect
            .getKeyframes()
            .flatMap((k) => Object.keys(k).filter((p) => !meta.includes(p))),
        );
      return { opacity, props: [...new Set(props)] };
    });
    expect(first.opacity).toBe(1);
    expect(first.props.length, "the hero settles").toBeGreaterThan(0);
    expect(first.props).toEqual(["transform"]);
  });

  test("there is no page transition between pages", async ({ request }) => {
    const css = await (await request.get("/style.css")).text();
    expect(css).not.toMatch(/@view-transition/);
  });
});

test.describe("photograph hover", () => {
  test.skip(({ isMobile }) => isMobile, "hover is a fine-pointer interaction");

  /** The scale of the nth print's photograph right now. */
  const scaleOf = (page, n) =>
    page
      .locator(".print .photo")
      .nth(n)
      .evaluate((el) => {
        const win = el.ownerDocument.defaultView;
        return new win.DOMMatrixReadOnly(win.getComputedStyle(el).transform).a;
      });

  test("a print drifts closer inside its frame, slowly and with a soft curve", async ({
    page,
  }) => {
    await page.goto("/index.html");
    const print = page.locator(".print a").first();
    await print.scrollIntoViewIfNeeded();
    await settled(page);
    const frame = print.locator(".print-photo");
    const before = await frame.boundingBox();

    // Slow and eased, in both directions (the one rule serves entry and exit).
    const style = await print.locator("img").evaluate((el) => {
      const s = el.ownerDocument.defaultView.getComputedStyle(el);
      return {
        duration: s.transitionDuration.split(",").map(parseFloat),
        props: s.transitionProperty,
        easing: s.transitionTimingFunction,
      };
    });
    expect(style.props).toContain("transform");
    expect(Math.max(...style.duration)).toBeGreaterThanOrEqual(0.9);
    expect(Math.max(...style.duration)).toBeLessThanOrEqual(1.4);
    expect(style.easing).not.toMatch(/linear|^ease-in\b/);

    await print.hover();
    await settled(page);
    const scale = await scaleOf(page, 0);
    expect(scale).toBeGreaterThanOrEqual(1.025);
    expect(scale).toBeLessThanOrEqual(1.045);
    expect(await frame.boundingBox()).toEqual(before);
    await expect(frame).toHaveCSS("overflow", "hidden");

    // Leaving drifts back as softly, to rest.
    await page.mouse.move(2, 2);
    await settled(page);
    expect(await scaleOf(page, 0)).toBeCloseTo(1, 3);
  });

  test("moving quickly between prints never snaps or jumps", async ({
    page,
  }) => {
    await page.goto("/index.html");
    const prints = page.locator(".print a");
    test.skip(
      realContent && (await prints.count()) < 2,
      "only one gallery has photos",
    );
    await prints.first().scrollIntoViewIfNeeded();
    await settled(page);
    await prints.nth(0).hover();
    await page.waitForTimeout(450);
    const midA = await scaleOf(page, 0);
    expect(midA, "partway in").toBeGreaterThan(1);

    // Straight across to the next print: the first keeps easing out from
    // where it was (no jump back to 1, no jump on to full), the second
    // starts from rest.
    await prints.nth(1).hover();
    const afterA = await scaleOf(page, 0);
    const startB = await scaleOf(page, 1);
    expect(Math.abs(afterA - midA)).toBeLessThan(0.01);
    expect(afterA).toBeGreaterThan(1 + (midA - 1) * 0.5);
    expect(startB).toBeLessThan(1.01);

    // A burst of back-and-forth never leaves a print past its range, and
    // the scale only ever moves a little between samples.
    let last = await scaleOf(page, 0);
    for (let i = 0; i < 12; i++) {
      await prints.nth(i % 2).hover();
      await page.waitForTimeout(40);
      const now = await scaleOf(page, 0);
      expect(now).toBeGreaterThanOrEqual(1);
      expect(now).toBeLessThanOrEqual(1.045);
      expect(Math.abs(now - last)).toBeLessThan(0.01);
      last = now;
    }
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  for (const { path } of pages) {
    test(`${path}: nothing is held back, split or animated`, async ({
      page,
    }) => {
      await page.goto(path);
      expect(await html(page).evaluate(hiddenAnywhere, HELD)).toEqual([]);
      await expect(page.locator(".rv-word, .rv-wait")).toHaveCount(0);
      expect(
        await html(page).evaluate(
          (root) => root.ownerDocument.getAnimations().length,
        ),
      ).toBe(0);
    });
  }
});

test.describe("without the script", () => {
  test.describe("JavaScript disabled", () => {
    test.use({ javaScriptEnabled: false });

    for (const { path } of pages) {
      test(`${path}: every heading, line and photograph is visible`, async ({
        page,
      }) => {
        await page.goto(path);
        expect(await html(page).evaluate(hiddenAnywhere, HELD)).toEqual([]);
      });
    }
  });

  test("a script that arrives late finishes the first screen, never replays it", async ({
    page,
  }) => {
    await page.route("**/script.js", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2200));
      await route.continue();
    });
    await page.goto("/index.html", { waitUntil: "commit" });
    await expect(page.locator(".hero h1")).toHaveCSS("opacity", "1", {
      timeout: 6000,
    });
    await expect(page.locator("html")).toHaveClass(/motion-ready/, {
      timeout: 6000,
    });
    // It was already appearing, so it is never split and played again.
    await expect(page.locator(".hero h1 .rv-word")).toHaveCount(0);
    await settled(page);
    expect(
      await page
        .locator(".hero-copy > *")
        .evaluateAll((els) =>
          els.map(
            (el) => el.ownerDocument.defaultView.getComputedStyle(el).opacity,
          ),
        ),
    ).toEqual(["1", "1", "1", "1"]);
  });

  test("when script.js fails to load, the first screen still appears", async ({
    page,
  }) => {
    await page.route("**/script.js", (route) => route.abort());
    await page.goto("/index.html");
    await expect(page.locator(".hero h1")).toHaveCSS("opacity", "1", {
      timeout: 4000,
    });
    await expect(page.locator(".hero-actions")).toHaveCSS("opacity", "1");
  });
});

// Every page's title and copy arrive the same way. Portfolio and Pricing are
// the approved reference: their one-word titles fade over --dur-word on
// --ease-fade, then the line under them follows. Longer titles are the same
// reveal word by word; headings and paragraphs already on screen when a page
// opens play without a scroll.
test.describe("one reveal, on every page", () => {
  const titled = [
    "/index.html",
    "/portfolio.html",
    "/pricing.html",
    "/about.html",
    "/booking.html",
    galleryPath,
    "/thank-you.html",
  ];

  /** A motion token in milliseconds, as the script reads it. */
  const token = (page, name) =>
    html(page).evaluate((root, n) => {
      const v = root.ownerDocument.defaultView
        .getComputedStyle(root)
        .getPropertyValue(n)
        .trim();
      return parseFloat(v) * (v.endsWith("ms") ? 1 : 1000);
    }, name);

  for (const path of titled) {
    test(`${path}: the title fades on the shared timing and the copy follows it`, async ({
      page,
      browserName,
    }) => {
      // Slowed where the engine allows; elsewhere the reveal is read the
      // moment it is created, well inside its first second.
      if (browserName === "chromium") await slowMotion(page);
      await page.goto(path);
      await expect(page.locator("h1 .rv-word").first()).toBeAttached();
      const t = await page.locator("[data-enter]").evaluate((enter) => {
        const timing = (el) => {
          const a = el.getAnimations()[0];
          if (!a) return null;
          const x = a.effect.getTiming();
          return {
            delay: Number(x.delay),
            duration: Number(x.duration),
            easing: x.easing,
          };
        };
        const h1 = enter.querySelector("h1");
        const words = [...h1.querySelectorAll(".rv-word")].map(timing);
        // Everything else in the block, in reading order.
        const copy = [...enter.children]
          .filter((c) => c !== h1)
          .map((c) => ({
            name: c.className,
            link: c.matches("a"),
            ...timing(c),
          }));
        return { words, copy };
      });
      const word = await token(page, "--dur-word");
      const stagger = await token(page, "--stagger-word");
      const cap = await token(page, "--stagger-cap");
      const content = await token(page, "--dur-content");
      const n = t.words.length;
      expect(n).toBeGreaterThan(0);

      // The title: from the first frame, every word on the shared fade.
      expect(t.words[0].delay).toBe(0);
      const gap = Math.min(stagger, cap / Math.max(1, n - 1));
      t.words.forEach((w, i) => {
        expect(w.duration, `word ${i} duration`).toBe(word);
        expect(EASES, `word ${i} easing`).toContain(w.easing);
        expect(w.delay, `word ${i} start`).toBeCloseTo(i * gap, 0);
      });

      // The copy: after the title is under way, before it has finished, on
      // the shared paragraph fade, in reading order.
      const follow = (n - 1) * gap * 0.5 + word * 0.35;
      const last = t.words[n - 1];
      let previous = -1;
      for (const c of t.copy) {
        if (c.link) {
          // Wayfinding above the title is there with it.
          expect(c.delay, `${c.name} start`).toBe(0);
          continue;
        }
        expect(c.delay, `${c.name} start`).toBeGreaterThanOrEqual(follow - 1);
        expect(c.delay, `${c.name} start`).toBeLessThan(
          last.delay + last.duration,
        );
        expect(c.delay, `${c.name} order`).toBeGreaterThanOrEqual(previous);
        previous = c.delay;
        expect(c.duration, `${c.name} duration`).toBe(content);
        expect(EASES, `${c.name} easing`).toContain(c.easing);
      }
    });
  }

  test("the About description fades in paragraph by paragraph, alongside the heading and photograph", async ({
    page,
    browserName,
  }) => {
    const clock =
      browserName === "chromium" ? await slowMotion(page) : undefined;
    await page.goto("/about.html");
    const text = page.locator(".intro-text");
    // On a phone the description sits below the photograph: it plays as it
    // arrives. On a desktop it is on screen already and plays without a scroll.
    if (browserName !== "chromium") await text.scrollIntoViewIfNeeded();
    await expect
      .poll(
        () =>
          text.evaluate(
            (el) =>
              el.querySelectorAll(":scope > p").length === 3 &&
              [...el.querySelectorAll(":scope > p")].every(
                (p) => p.getAnimations().length > 0,
              ),
          ),
        { intervals: [25] },
      )
      .toBe(true);
    if (browserName === "chromium") {
      const t = await text.evaluate((el) =>
        [...el.querySelectorAll(":scope > p")].map((p) => {
          const x = p.getAnimations()[0].effect.getTiming();
          return {
            delay: Number(x.delay),
            duration: Number(x.duration),
            easing: x.easing,
          };
        }),
      );
      const h1Words = await page.locator("h1 .rv-word").count();
      expect(h1Words).toBe(5);
      t.forEach((p, i) => {
        // Whole paragraphs, on the shared fade, each beginning while the one
        // before is still arriving, and none before the heading is under way.
        expect(p.duration).toBeGreaterThanOrEqual(1000);
        expect(p.duration).toBeLessThanOrEqual(1300);
        expect(EASES).toContain(p.easing);
        expect(p.delay).toBeGreaterThanOrEqual(300);
        if (i > 0) {
          expect(p.delay).toBeGreaterThan(t[i - 1].delay);
          expect(p.delay).toBeLessThan(t[i - 1].delay + t[i - 1].duration);
        }
      });
      // And the photograph is there from the first frame.
      await expect(page.locator(".intro-photo img").first()).toBeVisible();
    }
    // Back to full speed, and let it finish.
    await clock?.send("Animation.setPlaybackRate", { playbackRate: 1 });
    await settled(page);
    await expect(text).toHaveCSS("opacity", "1");
    expect(await html(page).evaluate(invisibleOnScreen, HELD)).toEqual([]);
  });

  for (const [path, least] of [
    ["/index.html", 3],
    ["/about.html", 3],
    ["/booking.html", 2],
  ]) {
    test(`${path}: text already on screen when the page opens plays without a scroll`, async ({
      page,
      browserName,
    }) => {
      // A tall window, so everything is on screen at once.
      await page.setViewportSize({ width: 1440, height: 2800 });
      if (browserName === "chromium") await slowMotion(page);
      await page.goto(path);
      await expect(page.locator("h1 .rv-word").first()).toBeAttached();
      const blocks = await html(page).evaluate((root) => {
        const doc = root.ownerDocument;
        const vh = doc.defaultView.innerHeight;
        return [...doc.querySelectorAll('[data-reveal="text"]')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.height > 0 && r.top < vh && r.bottom > 0;
          })
          .map((el) => ({
            name: el.className,
            waiting: el.classList.contains("rv-wait"),
            animations: el.getAnimations({ subtree: true }).length,
          }));
      });
      expect(blocks.length).toBeGreaterThanOrEqual(least);
      for (const b of blocks) {
        expect(b.waiting, `${b.name} is not parked`).toBe(false);
        expect(b.animations, `${b.name} plays on load`).toBeGreaterThan(0);
      }
    });
  }

  test("the booking form is never held back", async ({ page }) => {
    await page.goto("/booking.html", { waitUntil: "commit" });
    const form = page.locator("#booking-form");
    await form.waitFor({ state: "attached" });
    const state = await form.evaluate((el) => {
      const win = el.ownerDocument.defaultView;
      let opacity = 1;
      for (let n = el; n; n = n.parentElement) {
        opacity *= Number(win.getComputedStyle(n).opacity);
      }
      return {
        opacity,
        animations: el.getAnimations({ subtree: true }).length,
      };
    });
    expect(state.opacity).toBe(1);
    expect(state.animations).toBe(0);
  });

  const journey = [
    ["/index.html", "about.html", 5],
    ["/about.html", "booking.html", 3],
    ["/booking.html", "portfolio.html", 1],
    ["/portfolio.html", "pricing.html", 1],
    ["/pricing.html", "index.html", 4],
  ];
  for (const [from, to, words] of journey) {
    test(`going from ${from} to ${to}, the title fades in word by word on arrival`, async ({
      page,
    }) => {
      await page.goto(from);
      await settled(page);
      await page
        .locator(`header a[href="${to}"]`)
        .first()
        .evaluate((a) => a.click());
      await page.waitForURL(`**/${to}`);
      await expect(page.locator("h1 .rv-word").first()).toBeAttached();
      await expect(page.locator("h1 .rv-word")).toHaveCount(words);
      await settled(page);
      await expect(page.locator("h1")).toHaveCSS("opacity", "1");
      expect(await html(page).evaluate(invisibleOnScreen, HELD)).toEqual([]);
    });
  }

  test("if script.js never arrives, every text block still appears", async ({
    page,
  }) => {
    await page.route("**/script.js", (route) => route.abort());
    // The failsafe waits 1s, then fades: wait for it to be fully done.
    const notWhole = (root) => {
      const win = root.ownerDocument.defaultView;
      return [
        ...root.ownerDocument.querySelectorAll(
          '[data-reveal="text"]:not([data-enter]), [data-enter] > *',
        ),
      ]
        .filter((el) => win.getComputedStyle(el).opacity !== "1")
        .map((el) => `${el.tagName}.${el.className}`);
    };
    for (const path of ["/about.html", "/index.html"]) {
      await page.goto(path);
      await expect
        .poll(() => html(page).evaluate(notWhole), { timeout: 6000 })
        .toEqual([]);
    }
  });

  test("keyboard focus on a link in text that is still waiting its turn shows it at once", async ({
    page,
  }) => {
    await page.goto("/booking.html");
    await expect(page.locator("html")).toHaveClass(/motion-ready/);
    // The aside begins a moment after the title: its link is not yet showing.
    const link = page.getByRole("link", {
      name: "Compare sessions and prices",
    });
    const effective = () =>
      link.evaluate((el) => {
        const win = el.ownerDocument.defaultView;
        let o = 1;
        for (let n = el; n; n = n.parentElement) {
          o *= Number(win.getComputedStyle(n).opacity);
        }
        return o;
      });
    expect(await effective()).toBeLessThan(0.5);
    await link.evaluate((el) => el.focus({ preventScroll: true }));
    await expect.poll(effective, { timeout: 300 }).toBeGreaterThan(0.99);
  });
});
