// @ts-check
// Real WordPress: account-takeover surface (application passwords) and
// anonymous information exposure (oEmbed, author details).
import { test, expect } from "@playwright/test";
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

const php = (/** @type {string} */ code) => JSON.parse(wp(["eval", code]));

test.describe("application passwords", () => {
  test("are off unless a local environment explicitly opts in", () => {
    const table = php(`
      echo wp_json_encode( array(
        'production_flag'  => bog_app_passwords_allowed( 'production', true ),
        'staging_flag'     => bog_app_passwords_allowed( 'staging', true ),
        'development_flag' => bog_app_passwords_allowed( 'development', true ),
        'local_noflag'     => bog_app_passwords_allowed( 'local', false ),
        'local_flag'       => bog_app_passwords_allowed( 'local', true ),
        'production_none'  => bog_app_passwords_allowed( 'production', false ),
      ) );
    `);
    expect(table).toEqual({
      production_flag: false,
      staging_flag: false,
      development_flag: false,
      local_noflag: false,
      local_flag: true,
      production_none: false,
    });
  });

  test("the filter is wired, and authenticated REST still works on this stack", async () => {
    expect(
      php(
        "echo wp_json_encode( has_filter( 'wp_is_application_passwords_available', 'bog_filter_app_passwords' ) !== false );",
      ),
    ).toBe(true);
    // The integration stack opts in (scripts/wp.mjs setup), as its login helper needs.
    expect((await rest("/wp/v2/users/me", { user: CLIENT })).status).toBe(200);
  });
});

test.describe("anonymous exposure", () => {
  test("oEmbed does not reveal who owns the site", async () => {
    for (const target of [`${WP}/?p=1`, `${WP}/?page_id=2`]) {
      const res = await rest(
        `/oembed/1.0/embed?url=${encodeURIComponent(target)}`,
      );
      expect(res.status, target).toBe(401);
      expect(res.json?.code, target).toBe("rest_forbidden");
      expect(res.text, target).not.toContain(ADMIN);
      expect(res.text, target).not.toContain("author_name");
    }
  });

  test("no public route leaks account names, and the build's routes still work", async () => {
    for (const path of [
      "/",
      "/wp/v2",
      "/wp/v2/posts",
      "/wp/v2/pages",
      "/wp/v2/bog-galleries",
      "/wp/v2/bog-slots",
    ]) {
      const res = await rest(path);
      for (const user of [ADMIN, CLIENT]) {
        expect(res.text, `${path} ${user}`).not.toMatch(
          new RegExp(`"(name|slug|author_name)":"${user}"|/author/${user}`),
        );
      }
    }
    for (const path of [
      "/wp/v2/bog-galleries?_fields=id,slug,status,bog_photos,bog_cover",
      "/wp/v2/bog-slots?_fields=id,slug,status,bog_photo",
    ]) {
      const res = await rest(path);
      expect(res.status, path).toBe(200);
      expect(Array.isArray(res.json), path).toBe(true);
    }
  });
});

test.describe("anonymous REST allow-list", () => {
  test("only the two routes the build reads answer without a login", async () => {
    for (const path of [
      "/",
      "/wp/v2",
      "/wp/v2/posts",
      "/wp/v2/posts/1",
      "/wp/v2/pages",
      "/wp/v2/types",
      "/wp/v2/taxonomies",
      "/wp/v2/statuses",
      "/wp/v2/categories",
      "/wp/v2/tags",
      "/wp/v2/blocks",
      "/wp/v2/settings",
      "/wp/v2/themes",
      "/batch/v1",
    ]) {
      const res = await rest(path);
      expect(res.status, path).toBe(401);
      expect(res.json?.code, path).toBe("rest_forbidden");
    }
    for (const path of ["/wp/v2/bog-galleries", "/wp/v2/bog-slots"]) {
      expect((await rest(path)).status, path).toBe(200);
    }
    const id = postId("bog_gallery", "events");
    expect((await rest("/wp/v2/bog-galleries/" + id)).status).toBe(200);
  });

  test("a preflight (OPTIONS) request does not reveal other routes either", async () => {
    for (const path of ["/wp/v2/users", "/wp/v2/posts", "/wp/v2/settings"]) {
      const res = await rest(path, { method: "OPTIONS" });
      expect(res.status, path).toBe(401);
      expect(res.text, path).not.toContain('"endpoints"');
    }
  });

  test("a logged-in Photo Manager keeps the routes the dashboard needs", async () => {
    for (const path of ["/wp/v2/types", "/wp/v2/users/me", "/"]) {
      expect((await rest(path, { user: CLIENT })).status, path).toBe(200);
    }
  });
});

test.describe("password-protected galleries", () => {
  test("are served to the build with no photos, so they are never published", async () => {
    const bytes = await makeImage({ label: "PRIVATE" });
    const up = await upload(CLIENT, "protected.jpg", bytes);
    expect(up.status, up.text).toBe(201);
    await rest("/wp/v2/media/" + up.json.id, {
      user: CLIENT,
      method: "POST",
      body: { alt_text: "Protected photo" },
    });
    const id = postId("bog_gallery", "events");
    const save = await rest("/wp/v2/bog-galleries/" + id, {
      user: CLIENT,
      method: "POST",
      body: {
        content: galleryMarkup([
          { id: up.json.id, url: up.json.source_url, alt: "Protected photo" },
        ]),
        featured_media: up.json.id,
      },
    });
    expect(save.status, save.text).toBe(200);
    try {
      let g = (await rest("/wp/v2/bog-galleries?slug=events")).json[0];
      expect(g.bog_photos).toHaveLength(1);
      expect(g.bog_cover?.id).toBe(up.json.id);

      wp(["post", "update", String(id), "--post_password=secret"]);
      g = (await rest("/wp/v2/bog-galleries?slug=events")).json[0];
      expect(g.bog_photos).toEqual([]);
      expect(g.bog_cover).toBeNull();
    } finally {
      wp(["post", "update", String(id), "--post_password="]);
      await rest("/wp/v2/bog-galleries/" + id, {
        user: ADMIN,
        method: "POST",
        body: { content: "", featured_media: 0 },
      });
    }
  });
});

test.describe("PHP in the uploads folder", () => {
  test("is never executed, even if a file gets there", async () => {
    const up = await upload(CLIENT, "php-probe.jpg", await makeImage());
    expect(up.status, up.text).toBe(201);
    const dir = php('echo json_encode( wp_upload_dir()["path"] );');
    const file = dir + "/bog-probe.php";
    wp([
      "eval",
      "file_put_contents( " +
        JSON.stringify(file) +
        ', "<?php echo \\"EXECUTED\\";" );',
    ]);
    try {
      const url = new URL(up.json.source_url);
      const probe =
        url.origin + url.pathname.replace(/[^/]+$/, "bog-probe.php");
      const res = await fetch(probe);
      expect(await res.text()).not.toContain("EXECUTED");
      expect(res.status).toBe(403);
    } finally {
      wp(["eval", "@unlink( " + JSON.stringify(file) + " );"]);
    }
  });
});
