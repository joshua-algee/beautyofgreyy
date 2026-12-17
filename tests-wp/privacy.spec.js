// @ts-check
// Real WordPress: uploaded files are sanitized before they are public, photos
// in use cannot be deleted by any route, and only public content is exposed.
import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { deflateSync } from "node:zlib";
import { inspect, makeImage } from "../tests/fixtures/images.js";
import {
  ADMIN,
  CLIENT,
  WP,
  env,
  galleryMarkup,
  postId,
  rest,
  upload,
  wp,
} from "./helpers.js";

const fileAt = async (url) => {
  const res = await fetch(url);
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
};

test.describe("upload sanitization", () => {
  for (const [format, mime] of [
    ["jpeg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ]) {
    test(`${format}: GPS/EXIF/XMP removed from the stored original and every size`, async () => {
      const bytes = await makeImage({
        format,
        width: 900,
        height: 600,
        gps: true,
        xmp: true,
        icc: "p3",
        orientation: format === "jpeg" ? 6 : undefined,
      });
      const before = await inspect(bytes);
      expect(before.exif).toBe(true); // the fixture really carries metadata
      expect(before.xmp).toBe(true);

      const res = await upload(
        CLIENT,
        `private.${format === "jpeg" ? "jpg" : format}`,
        bytes,
        mime,
      );
      expect(res.status, res.text).toBe(201);

      const urls = [
        res.json.source_url,
        ...Object.values(res.json.media_details.sizes ?? {}).map(
          (s) => s.source_url,
        ),
      ];
      expect(urls.length).toBeGreaterThan(1);
      for (const url of new Set(urls)) {
        const { status, buf } = await fileAt(url);
        expect(status, url).toBe(200);
        const raw = buf.toString("latin1");
        expect(raw, url).not.toContain("Serial-0042");
        expect(raw, url).not.toContain("Owner Name");
        const m = await inspect(buf);
        expect(m.exif, `${url} EXIF`).toBe(false);
        expect(m.xmp, `${url} XMP`).toBe(false);
        expect(m.iptc, `${url} IPTC`).toBe(false);
        expect(m.icc, `${url} colour profile kept`).toBe(before.icc);
      }

      // Orientation is applied to the pixels, then dropped.
      const original = await inspect((await fileAt(res.json.source_url)).buf);
      expect([undefined, 1]).toContain(original.orientation);
      if (format === "jpeg")
        expect([original.width, original.height]).toEqual([600, 900]);
      else expect([original.width, original.height]).toEqual([900, 600]);

      // Camera details are not republished through the API either.
      const media = await rest(`/wp/v2/media/${res.json.id}`, { user: CLIENT });
      expect(media.json.media_details.image_meta).toBeUndefined();
    });
  }

  test("files that are not JPEG/PNG/WebP photos are rejected", async () => {
    const fake = await upload(
      CLIENT,
      "fake.jpg",
      Buffer.from("not an image at all"),
    );
    expect(fake.status).toBeGreaterThanOrEqual(400);
    const gif = await upload(
      CLIENT,
      "anim.gif",
      await makeImage({ format: "gif" }),
      "image/gif",
    );
    expect(gif.status).toBeGreaterThanOrEqual(400);
    const svg = await upload(
      CLIENT,
      "x.svg",
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ),
      "image/svg+xml",
    );
    expect(svg.status).toBeGreaterThanOrEqual(400);
  });
});

// A PNG that is only a header claiming huge dimensions: a few dozen bytes on
// the wire, gigabytes if decoded (a decompression bomb).
function pngClaiming(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.alloc(8))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const solidJpeg = (width, height) =>
  sharp({
    create: { width, height, channels: 3, background: "#7a6f66" },
  })
    .withExif({ IFD0: { Model: "Serial-0042" } })
    .jpeg({ quality: 80 })
    .toBuffer();

// Runs PHP inside the isolated test stack's WordPress and returns its JSON.
const php = (code) => JSON.parse(wp(["eval", code]));

test.describe("upload hardening", () => {
  test("image content is validated independently of the file name and type check", () => {
    // Simulate a host without PHP fileinfo: WordPress's own check is fooled and
    // reports the name's type, so only the plugin's content check can stop it.
    const result = php(`
      add_filter( 'wp_check_filetype_and_ext', fn() => array( 'ext' => 'jpg', 'type' => 'image/jpeg', 'proper_filename' => false ) );
      $path = get_temp_dir() . 'bog-forged.jpg';
      file_put_contents( $path, "push graphic-context\nviewbox 0 0 8 8\nfill red\nrectangle 0,0 8,8\npop graphic-context\n" );
      $r = bog_sanitize_upload( array( 'name' => 'forged.jpg', 'tmp_name' => $path, 'size' => filesize( $path ), 'type' => 'image/jpeg', 'error' => 0 ) );
      echo wp_json_encode( array( 'error' => $r['error'] ?? null, 'left' => file_exists( $path ) ) );
    `);
    expect(result.error).toMatch(/JPEG, PNG or WebP/);
    expect(result.left, "rejected temp file is removed").toBe(false);
  });

  test("a real PNG with a misleading .jpg name is handled as the PNG it is", async () => {
    // (The WP-CLI container's ImageMagick has no PNG decoder, so use REST.)
    const png = await makeImage({ format: "png", width: 40, height: 30 });
    const res = await upload(CLIENT, "misleading.jpg", png, "image/jpeg");
    expect(res.status, res.text).toBe(201);
    const { buf } = await fileAt(res.json.source_url);
    expect((await inspect(buf)).format).toBe("png"); // never decoded as a JPEG
  });

  test("absurd dimensions are refused before anything is decoded", async () => {
    for (const [w, h] of [
      [40000, 40000], // 1.6 gigapixels
      [20001, 10], // just past the longest edge the site can build
      [14000, 14000], // sensible edges, but 196 megapixels
    ]) {
      const res = await upload(
        CLIENT,
        `bomb-${w}.png`,
        pngClaiming(w, h),
        "image/png",
      );
      expect(res.status, `${w}x${h}`).toBeGreaterThanOrEqual(400);
      expect(res.json?.message, `${w}x${h}`).toMatch(/too large/i);
    }
  });

  test("a large professional photo (60 megapixels) is still accepted and cleaned", async () => {
    test.setTimeout(180_000);
    const res = await upload(
      CLIENT,
      "pro-60mp.jpg",
      await solidJpeg(9504, 6336),
    );
    expect(res.status, res.text).toBe(201);
    // WordPress serves a downsized "-scaled" copy; the untouched original is
    // next to it and is the file that must be clean.
    const { buf } = await fileAt(res.json.source_url.replace("-scaled", ""));
    const m = await inspect(buf);
    expect([m.width, m.height]).toEqual([9504, 6336]);
    expect(m.exif).toBe(false);
    expect(buf.toString("latin1")).not.toContain("Serial-0042");
  });

  // Measured: resizing a 60 MP photo costs ~2 s per size plus ~10 s for the
  // "-scaled" copy, against PHP's 30 s limit. The site only ever uses the
  // cleaned original, so only the sizes the Media Library and editor show are
  // made, and a photo is never duplicated at 2560 px.
  test("only the sizes the admin uses are generated, and no -scaled copy", async () => {
    const res = await upload(CLIENT, "big.jpg", await solidJpeg(3200, 2000));
    expect(res.status, res.text).toBe(201);
    // REST adds a "full" entry for the original file itself; it is not a copy.
    const made = Object.keys(res.json.media_details.sizes).filter(
      (k) => k !== "full",
    );
    expect(made.sort()).toEqual(["large", "medium", "thumbnail"]);
    expect(res.json.source_url).not.toContain("-scaled");
    expect([
      res.json.media_details.width,
      res.json.media_details.height,
    ]).toEqual([3200, 2000]);
    expect(res.json.media_details.original_image).toBeUndefined();
  });

  // The documented design target (BOG_MAX_PIXELS: a 100 MP medium-format body,
  // 11,700 x 8,700). Inside Apache this runs under PHP's default 30 s limit, so
  // a 201 means processing fits; a timeout is a 500.
  test("a 100 MP medium-format photo is processed within PHP's default time limit", async () => {
    test.setTimeout(180_000);
    const res = await upload(
      CLIENT,
      "pro-100mp.jpg",
      await solidJpeg(11700, 8700),
    );
    expect(res.status, res.text.slice(0, 300)).toBe(201);
    const { buf } = await fileAt(res.json.source_url);
    const m = await inspect(buf);
    expect([m.width, m.height]).toEqual([11700, 8700]);
    expect(m.exif).toBe(false);
  });

  test("the time-limit check compares cleaning time x resize factor with PHP's limit", () => {
    const fits = (clean, limit) =>
      php(`echo wp_json_encode( bog_fits_time_limit( ${clean}, ${limit} ) );`);
    expect(fits(1.0, 30)).toBe(true); // 60 MP here: ~1 s cleaning
    expect(fits(4.0, 30)).toBe(true); // 4 s x 7 = 28 s, just fits
    expect(fits(5.0, 30)).toBe(false); // would be killed halfway
    expect(fits(500, 0)).toBe(true); // 0 means PHP has no limit
  });

  test.describe("on a host too slow for the photo", () => {
    // A slow host is simulated by lowering PHP's limit for this stack only.
    const setLimit = (seconds) =>
      php(`
        $f = ABSPATH . '.htaccess';
        $c = preg_replace( '/^php_value max_execution_time.*\\n/m', '', (string) file_get_contents( $f ) );
        ${seconds ? `$c = rtrim( $c ) . "\\nphp_value max_execution_time ${seconds}\\n";` : ""}
        file_put_contents( $f, $c );
        echo wp_json_encode( true );
      `);
    test.afterEach(() => setLimit(0));
    const attachments = () =>
      Number(
        wp([
          "post",
          "list",
          "--post_type=attachment",
          "--post_status=any",
          "--format=count",
        ]),
      );

    test("the upload is refused with a plain message, nothing is left behind, and small photos still work", async () => {
      const big = await solidJpeg(11700, 8700);
      const before = attachments();
      setLimit(6);
      const res = await upload(CLIENT, "too-slow.jpg", big);
      expect(res.status, res.text.slice(0, 200)).toBeGreaterThanOrEqual(400);
      expect(res.json?.message, res.text.slice(0, 200)).toMatch(
        /too large for this server|time limit/i,
      );
      expect(attachments()).toBe(before); // no half-processed photo in the library
      const small = await upload(CLIENT, "still-fine.jpg", await makeImage());
      expect(small.status, small.text.slice(0, 200)).toBe(201);
    });
  });

  test("a damaged photo fails with a message and the site keeps working", async () => {
    const good = await makeImage({ width: 900, height: 600 });
    // Valid PNG header and size, but the pixel data is missing.
    const res = await upload(
      CLIENT,
      "damaged.png",
      pngClaiming(100, 100),
      "image/png",
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.json?.message).toBeTruthy();
    expect((await upload(CLIENT, "after.jpg", good)).status).toBe(201);
  });
});

test.describe("deletion protection", () => {
  const gallery = () => postId("bog_gallery", "graduation");
  const slot = () => postId("bog_slot", "hero");
  /** @type {Record<string, { id: number, url: string }>} */
  const m = {};

  test.beforeAll(async () => {
    for (const name of ["inGallery", "cover", "inSlot", "inDraft", "unused"]) {
      const res = await upload(
        CLIENT,
        `${name}.jpg`,
        await makeImage({ label: name }),
      );
      expect(res.status, res.text).toBe(201);
      await rest(`/wp/v2/media/${res.json.id}`, {
        user: CLIENT,
        method: "POST",
        body: { alt_text: `Alt ${name}` },
      });
      m[name] = { id: res.json.id, url: res.json.source_url };
    }
    const save = await rest(`/wp/v2/bog-galleries/${gallery()}`, {
      user: CLIENT,
      method: "POST",
      body: {
        content: galleryMarkup([m.inGallery]),
        featured_media: m.cover.id,
      },
    });
    expect(save.status, save.text).toBe(200);
    await rest(`/wp/v2/bog-slots/${slot()}`, {
      user: CLIENT,
      method: "POST",
      body: { featured_media: m.inSlot.id },
    });
    const draft = postId("bog_gallery", "lifestyle");
    await rest(`/wp/v2/bog-galleries/${draft}`, {
      user: ADMIN,
      method: "POST",
      body: { status: "draft", content: galleryMarkup([m.inDraft]) },
    });
  });

  test.afterAll(async () => {
    await rest(`/wp/v2/bog-galleries/${gallery()}`, {
      user: ADMIN,
      method: "POST",
      body: { content: "", featured_media: 0 },
    });
    await rest(`/wp/v2/bog-slots/${slot()}`, {
      user: ADMIN,
      method: "POST",
      body: { featured_media: 0 },
    });
    await rest(`/wp/v2/bog-galleries/${postId("bog_gallery", "lifestyle")}`, {
      user: ADMIN,
      method: "POST",
      body: { status: "publish", content: "" },
    });
  });

  test("photos in a gallery, cover, page photo or draft cannot be deleted by anyone", async () => {
    for (const name of ["inGallery", "cover", "inSlot", "inDraft"]) {
      for (const user of [CLIENT, ADMIN]) {
        const res = await rest(`/wp/v2/media/${m[name].id}?force=true`, {
          user,
          method: "DELETE",
        });
        expect(res.status, `${user} deleting ${name}`).toBe(403);
      }
      // A path that skips capability checks entirely (WP-CLI) is refused too.
      expect(
        wp(["post", "delete", String(m[name].id), "--force"], { check: false }),
      ).toBeNull();
      expect((await fetch(m[name].url)).status, `${name} file kept`).toBe(200);
    }
  });

  test("removing a photo from the gallery keeps it; then it can be deleted", async () => {
    const save = await rest(`/wp/v2/bog-galleries/${gallery()}`, {
      user: CLIENT,
      method: "POST",
      body: { content: galleryMarkup([]) },
    });
    expect(save.status).toBe(200);
    expect((await fetch(m.inGallery.url)).status).toBe(200);
    const del = await rest(`/wp/v2/media/${m.inGallery.id}?force=true`, {
      user: CLIENT,
      method: "DELETE",
    });
    expect(del.status, del.text).toBe(200);
    expect((await fetch(m.inGallery.url)).status).toBe(404);
  });

  test("unused photos can be deleted by the Photo Manager", async () => {
    const del = await rest(`/wp/v2/media/${m.unused.id}?force=true`, {
      user: CLIENT,
      method: "DELETE",
    });
    expect(del.status, del.text).toBe(200);
  });

  test("the Media Library shows where a photo is used and hides Delete for it", async ({
    page,
  }) => {
    await page.goto(`${WP}/wp-login.php`);
    await page.getByLabel("Username or Email Address").fill(CLIENT);
    await page
      .getByLabel("Password", { exact: true })
      .fill(env.WP_CLIENT_PASSWORD);
    await page.getByRole("button", { name: "Log In" }).click();
    await page.waitForURL(/wp-admin/);
    // WordPress renders it as <a role="button" aria-label="Delete “…” permanently">.
    const deleteLink = ".row-actions .delete a";
    const spare = await upload(CLIENT, "spare.jpg", await makeImage());
    await page.goto(`${WP}/wp-admin/upload.php?mode=list`);
    // Positive control: an unused photo does offer Delete.
    const unused = page.locator(`#post-${spare.json.id}`);
    await expect(unused).toContainText("Not used");
    await expect(unused.locator(deleteLink)).toHaveCount(1);
    const row = page.locator(`#post-${m.cover.id}`);
    await expect(row).toContainText("Graduation");
    await expect(row.locator(deleteLink)).toHaveCount(0);
  });
});

test.describe("public exposure", () => {
  test("anonymous visitors cannot list media or users", async () => {
    for (const path of [
      "/wp/v2/media",
      "/wp/v2/users",
      "/wp/v2/users/1",
      "/wp/v2/comments",
      "/wp/v2/USERS", // WordPress matches routes case-insensitively
      "/wp/v2/Media",
    ]) {
      expect((await rest(path)).status, path).toBe(401);
    }
  });

  test("the WordPress front end, feeds and sitemaps are not served", async () => {
    for (const path of [
      "/",
      "/?author=1",
      "/feed/",
      "/wp-sitemap.xml",
      "/?p=1",
    ]) {
      const res = await fetch(`${WP}${path}`, { redirect: "manual" });
      expect(res.status, path).toBe(404);
      expect(res.headers.get("x-robots-tag") ?? "", path).toContain("noindex");
    }
  });

  test("the uploads folder cannot be browsed", async () => {
    const up = await upload(CLIENT, "listing.jpg", await makeImage());
    const folder = up.json.source_url.replace(/[^/]+$/, "");
    for (const dir of [`${WP}/wp-content/uploads/`, folder]) {
      const res = await fetch(dir);
      expect(res.status, dir || "uploads root").toBe(403);
    }
  });

  test("XML-RPC is disabled", async () => {
    const body = `<?xml version="1.0"?><methodCall><methodName>wp.getUsersBlogs</methodName><params><param><value>${ADMIN}</value></param><param><value>${env.WP_ADMIN_PASSWORD}</value></param></params></methodCall>`;
    const res = await fetch(`${WP}/xmlrpc.php`, { method: "POST", body });
    expect(await res.text()).not.toContain("blogName");
  });
});
