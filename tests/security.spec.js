// @ts-check
/* global window, document, Image -- used inside page.evaluate callbacks */
// Security meta (roadmap T26): every page carries a strict Content Security
// Policy and a referrer policy, the policy is really enforced by the browser,
// and nothing the site legitimately loads or does is blocked by it.
// GitHub Pages cannot send response headers, so these are <meta> tags; see
// docs/security.md for what that cannot cover.
import { test, expect } from "@playwright/test";
import { pages, FORMSPREE } from "./pages.js";

const ALL = [...pages.map((p) => p.path), "/404.html"];
const FORMSPREE_ORIGIN = "https://formspree.io";
const OTHER = "https://example.com";

/** The tags of `html` that precede `</head>`, as strings. */
const head = (/** @type {string} */ html) => html.split("</head>")[0];
const cspTags = (/** @type {string} */ html) =>
  html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/gi) ?? [];
/** @returns {Record<string, string[]>} directive name -> sources */
function parse(/** @type {string} */ policy) {
  return Object.fromEntries(
    policy
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...sources]) => [name, sources]),
  );
}
const policyOf = (/** @type {string} */ html) =>
  cspTags(html)[0]?.match(/content="([^"]*)"/)?.[1] ?? "";

test.describe("policy in the page source", () => {
  test.skip(({ isMobile }) => isMobile, "source checks run once");

  for (const path of ALL) {
    test(`${path} has one CSP and a referrer policy, before anything loads`, async ({
      request,
    }) => {
      const html = await (await request.get(path)).text();
      expect(cspTags(html)).toHaveLength(1);
      expect(html).toContain(
        '<meta name="referrer" content="strict-origin-when-cross-origin" />',
      );
      // A meta CSP only governs what comes after it (including <base>).
      const h = head(html);
      const csp = h.indexOf("Content-Security-Policy");
      for (const later of ["<base", "<link", "<script", "<title"])
        if (h.includes(later))
          expect(csp, later).toBeLessThan(h.indexOf(later));
    });
  }

  test("the policy is strict and names only Formspree", async ({ request }) => {
    const policy = policyOf(await (await request.get("/booking.html")).text());
    const d = parse(policy);
    expect(d["default-src"]).toEqual(["'none'"]);
    expect(d["script-src"]).toEqual(["'self'"]);
    expect(d["style-src"]).toEqual(["'self'"]);
    expect(d["img-src"]).toEqual(["'self'"]);
    expect(d["font-src"]).toEqual(["'self'"]);
    expect(d["connect-src"]).toEqual([FORMSPREE_ORIGIN]);
    expect(d["form-action"]).toEqual([FORMSPREE_ORIGIN]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(policy).not.toMatch(/unsafe-|\*|http:|data:|blob:/);
    // Meta CSP ignores these; shipping them would be dead, misleading text.
    for (const header of ["frame-ancestors", "report-uri", "sandbox"])
      expect(d[header], header).toBeUndefined();
  });

  test("every page carries the same policy", async ({ request }) => {
    const seen = new Set();
    for (const path of ALL)
      seen.add(policyOf(await (await request.get(path)).text()));
    expect([...seen]).toHaveLength(1);
    expect([...seen][0]).not.toBe("");
  });

  test("no page needs 'unsafe-inline': no inline scripts, styles or handlers", async ({
    request,
  }) => {
    for (const path of ALL) {
      const html = await (await request.get(path)).text();
      // JSON-LD is data, not script, so a CSP does not govern it.
      const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map(
        (m) => m[1],
      );
      for (const attrs of scripts)
        expect(
          /\bsrc="/.test(attrs) || /type="application\/ld\+json"/.test(attrs),
          `${path}: <script${attrs}>`,
        ).toBe(true);
      expect(html, path).not.toMatch(/<style\b/i);
      expect(html, path).not.toMatch(/\sstyle="/i);
      expect(html, path).not.toMatch(/\son[a-z]+="/i);
      expect(html, path).not.toMatch(/href="\s*javascript:/i);
    }
  });
});

/** Records CSP violations and console errors for the page's lifetime. */
async function watch(/** @type {import('@playwright/test').Page} */ page) {
  /** @type {string[]} */
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    /** @type {any} */ (window).__violations = [];
    document.addEventListener("securitypolicyviolation", (e) =>
      /** @type {any} */ (window).__violations.push(
        `${e.violatedDirective} ${e.blockedURI}`,
      ),
    );
  });
  return {
    errors,
    violations: () =>
      page.evaluate(() => /** @type {any} */ (window).__violations),
  };
}

test.describe("the policy lets the site work", () => {
  for (const path of ALL) {
    test(`${path} loads fully with no violation`, async ({ page }) => {
      const seen = await watch(page);
      await page.goto(path);
      // Lazy images are legitimate content too: load them all.
      await page.evaluate(async () => {
        const imgs = [...document.images];
        for (const img of imgs) img.loading = "eager";
        await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
        await document.fonts.ready;
      });
      expect(await seen.violations()).toEqual([]);
      expect(seen.errors).toEqual([]);
      const broken = await page.evaluate(() =>
        [...document.images]
          .filter((i) => !i.complete || i.naturalWidth === 0)
          .map((i) => i.currentSrc || i.src),
      );
      expect(broken).toEqual([]);
      const fonts = await page.evaluate(() =>
        [...document.fonts].map((f) => `${f.family} ${f.status}`),
      );
      expect(fonts.filter((f) => f.endsWith("error"))).toEqual([]);
    });
  }

  test("the mobile menu still works", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the menu toggle only exists on narrow screens");
    const seen = await watch(page);
    await page.goto("/index.html");
    const toggle = page.getByRole("button", { name: "Menu" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await seen.violations()).toEqual([]);
  });

  test("the booking form still posts to Formspree and redirects", async ({
    page,
  }) => {
    const seen = await watch(page);
    /** @type {import('@playwright/test').Request | undefined} */
    let sent;
    await page.route(FORMSPREE, (route) => {
      sent = route.request();
      return route.fulfill({
        status: 200,
        json: { ok: true },
        headers: { "access-control-allow-origin": "*" },
      });
    });
    await page.goto("/booking.html");
    await page.getByLabel("Full Name").fill("Test Client");
    await page.getByLabel("Phone").fill("555-555-0100");
    await page.getByLabel("Possible Booking Dates").fill("August 20");
    await page.getByRole("button", { name: "Send Booking Request" }).click();
    await expect(page).toHaveURL(/thank-you\.html$/);
    expect(sent?.method()).toBe("POST");
    expect(sent?.url()).toMatch(/^https:\/\/formspree\.io\/f\/[A-Za-z0-9]+$/);
    expect(await seen.violations()).toEqual([]);
  });
});

test.describe("the policy is enforced by the browser", () => {
  test("blocks inline script, inline styles, other origins and other form targets", async ({
    page,
  }) => {
    // (eval() can't be probed here: page.evaluate runs through CDP, which skips
    // that check. The static test asserts there is no 'unsafe-eval'.)
    // If a request ever escaped the policy it would be answered here, so a
    // missing block shows up as a failure instead of a real network call.
    await page.route(`${OTHER}/**`, (route) =>
      route.fulfill({
        status: 200,
        body: "ok",
        headers: { "access-control-allow-origin": "*" },
      }),
    );
    const seen = await watch(page);
    await page.goto("/index.html");

    const result = await page.evaluate(async (other) => {
      const w = /** @type {any} */ (window);
      const out = /** @type {Record<string, unknown>} */ ({});

      const s = document.createElement("script");
      s.textContent = "window.__inlineRan = true";
      document.head.append(s);
      out.inlineScript = Boolean(w.__inlineRan);

      const div = document.createElement("div");
      div.setAttribute("style", "color: red");
      document.body.append(div);
      out.inlineStyleAttr = div.style.color === "red";

      try {
        await fetch(`${other}/x`);
        out.fetchOther = "allowed";
      } catch {
        out.fetchOther = "blocked";
      }

      const img = new Image();
      img.src = `${other}/x.png`;
      out.imgOther = await new Promise((r) => {
        img.onload = () => r("allowed");
        img.onerror = () => r("blocked");
      });

      const form = document.createElement("form");
      form.action = `${other}/post`;
      form.method = "post";
      document.body.append(form);
      form.requestSubmit();
      return out;
    }, OTHER);

    expect(result).toEqual({
      inlineScript: false,
      inlineStyleAttr: false,
      fetchOther: "blocked",
      imgOther: "blocked",
    });
    // The form is blocked before it can leave the page.
    await expect
      .poll(async () => (await seen.violations()).join("|"))
      .toMatch(/form-action/);
    expect(page.url()).toContain("/index.html");
    const all = (await seen.violations()).join("|");
    for (const d of ["script-src", "style-src", "connect-src", "img-src"])
      expect(all, d).toContain(d);
  });
});
