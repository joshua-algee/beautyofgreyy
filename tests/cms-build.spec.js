// @ts-check
// Full Eleventy builds against a MOCKED WordPress (tests/helpers/mock-wp.js):
// what the published site contains after the photographer edits content.
import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { inspect, makeImage } from "./fixtures/images.js";
import {
  GALLERY_KEYS,
  SLOT_KEYS,
  addPhoto,
  gallery,
  slot,
  startMockWp,
} from "./helpers/mock-wp.js";
import { renderPhoto, IMAGE_OPTIONS } from "../config/photos.js";
import { localBuildEnv } from "./helpers/build-env.js";

test.skip(({ isMobile }) => isMobile, "build-level checks run once");
test.describe.configure({ timeout: 180_000 });

const run = promisify(execFile);

/**
 * Builds the site with Eleventy into `out` (a temp dir unless given).
 * @param {Record<string, string>} env
 */
async function build(env, out = mkdtempSync(join(tmpdir(), "cms-site-"))) {
  try {
    await run(
      process.execPath,
      ["node_modules/@11ty/eleventy/cmd.cjs", `--output=${out}`, "--quiet"],
      {
        env: localBuildEnv(env),
      },
    );
  } catch (err) {
    throw new Error(`build failed:\n${err.stderr || err.message}`, {
      cause: err,
    });
  }
  return out;
}

const read = (out, file) => readFileSync(join(out, file), "utf8");
/** The page's <main>: the footer's logo mark is not one of its photos. */
const inMain = (html) =>
  html.slice(html.indexOf("<main"), html.indexOf("</main>") + "</main>".length);
/** <img> tags in document order with their attributes. */
const imgs = (html) =>
  [...html.matchAll(/<img\b(?:[^>"]|"[^"]*")*>/g)].map((m) =>
    Object.fromEntries(
      [...m[0].matchAll(/([a-z-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]),
    ),
  );
const ratio = (img) =>
  Math.round((Number(img.width) / Number(img.height)) * 100) / 100;

/** A valid CMS with distinct shapes per role, so the HTML reveals which photo is where. */
async function setup() {
  /** @type {any} */
  const state = { files: new Map(), galleries: [], slots: [] };
  const mock = await startMockWp(state);
  const photo = async (w, h, opts = {}, img = {}) =>
    addPhoto(
      mock,
      state.files,
      await makeImage({ width: w, height: h, ...img }),
      opts,
    );
  const shapes = {
    hero: [80, 100],
    about: [80, 100],
    "portrait-service": [100, 80],
    "commercial-service": [100, 80],
  };
  state.slots = await Promise.all(
    SLOT_KEYS.map(async (k) =>
      slot(k, await photo(...shapes[k], { alt: `Slot ${k}` })),
    ),
  );
  state.galleries = GALLERY_KEYS.map((k) => gallery(k));
  const cache = mkdtempSync(join(tmpdir(), "cms-cache-"));
  const env = { WORDPRESS_URL: mock.url, IMAGE_CACHE_DIR: cache };
  return { state, mock, photo, env, cache };
}

test("photos may take longer to download than the API may take to answer", async () => {
  const { state, mock, photo, env } = await setup();
  state.galleries[0] = gallery("portraits", [await photo(120, 80)]);
  const slow = new URL(state.galleries[0].bog_photos[0].src).pathname;
  state.handler = (req, res) => {
    if (req.url !== slow) return false;
    // A home connection sending a large original.
    const file = state.files.get(slow);
    setTimeout(() => {
      res.writeHead(200, { "Content-Type": file.mime });
      res.end(file.buf);
    }, 2500);
    return true;
  };
  const out = await build({ ...env, WORDPRESS_TIMEOUT_MS: "2000" });
  expect(existsSync(join(out, "portfolio-portraits.html"))).toBe(true);
  await mock.close();
});

test("the pipeline's image cache forgets photos that left the website", async () => {
  const { state, mock, photo, env, cache } = await setup();
  const keep = await photo(120, 80);
  const gone = await photo(80, 120);
  state.galleries[0] = gallery("portraits", [keep, gone]);
  await build(env);
  const originals = () => readdirSync(join(cache, "cms")).join();
  const processed = () => readdirSync(join(cache, "img")).length;
  const before = processed();
  expect(originals()).toContain(gone.sha256);

  state.galleries[0] = gallery("portraits", [keep]);
  await build(env);
  expect(originals(), "kept on a developer's machine").toContain(gone.sha256);
  await build({ ...env, IMAGE_CACHE_PRUNE: "true" });
  expect(originals()).not.toContain(gone.sha256);
  expect(originals()).toContain(keep.sha256);
  expect(processed()).toBeLessThan(before);
  await mock.close();
});

test("link previews use the real hero photo as a clean 1200x630 JPEG", async () => {
  const { state, mock, photo, env } = await setup();
  // The hero master carries GPS, a serial number and XMP, like a camera file.
  const hero = await photo(
    80,
    100,
    { alt: "Slot hero" },
    { gps: true, xmp: true },
  );
  const master = state.files.get(new URL(hero.src).pathname).buf;
  expect(await inspect(master)).toMatchObject({ exif: true, xmp: true });
  state.slots = state.slots.map((s) =>
    s.slug === "hero" ? slot("hero", hero) : s,
  );
  state.galleries[0] = gallery("portraits", [await photo(120, 80)]);
  const out = await build(env);
  const html = read(out, "about.html");
  const url = html.match(/property="og:image" content="([^"]+)"/)?.[1];
  expect(url).toMatch(
    /^https:\/\/beautyofgreyy\.com\/img\/share-[0-9a-f]+\.jpg$/,
  );
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  expect(html).toContain('property="og:image:alt" content="Slot hero"');
  const file = join(out, new URL(url ?? "").pathname);
  expect(existsSync(file)).toBe(true);
  expect(await inspect(readFileSync(file))).toMatchObject({
    format: "jpeg",
    width: 1200,
    height: 630,
    exif: false,
    xmp: false,
    iptc: false,
  });
  expect(readFileSync(file).toString("latin1")).not.toContain("Serial-0042");
  expect(read(out, "thank-you.html")).not.toContain("og:image");
  await mock.close();
});

test("gallery pages show WordPress photos in order, with escaped alt text and captions", async ({
  page,
}) => {
  const { state, mock, photo, env } = await setup();
  const a = await photo(120, 80, {
    alt: 'Couple "laughing" <b>outside</b>',
    caption: "<script>alert(1)</script>",
  });
  const b = await photo(80, 120, { alt: "Second photo", caption: "" });
  const c = await photo(90, 90, { alt: "Third photo", caption: "Golden hour" });
  state.galleries[1] = gallery("couples", [b, a, c]);
  const out = await build(env);

  const html = read(out, "portfolio-couples.html");
  expect(html).toContain("<h1");
  const tags = imgs(inMain(html));
  // Parse as a browser does: the text a screen reader gets, and no injected markup.
  await page.setContent(html.slice(html.indexOf("<main")));
  expect(
    await page
      .locator("main img")
      .evaluateAll((els) => els.map((e) => e.getAttribute("alt"))),
  ).toEqual([
    "Second photo",
    'Couple "laughing" <b>outside</b>',
    "Third photo",
  ]);
  await expect(page.locator("main b, main script")).toHaveCount(0);
  expect(tags.map(ratio)).toEqual([0.67, 1.5, 1]); // natural shapes, not cropped
  expect(html).not.toContain("<script>alert(1)</script>");
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain("Golden hour");
  expect(tags[0].loading).toBe("eager"); // first photo is the page's LCP
  expect(tags.slice(1).every((t) => t.loading === "lazy")).toBe(true);
  await mock.close();
});

test("empty galleries are omitted; covers fall back to the first photo", async () => {
  const { state, mock, photo, env } = await setup();
  const square = await photo(90, 90, { alt: "Cover" });
  state.galleries[0] = gallery("portraits", [await photo(120, 80)], square);
  state.galleries[1] = gallery("couples", [
    await photo(80, 120),
    await photo(120, 80),
  ]);
  const out = await build(env);

  expect(existsSync(join(out, "portfolio-portraits.html"))).toBe(true);
  expect(existsSync(join(out, "portfolio-couples.html"))).toBe(true);
  for (const empty of ["lifestyle", "graduation", "creative", "events"]) {
    expect(existsSync(join(out, `portfolio-${empty}.html`)), empty).toBe(false);
  }
  const index = read(out, "portfolio.html");
  const cards = [
    ...index.matchAll(/<a\b[^>]*href="(portfolio-[a-z]+\.html)"[\s\S]*?<\/a>/g),
  ];
  expect(cards.map((m) => m[1])).toEqual([
    "portfolio-portraits.html",
    "portfolio-couples.html",
  ]);
  expect(ratio(imgs(cards[0][0])[0])).toBe(1); // explicit cover
  expect(ratio(imgs(cards[1][0])[0])).toBe(0.67); // first photo
  // Home features only galleries that exist.
  const home = read(out, "index.html");
  expect(home).toContain('href="portfolio-portraits.html"');
  expect(home).not.toContain('href="portfolio-graduation.html"');
  await mock.close();
});

test("no page links to a gallery that was omitted, and populated ones are linked", async () => {
  const { state, mock, photo, env } = await setup();
  state.galleries[0] = gallery("portraits", [await photo(120, 80)]);
  state.galleries[3] = gallery("graduation", [await photo(80, 120)]);
  // A draft or deleted gallery looks the same as an empty one to the build.
  state.galleries[1] = gallery("couples", []);
  const out = await build(env);

  const built = new Set(readdirSync(out).filter((f) => f.endsWith(".html")));
  expect([...built].filter((f) => f.startsWith("portfolio-")).sort()).toEqual([
    "portfolio-graduation.html",
    "portfolio-portraits.html",
  ]);
  for (const file of built) {
    const html = read(out, file);
    for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      if (/^(?:[a-z]+:|#|\/\/)/i.test(href)) continue; // external, mailto, anchor
      const target = href.split(/[?#]/)[0];
      expect(built.has(target), `${file} links to missing ${href}`).toBe(true);
    }
  }
  await mock.close();
});

test("home Recent work fills its row from whatever galleries have photos (1, 2 and 3)", async () => {
  const { state, mock, photo, env } = await setup();
  /** Gallery links in the Recent work section, in order. */
  const recent = (out) => {
    const home = read(out, "index.html");
    const start = home.indexOf('class="recent');
    expect(start, "Recent work section").toBeGreaterThan(-1);
    const section = home.slice(start, home.indexOf("</section>", start));
    return {
      count: section.match(/data-count="(\d)"/)?.[1],
      links: [
        ...section.matchAll(/<li class="print[^"]*">\s*<a href="([^"]+)"/g),
      ].map((m) => m[1]),
    };
  };

  // Only a gallery that is not featured on the home page has photos.
  state.galleries[1] = gallery("couples", [await photo(120, 80)]);
  expect(recent(await build(env))).toEqual({
    count: "1",
    links: ["portfolio-couples.html"],
  });

  state.galleries[3] = gallery("graduation", [await photo(80, 120)]);
  expect(recent(await build(env))).toEqual({
    count: "2",
    links: ["portfolio-graduation.html", "portfolio-couples.html"],
  });

  state.galleries[5] = gallery("events", [await photo(80, 120)]);
  expect(recent(await build(env))).toEqual({
    count: "3",
    links: [
      "portfolio-graduation.html",
      "portfolio-couples.html",
      "portfolio-events.html",
    ],
  });
  await mock.close();
});

test("a Commercial photo missing from WordPress only fails the build when commercial work is shown", async () => {
  const { state, mock, photo, env } = await setup();
  state.galleries[0] = gallery("portraits", [await photo(120, 80)]);
  state.slots = state.slots.filter((s) => s.slug !== "commercial-service");

  const out = await build(env); // commercial is off by default
  expect(read(out, "index.html")).toContain("Beauty in the");
  await expect(build({ ...env, SITE_COMMERCIAL: "true" })).rejects.toThrow(
    /Commercial photo/,
  );
  await mock.close();
});

test("gallery pages pair same-shape photos in the photographer's order, never cropped", async ({
  page,
}) => {
  const { state, mock, photo, env } = await setup();
  const shapes = [
    [80, 120, "one"],
    [80, 120, "two"],
    [90, 90, "three"],
    [150, 100, "four"],
    [80, 120, "five"],
  ];
  state.galleries[0] = gallery(
    "portraits",
    await Promise.all(shapes.map(([w, h, alt]) => photo(w, h, { alt }))),
  );
  const out = await build(env);
  const html = read(out, "portfolio-portraits.html");
  const main = inMain(html);
  expect(imgs(main).map((t) => t.alt)).toEqual([
    "one",
    "two",
    "three",
    "four",
    "five",
  ]);
  expect(imgs(main).map(ratio)).toEqual([0.67, 0.67, 1, 1.5, 0.67]);
  await page.setContent(main);
  expect(
    await page
      .locator(".gallery-row")
      .evaluateAll((rows) => rows.map((r) => r.querySelectorAll("img").length)),
  ).toEqual([2, 1, 1, 1]);
  await mock.close();
});

test("page photos come from WordPress with hero priority", async () => {
  const { state, mock, photo, env } = await setup();
  state.galleries[0] = gallery("portraits", [await photo(120, 80)]);
  const out = await build(env);
  const home = read(out, "index.html");
  const hero = imgs(home.slice(home.indexOf('class="hero-photo"')))[0];
  expect(ratio(hero)).toBe(0.8);
  expect(hero).toMatchObject({
    alt: "",
    loading: "eager",
    fetchpriority: "high",
  });
  expect(home).toContain('alt="Slot about"');
  expect(read(out, "about.html")).toContain('alt="Slot about"');
  await mock.close();
});

test("responsive AVIF/WebP/JPEG without metadata; originals never published", async () => {
  const { state, mock, photo, env } = await setup();
  const big = await photo(1000, 800, { alt: "Big" }, { gps: true, xmp: true });
  state.galleries[0] = gallery("portraits", [big]);
  const out = await build(env);
  const html = read(out, "portfolio-portraits.html");
  const picture = html.match(/<picture>[\s\S]*?<\/picture>/)?.[0] ?? "";
  for (const type of ["image/avif", "image/webp"])
    expect(picture).toContain(`type="${type}"`);
  expect(picture).toMatch(/480w.*800w/);
  expect(html).not.toContain(mock.url);
  // The page's CSP is img-src 'self' (T26): every image URL must be local.
  const urls = [...html.matchAll(/\b(?:src|srcset)="([^"]+)"/g)].flatMap((m) =>
    m[1].split(",").map((u) => u.trim().split(/\s+/)[0]),
  );
  expect(urls.length).toBeGreaterThan(0);
  expect(urls.filter((u) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(u))).toEqual(
    [],
  );

  const files = readdirSync(join(out, "img"));
  expect(files.length).toBeGreaterThan(0);
  const original = state.files.get(new URL(big.src).pathname).buf;
  for (const f of files) {
    const buf = readFileSync(join(out, "img", f));
    expect(buf.equals(original), f).toBe(false);
    expect(buf.toString("latin1"), f).not.toContain("Serial-0042");
    const m = await inspect(buf);
    expect([m.exif, m.xmp, m.iptc], f).toEqual([false, false, false]);
  }
  // Nothing in the output is an original master or a cache file.
  const all = readdirSync(out, { recursive: true }).map(String);
  expect(all.some((f) => f.includes(big.sha256))).toBe(false);
  await mock.close();
});

test("replace, reorder and remove are reflected after a rebuild into the same folder", async () => {
  const { state, mock, photo, env } = await setup();
  const keep = await photo(120, 80, { alt: "Keep" });
  const swap = await photo(80, 120, { alt: "Swap me" });
  const drop = await photo(90, 90, { alt: "Drop me" });
  state.galleries[0] = gallery("portraits", [keep, swap, drop]);
  const out = await build(env);
  const before = new Set(readdirSync(join(out, "img")));
  const swapFilesBefore = imgs(read(out, "portfolio-portraits.html")).find(
    (t) => t.alt === "Swap me",
  )?.src;

  // Same attachment, new file (replace), new order, one removed.
  const replaced = await photo(100, 50, {
    id: swap.id,
    alt: "Swap me",
    name: swap.filename,
  });
  state.galleries[0] = gallery("portraits", [replaced, keep]);
  await build(env, out);

  const tags = imgs(inMain(read(out, "portfolio-portraits.html")));
  expect(tags.map((t) => t.alt)).toEqual(["Swap me", "Keep"]);
  expect(ratio(tags[0])).toBe(2); // the new file, not the cached old one
  expect(tags[0].src).not.toBe(swapFilesBefore);
  const after = readdirSync(join(out, "img"));
  const referenced = new Set(
    [
      ...readFileSync(join(out, "portfolio-portraits.html"), "utf8").matchAll(
        /\/img\/([^"\s,]+)/g,
      ),
    ].map((m) => m[1]),
  );
  // Stale outputs (old swap file, dropped photo) are gone from the site.
  const allHtml = readdirSync(out)
    .filter((f) => f.endsWith(".html"))
    .map((f) => read(out, f))
    .join("\n");
  for (const f of after)
    expect(allHtml, `${f} is referenced`).toContain(`/img/${f}`);
  expect(after.some((f) => !before.has(f))).toBe(true);
  expect(referenced.size).toBeGreaterThan(0);
  await mock.close();
});

test("unchanged photos are neither downloaded nor processed again", async () => {
  const { state, mock, photo, env, cache } = await setup();
  state.galleries[0] = gallery("portraits", [
    await photo(120, 80),
    await photo(80, 120),
  ]);
  await build(env);
  const processed = join(cache, "img");
  const stamp = () =>
    Object.fromEntries(
      readdirSync(processed).map((f) => [
        f,
        statSync(join(processed, f)).mtimeMs,
      ]),
    );
  const first = stamp();
  const downloads = () =>
    mock.requests.filter((r) => r.startsWith("/wp-content/")).length;
  const before = downloads();
  await build(env);
  expect(downloads()).toBe(before);
  expect(stamp()).toEqual(first);
  await mock.close();
});

test("changing image settings produces new files", async () => {
  const source = {
    source: await makeImage({ width: 200, height: 100 }),
    alt: "x",
    width: 200,
    height: 100,
  };
  const cacheDir = mkdtempSync(join(tmpdir(), "img-opts-"));
  const a = await renderPhoto(source, "strip", "x", { cacheDir });
  const b = await renderPhoto(source, "strip", "x", {
    cacheDir,
    options: {
      ...IMAGE_OPTIONS,
      sharpJpegOptions: { quality: 60, mozjpeg: true },
    },
  });
  expect(a.files.length).toBeGreaterThan(0);
  expect(b.files.some((f) => !a.files.includes(f))).toBe(true);
});

test("large galleries and paginated lists build completely", async () => {
  const { state, mock, photo, env } = await setup();
  state.perPage = 2;
  const many = [];
  for (let i = 0; i < 60; i++)
    many.push(await photo(40, 30, { alt: `Photo ${i}` }));
  state.galleries[4] = gallery("creative", many);
  const out = await build(env);
  const tags = imgs(inMain(read(out, "portfolio-creative.html")));
  expect(tags.map((t) => t.alt)).toEqual(many.map((_, i) => `Photo ${i}`));
  await mock.close();
});

test.describe("builds that must fail instead of publishing", () => {
  test("production without WordPress", async () => {
    await expect(
      build({ SITE_ENV: "production", WORDPRESS_URL: "" }),
    ).rejects.toThrow(/WORDPRESS_URL/);
  });

  test("WordPress unreachable", async () => {
    await expect(
      build({ WORDPRESS_URL: "http://127.0.0.1:9" }),
    ).rejects.toThrow(/unreachable/i);
  });

  test("a photo file that does not match WordPress", async () => {
    const { state, mock, photo, env } = await setup();
    const bad = await photo(120, 80, { alt: "Bad" });
    state.files.set(new URL(bad.src).pathname, {
      buf: Buffer.from("garbage"),
      mime: "image/jpeg",
    });
    state.galleries[0] = gallery("portraits", [bad]);
    await expect(build(env)).rejects.toThrow(/sha256/);
    await mock.close();
  });
});
