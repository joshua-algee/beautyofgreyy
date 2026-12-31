// @ts-check
// Search and sharing basics (roadmap T21): canonical URLs, social tags,
// structured data, sitemap, robots.txt and the 404 page.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { allPages, pages } from "./pages.js";
import { realContent } from "./helpers/artifact.js";
import { localBuildEnv } from "./helpers/build-env.js";

const ORIGIN = "https://beautyofgreyy.com";
const indexable = pages.filter((p) => !p.noindex);
/** The URL a page is served at (GitHub Pages serves index.html at "/"). */
const urlOf = (/** @type {{ path: string }} */ p) =>
  ORIGIN + (p.path === "/index.html" ? "/" : p.path);

/** Content of the first matching tag attribute, or null. */
const meta = (html, attr, name) =>
  html.match(
    new RegExp(
      `<meta\\s+${attr}="${name}"\\s+content="([^"]*)"|<meta\\s+content="([^"]*)"\\s+${attr}="${name}"`,
    ),
  )?.[1] ?? null;
const locs = (xml) =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

test.describe("page metadata", () => {
  test.skip(({ isMobile }) => isMobile, "site-level checks run once");

  test("every indexable page has a unique title, a description and its own absolute canonical", async ({
    request,
  }) => {
    const titles = new Set();
    for (const p of indexable) {
      const html = await (await request.get(p.path)).text();
      const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
      expect(title, p.path).toBeTruthy();
      expect(titles.has(title), `duplicate title ${title}`).toBe(false);
      titles.add(title);
      expect(meta(html, "name", "description"), p.path).toMatch(/\S{10,}/);
      expect(
        html.match(/<link rel="canonical" href="([^"]+)"/)?.[1],
        p.path,
      ).toBe(urlOf(p));
    }
  });

  test("pages carry Open Graph and Twitter tags that match the page", async ({
    request,
  }) => {
    for (const p of indexable) {
      const html = await (await request.get(p.path)).text();
      expect(meta(html, "property", "og:url"), p.path).toBe(urlOf(p));
      expect(meta(html, "property", "og:type"), p.path).toBe("website");
      expect(meta(html, "property", "og:site_name"), p.path).toBe(
        "Beautyofgreyy Photography",
      );
      expect(meta(html, "property", "og:title"), p.path).toBe(
        html.match(/<title>([^<]+)<\/title>/)?.[1],
      );
      expect(meta(html, "property", "og:description"), p.path).toBe(
        meta(html, "name", "description"),
      );
      expect(meta(html, "name", "twitter:card"), p.path).toBeTruthy();
    }
  });

  test("the placeholder build offers no share image (it would be a fake photo)", async ({
    request,
  }) => {
    test.skip(realContent, "a site with real photos has one");
    for (const p of indexable) {
      const html = await (await request.get(p.path)).text();
      expect(html, p.path).not.toContain("og:image");
    }
  });

  test("noindex pages have no canonical and no social tags", async ({
    request,
  }) => {
    for (const p of pages.filter((p) => p.noindex)) {
      const html = await (await request.get(p.path)).text();
      expect(html, p.path).not.toContain('rel="canonical"');
      expect(html, p.path).not.toContain("og:title");
    }
  });

  test("the home page describes the business in valid JSON-LD, from facts the site states", async ({
    request,
  }) => {
    const html = await (await request.get("/index.html")).text();
    const blocks = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(blocks).toHaveLength(1);
    const data = JSON.parse(blocks[0][1]);
    expect(data["@context"]).toBe("https://schema.org");
    expect(data["@type"]).toBe("ProfessionalService");
    expect(data.name).toBe("Beautyofgreyy Photography");
    expect(data.url).toBe(`${ORIGIN}/`);
    // Nothing the site doesn't already state: no address, hours, phone, area.
    expect(Object.keys(data).sort()).toEqual(
      ["@context", "@type", "description", "name", "slogan", "url"].sort(),
    );
    for (const p of indexable.filter((p) => p.path !== "/index.html")) {
      const other = await (await request.get(p.path)).text();
      expect(other, p.path).not.toContain("application/ld+json");
    }
  });

  test("CNAME and the configured site URL agree", async () => {
    const cname = readFileSync("CNAME", "utf8").trim();
    expect(ORIGIN).toBe(`https://${cname}`);
  });
});

test.describe("sitemap.xml and robots.txt", () => {
  test.skip(({ isMobile }) => isMobile, "site-level checks run once");

  test("the sitemap lists exactly the indexable pages", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/xml/);
    expect(locs(await res.text()).sort()).toEqual(indexable.map(urlOf).sort());
  });

  test("robots.txt allows crawling and points at the sitemap", async ({
    request,
  }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toMatch(/^User-agent: \*$/m);
    expect(body).toMatch(/^Allow: \/$/m);
    expect(body).not.toMatch(/^Disallow: ?\S/m);
    expect(body).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });

  test("switching commercial on adds its page to the sitemap", async () => {
    test.setTimeout(120_000);
    const out = mkdtempSync(join(tmpdir(), "seo-site-"));
    await promisify(execFile)(
      process.execPath,
      ["node_modules/@11ty/eleventy/cmd.cjs", `--output=${out}`, "--quiet"],
      { env: localBuildEnv({ SITE_COMMERCIAL: "true" }) },
    );
    const sitemap = locs(readFileSync(join(out, "sitemap.xml"), "utf8"));
    expect(sitemap).toContain(`${ORIGIN}/commercial.html`);
    // A placeholder build of its own, so all six galleries whatever is served.
    expect(sitemap).toHaveLength(allPages.filter((p) => !p.noindex).length + 1);
  });
});

test.describe("404 page", () => {
  // Nested on purpose: GitHub Pages serves 404.html at whatever URL was asked.
  const MISSING = "/old/portfolio/page.html";

  test("an unknown URL gets a 404 in the site's design with a way home", async ({
    page,
  }) => {
    const res = await page.goto(MISSING);
    expect(res?.status()).toBe(404);
    await expect(page).toHaveTitle(/^Page not found \| Beautyofgreyy/);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    // The site's stylesheet loaded from a nested URL: the paper ground applies.
    const ground = await page
      .locator("body")
      .evaluate(
        (el) =>
          el.ownerDocument.defaultView?.getComputedStyle(el).backgroundColor,
      );
    expect(ground).not.toBe("rgba(0, 0, 0, 0)");
    await expect(page.locator("nav.navbar")).toHaveCount(1);
    await expect(page.locator("footer")).toHaveCount(1);

    await page
      .getByRole("main")
      .getByRole("link", { name: "Return home" })
      .click();
    await expect(page).toHaveURL(/\/(index\.html)?$/);
    await expect(page).toHaveTitle("Beautyofgreyy Photography");
  });

  test("the retired commercial page lands on it while commercial is off", async ({
    page,
  }) => {
    const res = await page.goto("/commercial.html");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("has no detectable WCAG 2.2 AA violations", async ({ page }) => {
    // At rest, as in a11y.spec.js: a mid-fade heading is not a contrast fault.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(MISSING);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
