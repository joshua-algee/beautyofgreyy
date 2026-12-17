// @ts-check
// Booking destination: one config source (src/_data/site.json `bookingUrl`,
// or the BOOKING_URL env var) drives every booking CTA. All mocked/offline:
// no external booking site is ever contacted and no appointment is created.
import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveBooking, bookingAttrs } from "../config/booking.js";
import { PREFILL_PARAMS } from "../config/booking-form.js";
import { resolveFormspree } from "../config/formspree.js";
import { localBuildEnv } from "./helpers/build-env.js";
import { pages } from "./pages.js";

const EXTERNAL = "https://booking.example.test/miranda?ref=site";

test.describe("resolveBooking", () => {
  test("missing config falls back to the on-site booking form", () => {
    for (const value of [undefined, null, "", "   "]) {
      expect(resolveBooking(value)).toMatchObject({
        url: "booking.html",
        external: false,
      });
    }
  });

  test("a valid https URL is external and carries safe link attributes", () => {
    const b = resolveBooking(EXTERNAL);
    expect(b).toMatchObject({ url: EXTERNAL, external: true });
    expect(b.attrs).toContain(`href="${EXTERNAL}"`);
    expect(b.attrs).toContain("noopener");
    expect(b.attrs).toContain("noreferrer");
  });

  test("the on-site form has a plain href and no rel", () => {
    expect(resolveBooking("").attrs).toBe('href="booking.html"');
  });

  test("invalid values throw instead of shipping a misleading link", () => {
    for (const bad of [
      "http://booking.example.test/x",
      "javascript:alert(1)",
      "not a url",
      "//booking.example.test/x",
      "booking.html",
      "https://user:pw@booking.example.test/x",
      "https://YOUR_BOOKING_URL",
    ]) {
      expect(() => resolveBooking(bad), bad).toThrow(/booking/i);
    }
  });
});

test.describe("built site", () => {
  test.skip(({ isMobile }) => isMobile, "build-level checks run once");

  /** @param {string | undefined} bookingUrl */
  function build(bookingUrl, extraEnv = {}) {
    const out = mkdtempSync(join(tmpdir(), "booking-"));
    execFileSync(
      process.execPath,
      ["node_modules/@11ty/eleventy/cmd.cjs", `--output=${out}`, "--quiet"],
      {
        env: localBuildEnv({ BOOKING_URL: bookingUrl ?? "", ...extraEnv }),
        stdio: "pipe",
      },
    );
    return out;
  }

  /** @param {string} dir */
  function bookingAnchors(dir, match = /./) {
    /** @type {Record<string, string[]>} */
    const found = {};
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".html"))) {
      const html = readFileSync(join(dir, file), "utf8");
      found[file] = [...html.matchAll(/<a\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => match.test(tag));
    }
    return found;
  }

  test("every booking CTA on every page follows the configured URL", () => {
    const local = bookingAnchors(
      build(undefined),
      /href="booking\.html(\?[^"]*)?"/,
    );
    const external = build(EXTERNAL);
    const ext = bookingAnchors(external, /booking\.example\.test/);

    for (const { path } of pages.filter((p) => !p.noindex)) {
      const file = path.slice(1);
      expect(local[file].length, `${file} has a booking CTA`).toBeGreaterThan(
        0,
      );
      // Same number of CTAs, now pointing at the external destination.
      expect(ext[file].length, file).toBe(local[file].length);
      for (const tag of ext[file]) {
        expect(tag).toContain(`href="${EXTERNAL.replace("&", "&amp;")}"`);
        expect(tag).toMatch(/rel="[^"]*noopener[^"]*noreferrer[^"]*"/);
      }
    }
    // Nothing still points at the on-site form.
    expect(
      Object.values(
        bookingAnchors(external, /href="booking\.html(\?[^"]*)?"/),
      ).flat(),
    ).toEqual([]);
  });

  test("an invalid BOOKING_URL fails the build", () => {
    expect(() => build("http://insecure.example.test")).toThrow();
  });
});

test.describe("resolveFormspree", () => {
  const OK = "https://formspree.io/f/xaejjddv";
  test("accepts a real Formspree form endpoint", () => {
    expect(resolveFormspree(OK).endpoint).toBe(OK);
  });
  test("missing or placeholder config throws so it can never ship", () => {
    for (const bad of [
      undefined,
      "",
      "  ",
      "https://formspree.io/f/YOUR_FORM_ID",
      "http://formspree.io/f/xaejjddv",
      "https://evil.example.test/f/xaejjddv",
      "https://formspree.io/f/",
      "formspree.io/f/xaejjddv",
    ]) {
      expect(() => resolveFormspree(bad), String(bad)).toThrow(/formspree/i);
    }
  });
});

test.describe("built site (Formspree)", () => {
  test.skip(({ isMobile }) => isMobile, "build-level checks run once");
  const run = (/** @type {Record<string,string>} */ env) => {
    const out = mkdtempSync(join(tmpdir(), "formspree-"));
    execFileSync(
      process.execPath,
      ["node_modules/@11ty/eleventy/cmd.cjs", `--output=${out}`, "--quiet"],
      { env: localBuildEnv(env), stdio: "pipe" },
    );
    return readFileSync(join(out, "booking.html"), "utf8");
  };
  test("FORMSPREE_ENDPOINT overrides the default endpoint", () => {
    expect(
      run({ FORMSPREE_ENDPOINT: "https://formspree.io/f/abc123" }),
    ).toContain('action="https://formspree.io/f/abc123"');
  });
  test("a placeholder endpoint fails the build", () => {
    expect(() =>
      run({ FORMSPREE_ENDPOINT: "https://formspree.io/f/YOUR_FORM_ID" }),
    ).toThrow();
  });
});

test.describe("bookingAttrs (contextual CTAs)", () => {
  const allowed = { package: ["Full Session", "Mini Session"] };
  test("on-site: appends validated params; external: URL untouched", () => {
    expect(
      bookingAttrs(resolveBooking(""), { package: "Full Session" }, allowed),
    ).toBe('href="booking.html?package=Full+Session"');
    expect(
      bookingAttrs(
        resolveBooking(EXTERNAL),
        { package: "Full Session" },
        allowed,
      ),
    ).toBe(resolveBooking(EXTERNAL).attrs);
  });
  test("unknown params or values fail the build", () => {
    expect(() =>
      bookingAttrs(resolveBooking(""), { package: "Nope" }, allowed),
    ).toThrow(/booking/i);
    expect(() =>
      bookingAttrs(resolveBooking(""), { name: "x" }, allowed),
    ).toThrow(/booking/i);
  });
  test("the form no longer takes a shoot type, so a type CTA fails the build", () => {
    expect(Object.keys(PREFILL_PARAMS)).toEqual(["package"]);
    expect(() =>
      bookingAttrs(resolveBooking(""), { type: "Portrait" }, PREFILL_PARAMS),
    ).toThrow(/booking/i);
  });
});
