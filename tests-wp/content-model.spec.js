// @ts-check
// Real WordPress: content model, public API and the Photo Manager role.
import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { makeImage } from "../tests/fixtures/images.js";
import {
  ADMIN,
  CLIENT,
  WP,
  galleryMarkup,
  postId,
  rest,
  upload,
  wp,
} from "./helpers.js";

const GALLERIES = [
  "portraits",
  "couples",
  "lifestyle",
  "graduation",
  "creative",
  "events",
];
const SLOTS = ["hero", "about", "portrait-service", "commercial-service"];

test.describe("content model", () => {
  test("six published portfolio galleries are readable anonymously", async () => {
    const res = await rest("/wp/v2/bog-galleries?per_page=100");
    expect(res.status).toBe(200);
    const slugs = res.json.map((g) => g.slug).sort();
    expect(slugs).toEqual([...GALLERIES].sort());
    for (const g of res.json) {
      expect(g.status).toBe("publish");
      expect(Array.isArray(g.bog_photos)).toBe(true);
      expect(g).toHaveProperty("bog_cover");
    }
  });

  test("galleries show their name in the editor and cannot be renamed", async () => {
    const id = postId("bog_gallery", "couples");
    const before = await rest(`/wp/v2/bog-galleries/${id}?context=edit`, {
      user: CLIENT,
    });
    expect(before.json.title?.raw).toBe("Couples");
    const save = await rest(`/wp/v2/bog-galleries/${id}`, {
      user: CLIENT,
      method: "POST",
      body: { title: "Renamed", slug: "renamed" },
    });
    expect(save.status, save.text).toBe(200);
    expect(save.json.title.raw).toBe("Couples");
    expect(save.json.slug).toBe("couples"); // the site finds galleries by slug
  });

  test("an emptied gallery still opens with a Gallery block ready for photos", async () => {
    const id = postId("bog_gallery", "events");
    await rest(`/wp/v2/bog-galleries/${id}`, {
      user: ADMIN,
      method: "POST",
      body: { content: "" },
    });
    const res = await rest(`/wp/v2/bog-galleries/${id}?context=edit`, {
      user: CLIENT,
    });
    expect(res.json.content.raw).toContain("<!-- wp:gallery");
  });

  test("four page-photo slots are readable anonymously", async () => {
    const res = await rest("/wp/v2/bog-slots?per_page=100");
    expect(res.status).toBe(200);
    expect(res.json.map((s) => s.slug).sort()).toEqual([...SLOTS].sort());
    for (const s of res.json) expect(s).toHaveProperty("bog_photo");
  });

  test("galleries and slots cannot be created or deleted, even by an admin", async () => {
    for (const user of [ADMIN, CLIENT]) {
      for (const type of ["bog-galleries", "bog-slots"]) {
        const created = await rest(`/wp/v2/${type}`, {
          user,
          method: "POST",
          body: { title: "Extra", status: "publish" },
        });
        expect(created.status, `${user} create ${type}`).toBe(403);
      }
      const id = postId("bog_gallery", "events");
      const deleted = await rest(`/wp/v2/bog-galleries/${id}?force=true`, {
        user,
        method: "DELETE",
      });
      expect(deleted.status, `${user} delete gallery`).toBe(403);
    }
  });

  test("draft galleries are excluded from the public API", async () => {
    const id = postId("bog_gallery", "events");
    wp(["post", "update", String(id), "--post_status=draft"]);
    try {
      const res = await rest("/wp/v2/bog-galleries?per_page=100");
      expect(res.json.map((g) => g.slug)).not.toContain("events");
      const direct = await rest(`/wp/v2/bog-galleries/${id}`);
      expect(direct.status).toBe(401);
    } finally {
      wp(["post", "update", String(id), "--post_status=publish"]);
    }
  });
});

test.describe("gallery API", () => {
  /** @type {{ id: number, url: string, bytes: Buffer }[]} */
  const media = [];
  const galleryId = () => postId("bog_gallery", "couples");

  test.beforeAll(async () => {
    for (const [i, tone] of ["#555555", "#888888", "#aaaaaa"].entries()) {
      const bytes = await makeImage({ label: `ORDER ${i}`, tone });
      const res = await upload(CLIENT, `order-${i}.jpg`, bytes);
      expect(res.status, res.text).toBe(201);
      const alt = await rest(`/wp/v2/media/${res.json.id}`, {
        user: CLIENT,
        method: "POST",
        body: { alt_text: `Library alt ${i}`, caption: `Library caption ${i}` },
      });
      expect(alt.status, alt.text).toBe(200);
      media.push({ id: res.json.id, url: res.json.source_url, bytes });
    }
  });

  test.afterAll(async () => {
    await rest(`/wp/v2/bog-galleries/${galleryId()}`, {
      user: ADMIN,
      method: "POST",
      body: { content: "", featured_media: 0 },
    });
  });

  test("the Photo Manager orders photos, overrides alt/caption and picks a cover", async () => {
    const [a, b, c] = media;
    const save = await rest(`/wp/v2/bog-galleries/${galleryId()}`, {
      user: CLIENT,
      method: "POST",
      body: {
        content: galleryMarkup([
          {
            id: c.id,
            url: c.url,
            alt: "Block alt C",
            caption: "Block <em>caption</em> C",
          },
          { id: a.id, url: a.url, alt: "" },
          { id: b.id, url: b.url, alt: "Block alt B" },
        ]),
        featured_media: b.id,
      },
    });
    expect(save.status, save.text).toBe(200);

    const res = await rest("/wp/v2/bog-galleries?slug=couples");
    const g = res.json[0];
    expect(g.bog_photos.map((p) => p.id)).toEqual([c.id, a.id, b.id]);
    expect(g.bog_photos.map((p) => p.alt)).toEqual([
      "Block alt C",
      "Library alt 0",
      "Block alt B",
    ]);
    expect(g.bog_photos[0].caption).toBe("Block caption C");
    expect(g.bog_photos[1].caption).toBe("Library caption 0");
    expect(g.bog_cover.id).toBe(b.id);

    const p = g.bog_photos[1];
    expect(new URL(p.src).origin).toBe(WP);
    expect(p).toMatchObject({ mime: "image/jpeg", width: 600, height: 400 });
    const file = Buffer.from(await (await fetch(p.src)).arrayBuffer());
    expect(p.sha256).toBe(createHash("sha256").update(file).digest("hex"));
  });

  test("publishing a gallery photo without any alt text is refused", async () => {
    const bytes = await makeImage({ label: "NO ALT" });
    const up = await upload(CLIENT, "no-alt.jpg", bytes);
    const res = await rest(`/wp/v2/bog-galleries/${galleryId()}`, {
      user: CLIENT,
      method: "POST",
      body: {
        content: galleryMarkup([{ id: up.json.id, url: up.json.source_url }]),
      },
    });
    expect(res.status).toBe(400);
    expect(res.json.code).toBe("bog_missing_alt");
    expect(res.json.message).toMatch(/alt text/i);
    expect(res.json.message).toContain("no-alt");
  });

  test("slot photos are exposed on the slot", async () => {
    const [a] = media;
    const id = postId("bog_slot", "about");
    const save = await rest(`/wp/v2/bog-slots/${id}`, {
      user: CLIENT,
      method: "POST",
      body: { featured_media: a.id },
    });
    expect(save.status, save.text).toBe(200);
    const res = await rest("/wp/v2/bog-slots?slug=about");
    expect(res.json[0].bog_photo).toMatchObject({
      id: a.id,
      alt: "Library alt 0",
    });
    await rest(`/wp/v2/bog-slots/${id}`, {
      user: ADMIN,
      method: "POST",
      body: { featured_media: 0 },
    });
  });
});

test.describe("Photo Manager role", () => {
  test("has only the capabilities it needs", () => {
    const caps = wp(["user", "list-caps", CLIENT]).split(/\s+/);
    for (const cap of [
      "read",
      "upload_files",
      "edit_bog_sections",
      "publish_bog_sections",
    ]) {
      expect(caps, cap).toContain(cap);
    }
    for (const cap of [
      "install_plugins",
      "activate_plugins",
      "edit_plugins",
      "edit_themes",
      "switch_themes",
      "update_core",
      "manage_options",
      "list_users",
      "create_users",
      "promote_users",
      "edit_posts",
      "edit_pages",
      "delete_bog_sections",
      "unfiltered_html",
      "import",
      "export",
    ]) {
      expect(caps, cap).not.toContain(cap);
    }
  });

  test("server refuses everything outside photo management", async () => {
    const attempts = [
      ["/wp/v2/posts", "POST", { title: "x" }],
      ["/wp/v2/pages", "POST", { title: "x" }],
      [
        "/wp/v2/users",
        "POST",
        { username: "x", email: "x@example.test", password: "x" },
      ],
      ["/wp/v2/settings", "POST", { title: "hacked" }],
      ["/wp/v2/plugins", "GET", undefined],
      ["/wp/v2/themes", "GET", undefined],
      ["/wp/v2/users?context=edit", "GET", undefined],
    ];
    for (const [path, method, body] of attempts) {
      const res = await rest(path, { user: CLIENT, method, body });
      expect([401, 403], `${method} ${path}`).toContain(res.status);
    }
  });

  test("cannot open admin screens for plugins, themes, users or settings", async ({
    page,
  }) => {
    await page.goto(`${WP}/wp-login.php`);
    await page.getByLabel("Username or Email Address").fill(CLIENT);
    await page
      .getByLabel("Password", { exact: true })
      .fill((await import("./helpers.js")).env.WP_CLIENT_PASSWORD);
    await page.getByRole("button", { name: "Log In" }).click();
    await page.waitForURL(/wp-admin/);
    for (const screen of [
      "plugins.php",
      "themes.php",
      "users.php",
      "options-general.php",
      "edit.php",
      "tools.php",
    ]) {
      const res = await page.goto(`${WP}/wp-admin/${screen}`);
      expect(res?.status(), screen).toBe(403);
    }
    const menu = page.locator("#adminmenu");
    await page.goto(`${WP}/wp-admin/`);
    await expect(
      menu.getByRole("link", { name: "Portfolio galleries" }),
    ).toBeVisible();
    await expect(menu.getByRole("link", { name: "Page photos" })).toBeVisible();
    await expect(
      menu.getByRole("link", { name: "Media", exact: true }),
    ).toBeVisible();
    await expect(
      menu.getByRole("link", { name: "Posts", exact: true }),
    ).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Plugins" })).toHaveCount(0);
  });
});
