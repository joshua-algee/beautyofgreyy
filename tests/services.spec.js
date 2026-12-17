// @ts-check
// Which services the public site offers (config/services.js). Commercial
// photography is switched off for now; switching it back on restores the
// page, its links and its booking path without any redevelopment, and the
// WordPress content behind it is never touched.
import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { resolveServices } from "../config/services.js";
import { localBuildEnv } from "./helpers/build-env.js";
import { pages } from "./pages.js";

const run = promisify(execFile);

test.describe("resolveServices", () => {
  test("commercial is off unless site.json or SITE_COMMERCIAL turns it on", () => {
    expect(resolveServices(undefined, undefined)).toEqual({
      commercial: false,
    });
    expect(resolveServices({ commercial: false }, undefined)).toEqual({
      commercial: false,
    });
    expect(resolveServices({ commercial: true }, undefined)).toEqual({
      commercial: true,
    });
  });

  test("SITE_COMMERCIAL overrides site.json; blank means not set", () => {
    expect(resolveServices({ commercial: false }, "true")).toEqual({
      commercial: true,
    });
    expect(resolveServices({ commercial: true }, "false")).toEqual({
      commercial: false,
    });
    expect(resolveServices({ commercial: true }, " ")).toEqual({
      commercial: true,
    });
  });

  test("anything but a real boolean fails the build", () => {
    for (const env of ["yes", "1", "on", "TRUE!"]) {
      expect(() => resolveServices({ commercial: false }, env)).toThrow(
        /SITE_COMMERCIAL/,
      );
    }
    expect(() => resolveServices({ commercial: "no" }, undefined)).toThrow(
      /services\.commercial/,
    );
  });
});

test.describe("the served site (commercial off)", () => {
  test.skip(({ isMobile }) => isMobile, "site-level checks run once");

  test("has no commercial page and no page mentions commercial work", async ({
    request,
  }) => {
    expect((await request.get("/commercial.html")).status()).toBe(404);
    expect(pages.some((p) => p.path === "/commercial.html")).toBe(false);
    for (const { path } of pages) {
      const html = await (await request.get(path)).text();
      expect(html.toLowerCase(), path).not.toContain("commercial");
    }
  });
});

test.describe("builds", () => {
  test.skip(({ isMobile }) => isMobile, "build-level checks run once");
  test.describe.configure({ timeout: 120_000 });

  /** @param {Record<string, string>} env */
  async function build(env) {
    const out = mkdtempSync(join(tmpdir(), "services-site-"));
    await run(
      process.execPath,
      ["node_modules/@11ty/eleventy/cmd.cjs", `--output=${out}`, "--quiet"],
      { env: localBuildEnv(env) },
    );
    return out;
  }
  const read = (out, file) => readFileSync(join(out, file), "utf8");

  test("switching commercial back on restores the page, links and booking path", async () => {
    const out = await build({ SITE_COMMERCIAL: "true" });
    const page = read(out, "commercial.html");
    expect(page).toContain("<h1>Commercial Photography</h1>");
    // Its CTAs open the general form (there is no type of shoot to preselect).
    expect(page).toContain('href="booking.html"');
    expect(page).not.toContain("booking.html?type");

    for (const file of ["index.html", "pricing.html", "about.html"]) {
      expect(read(out, file), file).toContain('href="commercial.html"');
    }
    const home = read(out, "index.html");
    expect(home).toContain("Commercial photography");
    expect(home).toMatch(/<meta name="description" content="[^"]*commercial/);

    // Every internal link in the switched-on build resolves.
    const built = new Set(readdirSync(out).filter((f) => f.endsWith(".html")));
    for (const file of built) {
      for (const [, href] of read(out, file).matchAll(
        /<a\b[^>]*\bhref="([^"]+)"/g,
      )) {
        if (/^(?:[a-z]+:|#|\/\/)/i.test(href)) continue;
        expect(built.has(href.split(/[?#]/)[0]), `${file} -> ${href}`).toBe(
          true,
        );
      }
    }
  });

  test("switched off, the commercial page is not written at all", async () => {
    const out = await build({ SITE_COMMERCIAL: "false" });
    expect(existsSync(join(out, "commercial.html"))).toBe(false);
    expect(existsSync(join(out, "index.html"))).toBe(true);
  });
});
