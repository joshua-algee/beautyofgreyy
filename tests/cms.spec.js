// @ts-check
// CMS retrieval, validation and photo download against a MOCKED WordPress
// (tests/helpers/mock-wp.js). Real-WordPress coverage lives in tests-wp/.
import { test, expect } from "@playwright/test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  buildSiteContent,
  fetchCmsContent,
  resolveCmsConfig,
} from "../config/cms.js";
import { downloadPhoto } from "../config/cms-media.js";
import { galleryRows } from "../config/gallery.js";
import { makeImage } from "./fixtures/images.js";
import {
  GALLERY_KEYS,
  SLOT_KEYS,
  addPhoto,
  gallery,
  slot,
  startMockWp,
} from "./helpers/mock-wp.js";

test.skip(({ isMobile }) => isMobile, "Node-level tests run once");

test.describe("resolveCmsConfig", () => {
  test("no WORDPRESS_URL means local placeholder mode", () => {
    expect(resolveCmsConfig({})).toEqual({ mode: "local" });
    expect(resolveCmsConfig({ WORDPRESS_URL: "  " })).toEqual({
      mode: "local",
    });
  });

  test("production refuses to build without WordPress", () => {
    expect(() => resolveCmsConfig({ SITE_ENV: "production" })).toThrow(
      /WORDPRESS_URL/,
    );
  });

  test("accepts https, and http only for localhost", () => {
    expect(
      resolveCmsConfig({ WORDPRESS_URL: "https://cms.example.test/" }),
    ).toMatchObject({
      mode: "wordpress",
      baseUrl: "https://cms.example.test",
      origin: "https://cms.example.test",
    });
    expect(
      resolveCmsConfig({ WORDPRESS_URL: "http://localhost:8080" }).mode,
    ).toBe("wordpress");
    for (const bad of [
      "http://cms.example.test",
      "https://user:pw@cms.example.test",
      "ftp://cms.example.test",
      "not a url",
      "https://cms.example.test/?x=1",
    ]) {
      expect(() => resolveCmsConfig({ WORDPRESS_URL: bad }), bad).toThrow(
        /WORDPRESS_URL/,
      );
    }
    expect(() =>
      resolveCmsConfig({
        WORDPRESS_URL: "http://localhost:8080",
        SITE_ENV: "production",
      }),
    ).toThrow(/https/);
  });
});

/** A complete, valid mock CMS: every slot set, two galleries with photos. */
async function fullState() {
  /** @type {any} */
  const state = { files: new Map(), galleries: [], slots: [] };
  const mock = await startMockWp(state);
  const photo = (opts = {}) =>
    makeImage({ width: 60, height: 40 }).then((b) =>
      addPhoto(mock, state.files, b, opts),
    );
  state.slots = await Promise.all(
    SLOT_KEYS.map(async (k) => slot(k, await photo())),
  );
  state.galleries = await Promise.all(
    GALLERY_KEYS.map(async (k, i) =>
      gallery(k, i < 2 ? [await photo(), await photo()] : []),
    ),
  );
  const config = resolveCmsConfig({
    WORDPRESS_URL: mock.url.replace("127.0.0.1", "localhost"),
  });
  // The mock listens on 127.0.0.1; use that origin for photo URLs.
  config.baseUrl = mock.url;
  config.origin = mock.url;
  config.timeoutMs = 2000;
  return { state, mock, config, photo };
}

test.describe("fetchCmsContent", () => {
  test("follows pagination across every page", async () => {
    const { state, mock, config } = await fullState();
    state.perPage = 2; // 6 galleries -> 3 pages, 4 slots -> 2 pages
    const content = await fetchCmsContent(config);
    expect(content.galleries.map((g) => g.key)).toEqual(GALLERY_KEYS);
    expect(Object.keys(content.slots).sort()).toEqual([...SLOT_KEYS].sort());
    const pages = mock.requests.filter((r) => r.includes("bog-galleries"));
    expect(pages.length).toBe(3);
    await mock.close();
  });

  test("keeps WordPress order, alt text and captions", async () => {
    const { state, mock, config, photo } = await fullState();
    const a = await photo({ alt: "First", caption: "Cap A" });
    const b = await photo({ alt: "Second" });
    state.galleries[0] = gallery("portraits", [b, a]);
    const content = await fetchCmsContent(config);
    const g = content.galleries.find((x) => x.key === "portraits");
    expect(g?.photos.map((p) => p.id)).toEqual([b.id, a.id]);
    expect(g?.photos.map((p) => [p.alt, p.caption])).toEqual([
      ["Second", ""],
      ["First", "Cap A"],
    ]);
    await mock.close();
  });

  test("excludes drafts, private entries and unknown galleries", async () => {
    const { state, mock, config } = await fullState();
    state.galleries[1].status = "draft";
    state.galleries.push({ ...gallery("portraits"), id: 99, slug: "secret" });
    state.galleries[2].status = "private";
    const content = await fetchCmsContent(config);
    const keys = content.galleries.map((g) => g.key);
    expect(keys).not.toContain("couples");
    expect(keys).not.toContain("lifestyle");
    expect(keys).not.toContain("secret");
    await mock.close();
  });

  test("hiding a gallery as a draft does not break the build", async () => {
    // Anonymous WordPress never returns drafts, so a hidden gallery looks
    // exactly like one that does not exist; it must simply be left out.
    const { state, mock, config } = await fullState();
    state.galleries[1].status = "draft";
    const content = await fetchCmsContent(config);
    expect(content.galleries.map((g) => g.key)).not.toContain("couples");
    await mock.close();
  });

  test("no galleries at all means the plugin is missing, and stops the build", async () => {
    const { state, mock, config } = await fullState();
    state.galleries = [];
    await expect(fetchCmsContent(config)).rejects.toThrow(
      /no galleries.*wp bog install/i,
    );
    await mock.close();
  });

  test("API failures stop the build with a clear message", async () => {
    const cases = [
      [
        "server error",
        (_req, res) => (res.writeHead(500), res.end(), true),
        /500/,
      ],
      [
        "malformed JSON",
        (_req, res) => (
          res.writeHead(200, {
            "Content-Type": "application/json",
            "X-WP-TotalPages": "1",
          }),
          res.end("{not json"),
          true
        ),
        /JSON/,
      ],
      [
        "not a list",
        (_req, res) => (
          res.writeHead(200, {
            "Content-Type": "application/json",
            "X-WP-TotalPages": "1",
          }),
          res.end('{"code":"oops"}'),
          true
        ),
        /list/,
      ],
      [
        "missing pagination header",
        (_req, res) => (
          res.writeHead(200, { "Content-Type": "application/json" }),
          res.end("[]"),
          true
        ),
        /TotalPages/,
      ],
      ["timeout", () => true /* never answers */, /timed out/i],
    ];
    for (const [name, handler, message] of cases) {
      const { state, mock, config } = await fullState();
      config.timeoutMs = 300;
      state.handler = (req, res) =>
        req.url?.includes("/wp-json/") && handler(req, res);
      await expect(fetchCmsContent(config), name).rejects.toThrow(message);
      await mock.close();
    }
  });

  test("WordPress-supplied text never puts line breaks or log commands in an error", async () => {
    const evil = "x\n::error::pwned\r\nmore.jpg";
    const cases = [
      ["filename", (p) => ((p.alt = ""), (p.filename = evil)), /alt text/],
      ["mime", (p) => (p.mime = "image/png" + evil), /type/],
      ["width", (p) => (p.width = evil), /width/],
      ["src", (p) => (p.src = "https://evil.example.test/" + evil), /origin/],
    ];
    for (const [name, change, message] of cases) {
      const { state, mock, config } = await fullState();
      change(state.galleries[0].bog_photos[0]);
      const err = await fetchCmsContent(config).then(
        () => null,
        (e) => e,
      );
      expect(err?.message, name).toMatch(message);
      expect(err.message, name).not.toMatch(/[\r\n]/);
      expect(err.message, name).not.toContain("::error::");
      await mock.close();
    }
  });

  test("a duplicate entry's slug is printed safely", async () => {
    const { state, mock, config } = await fullState();
    const evil = "x\n::error::injected";
    state.galleries.push({ ...state.galleries[0], id: 98, slug: evil });
    state.galleries.push({ ...state.galleries[0], id: 99, slug: evil });
    const err = await fetchCmsContent(config).then(
      () => null,
      (e) => e,
    );
    expect(err?.message).toMatch(/Duplicate/);
    expect(err.message).not.toMatch(/[\r\n]/);
    await mock.close();
  });

  test("an oversized API response stops the build instead of filling memory", async () => {
    const { state, mock, config } = await fullState();
    state.handler = (req, res) => {
      if (!req.url?.includes("/wp-json/")) return false;
      res.writeHead(200, {
        "Content-Type": "application/json",
        "X-WP-TotalPages": "1",
      });
      res.end("[" + " ".repeat(9 * 1024 * 1024) + "]");
      return true;
    };
    await expect(fetchCmsContent(config)).rejects.toThrow(/too large/i);
    await mock.close();
  });

  // A compressed body declares its small size, so only counting what is
  // actually read can stop it.
  test("a compressed response is measured after unpacking", async () => {
    const { state, mock, config } = await fullState();
    const body = gzipSync("[" + " ".repeat(9 * 1024 * 1024) + "]");
    state.handler = (req, res) => {
      if (!req.url?.includes("/wp-json/")) return false;
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "Content-Length": body.length,
        "X-WP-TotalPages": "1",
      });
      res.end(body);
      return true;
    };
    await expect(fetchCmsContent(config)).rejects.toThrow(/too large/i);
    await mock.close();
  });

  test("invalid photo references are rejected", async () => {
    const tamper = [
      [
        "photo on another host",
        (p) => (p.src = "https://evil.example.test/x.jpg"),
        /origin/,
      ],
      ["bad hash", (p) => (p.sha256 = "abc"), /sha256/],
      ["missing alt text", (p) => (p.alt = "  "), /alt text/],
      ["unsupported type", (p) => (p.mime = "image/svg+xml"), /type/],
      ["no size", (p) => (p.width = 0), /width/],
    ];
    for (const [name, change, message] of tamper) {
      const { state, mock, config } = await fullState();
      change(state.galleries[0].bog_photos[0]);
      await expect(fetchCmsContent(config), name).rejects.toThrow(message);
      await mock.close();
    }
  });
});

test.describe("buildSiteContent", () => {
  const p = (id, w = 60, h = 40) => ({
    id,
    width: w,
    height: h,
    alt: `a${id}`,
    caption: "",
  });
  const slots = Object.fromEntries(SLOT_KEYS.map((k, i) => [k, p(50 + i)]));

  test("omits empty galleries and falls back to the first photo as cover", () => {
    const site = buildSiteContent({
      slots,
      galleries: [
        { key: "portraits", photos: [p(1), p(2)], cover: p(3) },
        { key: "couples", photos: [p(4)], cover: null },
        { key: "events", photos: [], cover: p(5) },
      ],
    });
    expect(site.galleries.map((g) => g.key)).toEqual(["portraits", "couples"]);
    expect(site.galleries[0].cover.id).toBe(3);
    expect(site.galleries[1].cover.id).toBe(4);
    expect(site.galleries[0]).toMatchObject({
      name: "Portraits",
      url: "portfolio-portraits.html",
    });
  });

  test("a missing page photo or no galleries at all is an error", () => {
    expect(() =>
      buildSiteContent({
        slots: { ...slots, hero: null },
        galleries: [{ key: "portraits", photos: [p(1)], cover: null }],
      }),
    ).toThrow(/Homepage hero/);
    expect(() =>
      buildSiteContent({
        slots,
        galleries: [{ key: "portraits", photos: [], cover: null }],
      }),
    ).toThrow(/gallery/i);
  });

  test("the About portrait needs alt text", () => {
    expect(() =>
      buildSiteContent({
        slots: { ...slots, about: { ...p(9), alt: "" } },
        galleries: [{ key: "portraits", photos: [p(1)], cover: null }],
      }),
    ).toThrow(/About portrait.*alt text/);
  });

  test("Recent work shows up to three galleries: featured first, then the rest in site order", () => {
    const g = (key) => ({ key, photos: [p(1)], cover: null });
    const featured = (...keys) =>
      buildSiteContent({ slots, galleries: keys.map(g) }).featured.map(
        (x) => x.key,
      );
    // Only a non-featured gallery has photos: it still fills the row.
    expect(featured("couples")).toEqual(["couples"]);
    expect(featured("events", "couples")).toEqual(["couples", "events"]);
    expect(featured("graduation", "events", "lifestyle")).toEqual([
      "graduation",
      "lifestyle",
      "events",
    ]);
    // All six: the three featured ones, in FEATURED order.
    expect(
      featured(
        "portraits",
        "couples",
        "lifestyle",
        "graduation",
        "creative",
        "events",
      ),
    ).toEqual(["portraits", "graduation", "creative"]);
  });

  test("the Commercial photo is required only while commercial work is shown", () => {
    const galleries = [{ key: "portraits", photos: [p(1)], cover: null }];
    const without = { ...slots, "commercial-service": null };
    expect(() =>
      buildSiteContent(
        { slots: without, galleries },
        { services: { commercial: false } },
      ),
    ).not.toThrow();
    expect(() =>
      buildSiteContent(
        { slots: without, galleries },
        { services: { commercial: true } },
      ),
    ).toThrow(/Commercial photo/);
    // Without an explicit switch, every slot stays required.
    expect(() => buildSiteContent({ slots: without, galleries })).toThrow(
      /Commercial photo/,
    );
  });
});

test.describe("galleryRows", () => {
  const ph = (id, w, h) => ({ id, width: w, height: h });
  const rows = (...photos) =>
    galleryRows(photos).map((r) => ({
      layout: r.layout,
      ids: r.photos.map((x) => x.id),
    }));

  test("pairs two consecutive photos of the same shape and a similar ratio", () => {
    expect(
      rows(
        ph(1, 80, 120), // 2:3
        ph(2, 84, 120), // within 12% of 2:3: pairs
        ph(3, 80, 120),
        ph(4, 150, 100), // landscapes always stand alone
        ph(5, 100, 100),
        ph(6, 102, 100), // two squares pair
      ),
    ).toEqual([
      { layout: "pair", ids: [1, 2] },
      { layout: "single", ids: [3] },
      { layout: "single", ids: [4] },
      { layout: "pair", ids: [5, 6] },
    ]);
    // A square beside a portrait, or 2:3 beside 4:5, would stagger: no pair.
    expect(rows(ph(1, 100, 100), ph(2, 80, 120))).toEqual([
      { layout: "single", ids: [1] },
      { layout: "single", ids: [2] },
    ]);
    expect(rows(ph(1, 80, 120), ph(2, 80, 100))).toEqual([
      { layout: "single", ids: [1] },
      { layout: "single", ids: [2] },
    ]);
    expect(rows(ph(1, 150, 100), ph(2, 150, 100))).toEqual([
      { layout: "single", ids: [1] },
      { layout: "single", ids: [2] },
    ]);
    expect(rows()).toEqual([]);
  });

  test("keeps the photographer's order and every photo exactly once", () => {
    const shapes = [
      [80, 120],
      [150, 100],
      [100, 100],
      [80, 120],
      [80, 120],
      [150, 100],
      [90, 120],
    ];
    const photos = shapes.map(([w, h], i) => ph(i, w, h));
    const flat = galleryRows(photos).flatMap((r) => r.photos.map((x) => x.id));
    expect(flat).toEqual(photos.map((x) => x.id));
  });

  test("labels each photo's shape for sizing", () => {
    const [pair, land] = galleryRows([
      ph(1, 80, 120),
      ph(2, 80, 120),
      ph(3, 150, 100),
    ]);
    expect(pair.shapes).toEqual(["portrait", "portrait"]);
    expect(land.shapes).toEqual(["landscape"]);
  });
});

// WordPress behind Cloudflare Access (roadmap D11): the build signs in with a
// service token, sent only to the WordPress origin.
test.describe("Cloudflare Access service token", () => {
  const token = {
    CF_ACCESS_CLIENT_ID: "abc123.access",
    CF_ACCESS_CLIENT_SECRET: "s3cr3t-value",
  };

  test("is sent with every API request and photo download", async () => {
    const { state, mock } = await fullState();
    /** @type {string[]} */
    const refused = [];
    state.handler = (req, res) => {
      if (
        req.headers["cf-access-client-id"] === token.CF_ACCESS_CLIENT_ID &&
        req.headers["cf-access-client-secret"] === token.CF_ACCESS_CLIENT_SECRET
      )
        return false;
      refused.push(req.url ?? "");
      res.writeHead(302, { Location: "https://login.example.test/" });
      res.end();
      return true;
    };
    const config = resolveCmsConfig({ WORDPRESS_URL: mock.url, ...token });
    const content = await fetchCmsContent(config);
    const file = await downloadPhoto(content.slots.hero, {
      ...config,
      cacheDir: mkdtempSync(join(tmpdir(), "cms-cache-")),
    });
    expect(existsSync(file)).toBe(true);
    expect(refused).toEqual([]);

    // Without it the login page stops the build: nothing half-read is used.
    await expect(
      fetchCmsContent(resolveCmsConfig({ WORDPRESS_URL: mock.url })),
    ).rejects.toThrow(/WordPress/);
    await mock.close();
  });

  test("never follows a photo to another host", async () => {
    const other = await fullState();
    const { state, mock } = await fullState();
    state.handler = (req, res) => {
      if (req.url !== "/away") return false;
      res.writeHead(302, { Location: `${other.mock.url}/x.jpg` });
      res.end();
      return true;
    };
    const config = resolveCmsConfig({ WORDPRESS_URL: mock.url, ...token });
    await expect(
      downloadPhoto(
        { ...state.galleries[0].bog_photos[0], src: `${mock.url}/away` },
        { ...config, cacheDir: mkdtempSync(join(tmpdir(), "cms-cache-")) },
      ),
    ).rejects.toThrow(/another host/);
    expect(other.mock.requests).toEqual([]);
    await mock.close();
    await other.mock.close();
  });

  test("half a token, or a malformed one, stops the build without printing it", () => {
    const url = "https://cms.example.test";
    for (const bad of [
      { CF_ACCESS_CLIENT_ID: token.CF_ACCESS_CLIENT_ID },
      { CF_ACCESS_CLIENT_SECRET: token.CF_ACCESS_CLIENT_SECRET },
      { ...token, CF_ACCESS_CLIENT_SECRET: "s3cr3t-value\nX-Evil: 1" },
    ]) {
      let message = "";
      try {
        resolveCmsConfig({ WORDPRESS_URL: url, ...bad });
      } catch (err) {
        message = String(err);
      }
      expect(message).toMatch(/CF_ACCESS_CLIENT/);
      expect(message).not.toContain("s3cr3t");
    }
    expect(
      resolveCmsConfig({
        WORDPRESS_URL: url,
        CF_ACCESS_CLIENT_ID: "",
        CF_ACCESS_CLIENT_SECRET: "",
      }).headers,
    ).toEqual({});
  });
});

test.describe("downloadPhoto", () => {
  const cacheDir = () => mkdtempSync(join(tmpdir(), "cms-cache-"));

  test("verifies, caches by content hash and never downloads twice", async () => {
    const { state, mock, config } = await fullState();
    const photo = state.galleries[0].bog_photos[0];
    const dir = cacheDir();
    const file = await downloadPhoto(photo, { ...config, cacheDir: dir });
    expect(file).toBe(join(dir, `${photo.sha256}.jpg`));
    expect(readFileSync(file).length).toBeGreaterThan(0);
    const before = mock.requests.length;
    expect(await downloadPhoto(photo, { ...config, cacheDir: dir })).toBe(file);
    expect(mock.requests.length).toBe(before);
    await mock.close();
  });

  test("a damaged cached original is downloaded again, never published", async () => {
    const { state, mock, config } = await fullState();
    const photo = state.galleries[0].bog_photos[0];
    const dir = cacheDir();
    const file = await downloadPhoto(photo, { ...config, cacheDir: dir });
    const good = readFileSync(file);
    writeFileSync(file, "truncated");
    await downloadPhoto(photo, { ...config, cacheDir: dir });
    expect(readFileSync(file).equals(good)).toBe(true);
    await mock.close();
  });

  test("refuses redirects to other hosts but follows same-host ones", async () => {
    const { state, mock, config } = await fullState();
    const photo = state.galleries[0].bog_photos[0];
    const real = new URL(photo.src).pathname;
    state.handler = (req, res) => {
      if (req.url === "/evil") {
        res.writeHead(302, { Location: "https://evil.example.test/x.jpg" });
        res.end();
        return true;
      }
      if (req.url === "/moved") {
        res.writeHead(301, { Location: real });
        res.end();
        return true;
      }
      return false;
    };
    await expect(
      downloadPhoto(
        { ...photo, src: `${mock.url}/evil` },
        { ...config, cacheDir: cacheDir() },
      ),
    ).rejects.toThrow(/redirect/i);
    const ok = await downloadPhoto(
      { ...photo, src: `${mock.url}/moved` },
      { ...config, cacheDir: cacheDir() },
    );
    expect(existsSync(ok)).toBe(true);
    await mock.close();
  });

  test("rejects oversized, mislabelled, corrupted and non-image files", async () => {
    const { state, mock, config, photo } = await fullState();
    const good = state.galleries[0].bog_photos[0];
    const text = await addPhoto(mock, state.files, await makeImage(), {
      name: "t.jpg",
    });
    state.files.set(new URL(text.src).pathname, {
      buf: Buffer.from("hello"),
      mime: "image/jpeg",
    });
    const hello = {
      ...text,
      sha256: (await import("node:crypto"))
        .createHash("sha256")
        .update("hello")
        .digest("hex"),
    };
    const cases = [
      ["too large", good, { maxBytes: 10 }, /too large/i],
      [
        "wrong content type",
        { ...good, mime: "image/png" },
        {},
        /content type/i,
      ],
      ["changed file", { ...good, sha256: "0".repeat(64) }, {}, /sha256/i],
      ["not an image", hello, {}, /not a valid image/i],
    ];
    for (const [name, p, opts, message] of cases) {
      await expect(
        downloadPhoto(p, { ...config, cacheDir: cacheDir(), ...opts }),
        name,
      ).rejects.toThrow(message);
    }
    await photo(); // the mock still works afterwards
    await mock.close();
  });
});
