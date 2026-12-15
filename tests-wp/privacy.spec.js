// @ts-check
// Real WordPress: uploaded files are sanitized before they are public, photos
// in use cannot be deleted by any route, and only public content is exposed.
import { test, expect } from "@playwright/test";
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
