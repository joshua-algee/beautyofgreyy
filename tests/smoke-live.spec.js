// @ts-check
// Tests for scripts/smoke.mjs, the post-deploy check run against the live site.
// Real network is never used: success runs against the local build, failures
// against a tiny fake server.
import { test, expect } from "@playwright/test";
import http from "node:http";
import { pages } from "./pages.js";
import { checkSite, runSmoke } from "../scripts/smoke.mjs";

const core = pages.filter((p) => !p.path.startsWith("/portfolio-"));

/**
 * @param {(req: http.IncomingMessage, res: http.ServerResponse) => void} handler
 */
async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (
    server.address()
  );
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

/** A healthy fake site, with optional per-path overrides. */
function fakeSite(overrides = {}) {
  return (
    /** @type {http.IncomingMessage} */ req,
    /** @type {http.ServerResponse} */ res,
  ) => {
    const p = new URL(req.url ?? "/", "http://x").pathname;
    if (overrides[p]) return overrides[p](res);
    const page = core.find((c) => c.path === p);
    if (page) {
      res.setHeader("content-type", "text/html");
      return res.end(
        `<!doctype html><title>${page.title} | Beautyofgreyy</title>` +
          `<img src="img/a.jpg">` +
          "x".repeat(2000),
      );
    }
    if (p === "/img/a.jpg") {
      res.setHeader("content-type", "image/jpeg");
      return res.end(Buffer.alloc(800));
    }
    if (p === "/style.css" || p === "/script.js") {
      res.setHeader("content-type", "text/plain");
      return res.end("x".repeat(1000));
    }
    res.statusCode = 404;
    res.end("not found");
  };
}

test("passes against the real local build", async ({ baseURL }) => {
  expect(await checkSite(/** @type {string} */ (baseURL))).toEqual([]);
});

test("passes against a healthy fake site", async () => {
  const site = await serve(fakeSite());
  try {
    expect(await checkSite(site.url)).toEqual([]);
  } finally {
    site.close();
  }
});

test("reports a missing page, a wrong title, a tiny asset, a broken image and an exposed repo file", async () => {
  const site = await serve(
    fakeSite({
      "/about.html": (res) => {
        res.statusCode = 404;
        res.end("gone");
      },
      "/pricing.html": (res) => {
        res.setHeader("content-type", "text/html");
        res.end(
          "<!doctype html><title>Welcome to nginx!</title>" + "x".repeat(2000),
        );
      },
      "/style.css": (res) => res.end("x"),
      "/img/a.jpg": (res) => {
        res.statusCode = 404;
        res.end("");
      },
      "/package.json": (res) => res.end("{}"),
    }),
  );
  try {
    const problems = (await checkSite(site.url)).join("\n");
    expect(problems).toContain("/about.html");
    expect(problems).toContain("/pricing.html");
    expect(problems).toContain("/style.css");
    expect(problems).toContain("img/a.jpg");
    expect(problems).toContain("/package.json");
  } finally {
    site.close();
  }
});

test("retries while the deployment propagates, then passes", async () => {
  let healthyAt = Date.now() + 400;
  const healthy = fakeSite();
  const site = await serve((req, res) => {
    if (Date.now() < healthyAt) {
      res.statusCode = 503;
      return res.end("warming up");
    }
    healthy(req, res);
  });
  try {
    await expect(
      runSmoke(site.url, { retries: 6, delayMs: 200 }),
    ).resolves.toBe(undefined);
  } finally {
    site.close();
  }
});

test("fails after the retries are used up", async () => {
  const site = await serve((_req, res) => {
    res.statusCode = 503;
    res.end("down");
  });
  try {
    await expect(
      runSmoke(site.url, { retries: 2, delayMs: 10 }),
    ).rejects.toThrow(/smoke test failed/i);
  } finally {
    site.close();
  }
});
