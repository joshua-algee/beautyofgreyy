// @ts-check
// Automatic publishing (docs/publishing.md) on real WordPress and MySQL, with a
// MOCKED GitHub: nothing here can reach api.github.com. The plugin records that
// the public website changed; the publisher (its own container, the only holder
// of the token) turns that into one deployment and reports what GitHub said.
// The publisher runs one step at a time (`--once`), each in a new process, so
// every test also shows that its state survives a restart.
import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { STACKS } from "../scripts/wp.mjs";
import { makeImage } from "../tests/fixtures/images.js";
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

test.describe.configure({ mode: "serial" });

const TOKEN = "test-token-abcdefghijklmnop";
const RUNNER = "bog-publisher-test";
const DB = `${STACKS.test.project}-db-1`;
const STATUS = "/bog/v1/publishing";

const docker = (/** @type {string[]} */ args, input = "") =>
  execFileSync("docker", args, {
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  }).trim();

const sql = (/** @type {string} */ query) =>
  docker(
    [
      "exec",
      "-i",
      DB,
      "sh",
      "-c",
      'MYSQL_PWD="$MYSQL_PASSWORD" mysql -uwordpress --raw -N wordpress',
    ],
    query,
  );
const option = (/** @type {string} */ name) => {
  const raw = sql(
    `SELECT option_value FROM wp_options WHERE option_name = '${name}'`,
  );
  return raw ? JSON.parse(raw) : null;
};
const change = () => option("bog_publish_change");
const status = () => option("bog_publish_status");
/** Sets one field of a stored record, e.g. to let time pass. */
const patch = (name, field, value) =>
  sql(
    `UPDATE wp_options SET option_value = JSON_SET(option_value, '$.${field}', ${value}) WHERE option_name = '${name}'`,
  );
const letDebouncePass = () =>
  patch("bog_publish_change", "at", "UNIX_TIMESTAMP() - 61");
const letBackoffPass = () => patch("bog_publish_status", "next_at", "0");

/** What the mocked GitHub answers, and what it was asked. */
const github = {
  /** @type {{ method: string, url: string, headers: any, body: any }[]} */
  requests: [],
  dispatch: () => ({ status: 200, body: {}, headers: {} }),
  run: { status: "in_progress", conclusion: null },
  /** @type {{ name: string, conclusion: string }[]} */
  jobs: [],
  port: 0,
  reset() {
    this.requests = [];
    this.run = { status: "in_progress", conclusion: null };
    this.jobs = [
      { name: "build", conclusion: "failure" },
      { name: "deploy", conclusion: "skipped" },
    ];
    let id = 1000;
    this.dispatch = () => ({
      status: 200,
      body: { workflow_run_id: ++id },
      headers: {},
    });
  },
  dispatches() {
    return this.requests.filter((r) => r.method === "POST");
  },
};
/** @type {http.Server} */
let server;

/** One step of the publisher. Returns everything it printed. */
function tick(extra = {}, args = ["--once"]) {
  const vars = {
    BOG_PUBLISH_ENABLED: "true",
    BOG_PUBLISH_TEST_API: `http://host.docker.internal:${github.port}`,
    ...extra,
  };
  return new Promise((resolve, reject) => {
    // Async: the mock server lives in this process.
    import("node:child_process").then(({ execFile }) =>
      execFile(
        "docker",
        [
          "exec",
          ...Object.entries(vars).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
          RUNNER,
          "sh",
          "-c",
          `php /opt/bog/publisher.php ${args.join(" ")} 2>&1`,
        ],
        (err, stdout) => (err ? reject(new Error(stdout)) : resolve(stdout)),
      ),
    );
  });
}

/** @type {{ id: number, url: string }[]} */
const photos = [];
const couples = () => postId("bog_gallery", "couples");
let galleryId = 0;
let otherId = 0;
let slotId = 0;

const save = async (path, body, user = CLIENT) => {
  const res = await rest(path, { user, method: "POST", body });
  expect(res.status, res.text).toBeLessThan(300);
  return res;
};
const setGallery = (indexes, extra = {}, id = galleryId) =>
  save(`/wp/v2/bog-galleries/${id}`, {
    content: galleryMarkup(
      indexes.map((i) => ({ ...photos[i], alt: `Photo ${i}` })),
    ),
    ...extra,
  });
let n = 0;
/** A change that really affects the site, already past the debounce. */
async function contentChange() {
  await setGallery([0, 1], { title: "x" });
  await save(`/wp/v2/media/${photos[2].id}`, { alt_text: `Hero ${++n}` });
  await save(`/wp/v2/bog-slots/${slotId}`, { featured_media: photos[2].id });
  letDebouncePass();
  return change().id;
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  github.reset();
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      github.requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body: raw ? JSON.parse(raw) : null,
      });
      const answer =
        req.method === "POST"
          ? github.dispatch()
          : {
              status: 200,
              body: req.url?.includes("/jobs")
                ? { jobs: github.jobs }
                : github.run,
              headers: {},
            };
      res.writeHead(answer.status, {
        "Content-Type": "application/json",
        ...answer.headers,
      });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise((r) => server.listen(0, () => r(undefined)));
  github.port = /** @type {any} */ (server.address()).port;

  const dir = join(import.meta.dirname, "..", ".cache", "wp-test");
  mkdirSync(dir, { recursive: true });
  const tokenFile = join(dir, "github-token");
  writeFileSync(tokenFile, `${TOKEN}\n`);
  try {
    docker(["rm", "-f", RUNNER]);
  } catch {
    // none left over
  }
  const root = join(import.meta.dirname, "..", "wordpress");
  execFileSync(
    "docker",
    [
      "compose",
      "-p",
      STACKS.test.project,
      "-f",
      join(root, "compose.yaml"),
      "-f",
      join(root, "compose.publish.yaml"),
      "run",
      "-d",
      "--no-deps",
      "--name",
      RUNNER,
      "--entrypoint",
      "sleep",
      "publisher",
      "infinity",
    ],
    {
      env: { ...process.env, ...env, BOG_PUBLISH_TOKEN_FILE: tokenFile },
      stdio: "pipe",
    },
  );

  for (let i = 0; i < 4; i++) {
    const up = await upload(
      CLIENT,
      `publish-${i}.jpg`,
      await makeImage({ label: `P${i}` }),
    );
    expect(up.status, up.text).toBe(201);
    photos.push({ id: up.json.id, url: up.json.source_url });
  }
  galleryId = couples();
  otherId = postId("bog_gallery", "events");
  slotId = postId("bog_slot", "hero");
  await setGallery([0, 1]);
  // Other specs leave photos in this one.
  await setGallery([], { featured_media: 0, status: "publish" }, otherId);
});

test.beforeEach(() => {
  github.reset();
  sql("DELETE FROM wp_options WHERE option_name = 'bog_publish_status'");
});

test.afterAll(async () => {
  server?.close();
  docker(["rm", "-f", RUNNER]);
  for (const id of [galleryId, otherId])
    await rest(`/wp/v2/bog-galleries/${id}`, {
      user: ADMIN,
      method: "POST",
      body: { content: "", featured_media: 0, status: "publish" },
    });
  await rest(`/wp/v2/bog-slots/${slotId}`, {
    user: ADMIN,
    method: "POST",
    body: { featured_media: 0 },
  });
});

test.describe("noticing a change", () => {
  test("everything that alters the public website is recorded", async () => {
    let last = change().id;
    const changed = async (what, action) => {
      await action();
      const now = change().id;
      expect(now, what).not.toBe(last);
      last = now;
    };
    const gallery = `/wp/v2/bog-galleries/${galleryId}`;
    await changed("add a photo", () => setGallery([0, 1, 2]));
    await changed("reorder", () => setGallery([2, 0, 1]));
    await changed("replace", () => setGallery([3, 0, 1]));
    await changed("remove", () => setGallery([3, 0]));
    await changed("cover", () =>
      save(gallery, { featured_media: photos[1].id }),
    );
    await changed("alt text and caption in the gallery", () =>
      save(gallery, {
        content: galleryMarkup([{ ...photos[3], alt: "New", caption: "Hi" }]),
      }),
    );
    await changed("page photo", () =>
      save(`/wp/v2/bog-slots/${slotId}`, { featured_media: photos[2].id }),
    );
    await changed("alt text of a used photo in the Media Library", () =>
      save(`/wp/v2/media/${photos[2].id}`, { alt_text: "Described" }),
    );
    await changed("unpublish", () => save(gallery, { status: "draft" }));
    await changed("publish", () => save(gallery, { status: "publish" }));
    await changed("password", () => save(gallery, { password: "x" }));
    await changed("no password", () => save(gallery, { password: "" }));
    expect(change().environment).toBe("local");
  });

  test("nothing else is", async () => {
    await setGallery([0, 1]);
    const last = change().id;
    const same = async (what, action) => {
      await action();
      expect(change().id, what).toBe(last);
    };
    const markup = (alt) => galleryMarkup([{ ...photos[0], alt }]);
    await same("saving without a change", () => setGallery([0, 1]));
    await same("autosave", () =>
      save(`/wp/v2/bog-galleries/${galleryId}/autosaves`, {
        content: markup("Not saved yet"),
      }),
    );
    await same("draft gallery", async () => {
      // An empty published gallery is not on the site, nor is a draft.
      await save(`/wp/v2/bog-galleries/${otherId}`, { status: "draft" });
      await save(`/wp/v2/bog-galleries/${otherId}`, { content: markup("D") });
      await save(`/wp/v2/bog-galleries/${otherId}`, { content: "" });
      await save(`/wp/v2/bog-galleries/${otherId}`, { status: "publish" });
    });
    await same("unused photo", async () => {
      const up = await upload(CLIENT, "unused.jpg", await makeImage());
      await save(`/wp/v2/media/${up.json.id}`, { alt_text: "Unused" });
      await rest(`/wp/v2/media/${up.json.id}?force=true`, {
        user: CLIENT,
        method: "DELETE",
      });
    });
    await same("WordPress settings", async () =>
      wp(["option", "update", "blogdescription", `Test ${Date.now()}`]),
    );
    await same("the site build reading content", async () => {
      sql("DELETE FROM wp_postmeta WHERE meta_key = '_bog_file_info'");
      await rest("/wp/v2/bog-galleries");
      await rest("/wp/v2/bog-slots");
    });
    await same("plugin setup", async () => wp(["bog", "install"]));
  });

  test("simultaneous saves are all accounted for", async () => {
    await Promise.all([
      setGallery([1, 2]),
      setGallery([3], {}, otherId),
      save(`/wp/v2/bog-slots/${slotId}`, { featured_media: photos[0].id }),
    ]);
    // The record describes the content as it is after the last save, so a later
    // unchanged save is quiet and a later change is seen.
    const { id, hash } = change();
    expect(wp(["eval", "echo bog_publish_fingerprint();"])).toBe(hash);
    await setGallery([1, 2]);
    expect(change().id).toBe(id);
  });
});

test.describe("publishing a change", () => {
  test("waits for 60 quiet seconds, sends one request, and only GitHub's success counts", async () => {
    await contentChange();
    await setGallery([0]);
    await setGallery([0, 2]);
    const { id } = change();
    await tick();
    expect(github.requests, "still within the debounce").toEqual([]);
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("scheduled");

    letDebouncePass();
    await tick();
    expect(github.requests).toHaveLength(1);
    const [sent] = github.requests;
    expect(sent.url).toBe(
      "/repos/joshua-algee/beautyofgreyy/actions/workflows/deploy.yml/dispatches",
    );
    expect(sent.body).toEqual({ ref: "main", inputs: { content_update: id } });
    expect(sent.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("requested");

    // Still running: no second request, no premature success.
    await tick();
    expect(github.dispatches()).toHaveLength(1);
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("requested");

    github.run = { status: "completed", conclusion: "success" };
    await tick();
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("live");
    await tick();
    expect(github.dispatches()).toHaveLength(1);
  });

  test("a configured debounce is respected and a bad one refused", async () => {
    await contentChange();
    await tick({ BOG_PUBLISH_DEBOUNCE_SECONDS: "300" });
    expect(github.requests).toEqual([]);
    await expect(
      tick({ BOG_PUBLISH_DEBOUNCE_SECONDS: "soon" }),
    ).rejects.toThrow(/BOG_PUBLISH_DEBOUNCE_SECONDS/);
  });

  test("a change made during a deployment gets its own afterwards", async () => {
    const first = await contentChange();
    await tick();
    const second = await contentChange();
    await tick();
    expect(github.dispatches(), "one at a time").toHaveLength(1);
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("scheduled");
    github.run = { status: "completed", conclusion: "success" };
    await tick();
    expect(
      github.dispatches().map((r) => r.body.inputs.content_update),
    ).toEqual([first, second]);
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("requested");
  });

  test("a stop in the middle of sending sends again rather than losing it", async () => {
    const id = await contentChange();
    await tick();
    patch("bog_publish_status", "phase", "'sending'");
    await tick();
    expect(
      github.dispatches().map((r) => r.body.inputs.content_update),
    ).toEqual([id, id]);
  });
});

test.describe("when something fails", () => {
  test("a failed build is retried once, then reported; a new change starts afresh", async () => {
    await contentChange();
    await tick();
    github.run = { status: "completed", conclusion: "failure" };
    await tick();
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("retrying");
    await tick();
    expect(github.dispatches(), "waits first").toHaveLength(1);
    letBackoffPass();
    await tick();
    expect(github.dispatches()).toHaveLength(2);
    await tick();
    expect((await rest(STATUS, { user: CLIENT })).json).toMatchObject({
      state: "failed",
      retry: true,
    });
    letBackoffPass();
    await tick();
    expect(github.dispatches(), "bounded").toHaveLength(2);

    await contentChange();
    await tick();
    expect(github.dispatches()).toHaveLength(3);
  });

  test("a run replaced by a newer one is asked for again, and is not a failure", async () => {
    await contentChange();
    await tick();
    github.run = { status: "completed", conclusion: "cancelled" };
    for (let i = 1; i <= 3; i++) {
      await tick();
      expect(status()).toMatchObject({ phase: "retrying", runs: 0 });
      letBackoffPass();
      await tick();
      expect(github.dispatches()).toHaveLength(1 + i);
    }
    // Not for ever, in case every run is cancelled for some other reason.
    for (let i = 0; i < 4; i++) {
      await tick();
      letBackoffPass();
    }
    expect(status().phase).toBe("failed");
  });

  test("a run that deployed but failed its last check still counts as live", async () => {
    await contentChange();
    await tick();
    github.run = { status: "completed", conclusion: "failure" };
    github.jobs = [
      { name: "deploy", conclusion: "success" },
      { name: "smoke", conclusion: "failure" },
    ];
    await tick();
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("live");
    const admin = await rest(STATUS, { user: ADMIN });
    expect(admin.json.detail).toContain("after");
    await tick();
    expect(github.dispatches()).toHaveLength(1);
  });

  test("a damaged status record cannot stop publishing", async () => {
    await contentChange();
    const future = Math.floor(Date.now() / 1000) + 1e8;
    for (const bad of [
      "not json",
      '{"requested_at":[],"runs":"x","id":{"a":1},"phase":"requested\\nforged"}',
      `{"enabled":true,"phase":"retrying","id":"${change().id}","next_at":${future},"checked_at":${future}}`,
      `{"enabled":true,"phase":"requested","run_id":5,"requested_at":${future}}`,
    ]) {
      github.reset();
      sql(
        `REPLACE INTO wp_options (option_name, option_value, autoload) VALUES ('bog_publish_status', '${bad}', 'off')`,
      );
      const out = await tick();
      expect(out, bad).not.toContain("forged");
      await tick();
      letBackoffPass();
      await tick();
      expect(github.dispatches().length, bad).toBeGreaterThan(0);
    }
  });

  test("GitHub being down is retried with growing waits, a limited number of times", async () => {
    await contentChange();
    github.dispatch = () => ({ status: 503, body: {}, headers: {} });
    const waits = [];
    for (let i = 0; i < 12; i++) {
      await tick();
      const s = status();
      if (s.phase !== "retrying") break;
      waits.push(Math.round((s.next_at - s.checked_at) / 60));
      await tick(); // not due yet: must not send
      letBackoffPass();
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60]);
    expect(github.dispatches()).toHaveLength(8);
    expect(status()).toMatchObject({ phase: "failed", http: 503 });
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("failed");
  });

  test("a rate limit waits as long as GitHub asks", async () => {
    await contentChange();
    github.dispatch = () => ({
      status: 403,
      body: { message: "You have exceeded a secondary rate limit" },
      headers: { "Retry-After": "900" },
    });
    await tick();
    const s = status();
    expect(s.phase).toBe("retrying");
    expect(s.next_at - s.checked_at).toBeGreaterThanOrEqual(900);
  });

  for (const code of [401, 403, 404, 422]) {
    test(`a permanent refusal (${code}) is not retried until someone acts`, async () => {
      await contentChange();
      github.dispatch = () => ({
        status: code,
        body: { message: `Nope ${TOKEN}` },
        headers: {},
      });
      const out = await tick();
      letBackoffPass();
      await tick();
      await tick();
      expect(github.dispatches()).toHaveLength(1);
      expect(status()).toMatchObject({ phase: "blocked", http: code });
      expect(out + JSON.stringify(status())).not.toContain(TOKEN);

      const again = await rest(STATUS, { user: CLIENT, method: "POST" });
      expect(again.json.state).toBe("scheduled");
      github.reset();
      letDebouncePass();
      await tick();
      expect(github.dispatches()).toHaveLength(1);
    });
  }

  test("GitHub unreachable leaves saving in WordPress fast and unaffected", async () => {
    await contentChange();
    await tick({ BOG_PUBLISH_TEST_API: "http://host.docker.internal:1" });
    expect(status()).toMatchObject({ phase: "retrying", http: 0 });
    const started = Date.now();
    await setGallery([1]);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test("the health check turns unhealthy when publishing is stuck", async () => {
    await contentChange();
    await tick();
    await tick({}, ["--health"]);
    github.run = { status: "completed", conclusion: "failure" };
    await tick();
    letBackoffPass();
    await tick();
    await tick();
    await expect(tick({}, ["--health"])).rejects.toThrow(/failed/);
  });
});

test.describe("isolation and secrets", () => {
  test("is off by default: changes wait, nothing is sent", async () => {
    await contentChange();
    for (const flag of ["", "false", "1", "yes"]) {
      await tick({ BOG_PUBLISH_ENABLED: flag });
    }
    expect(github.requests).toEqual([]);
    expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("off");
  });

  test("a local WordPress says so from WP-CLI too", async () => {
    const before = change().id;
    wp(["bog", "publish"]);
    expect(change().id).not.toBe(before);
    expect(change().environment).toBe("local");
  });

  test("a local WordPress can never reach the real GitHub", async () => {
    await contentChange();
    // As in production, but this WordPress says it is "local".
    await tick({ BOG_PUBLISH_TEST_API: "" });
    expect(status()).toMatchObject({ phase: "blocked", error: "environment" });
    // And a production one never talks to a test server.
    patch("bog_publish_change", "environment", "'production'");
    patch("bog_publish_change", "id", "'other'");
    await tick();
    expect(status()).toMatchObject({ phase: "blocked", error: "environment" });
    expect(github.requests).toEqual([]);
  });

  test("the test address can only be this computer, and only gets test tokens", async () => {
    await contentChange();
    for (const url of [
      "https://evil.example.test",
      "http://evil.example.test:80",
      "http://localhost.evil.test:80",
      "http://localhost:80@evil.test:80",
    ]) {
      await expect(tick({ BOG_PUBLISH_TEST_API: url }), url).rejects.toThrow(
        /BOG_PUBLISH_TEST_API/,
      );
    }
    docker([
      "exec",
      RUNNER,
      "sh",
      "-c",
      "echo github_pat_0123456789abcdefghij > /tmp/real",
    ]);
    await tick({ BOG_PUBLISH_TOKEN_PATH: "/tmp/real" });
    expect(status()).toMatchObject({ phase: "blocked", error: "token" });
    expect(github.requests).toEqual([]);
  });

  test("a missing token is reported, not sent as an empty one", async () => {
    await contentChange();
    await tick({ BOG_PUBLISH_TOKEN_PATH: "/nowhere" });
    expect(status()).toMatchObject({ phase: "blocked", error: "token" });
    expect(github.requests).toEqual([]);
  });

  test("status and retry need the Photo Manager's rights, and details an administrator's", async () => {
    await contentChange();
    github.dispatch = () => ({ status: 401, body: {}, headers: {} });
    await tick();
    const before = change().id;
    for (const method of ["GET", "POST"]) {
      expect((await rest(STATUS, { method })).status, method).toBe(401);
    }
    wp([
      "user",
      "create",
      "publishsub",
      "sub@example.test",
      "--role=subscriber",
    ]);
    try {
      for (const method of ["GET", "POST"]) {
        const res = await rest(STATUS, { user: "publishsub", method });
        expect(res.status, method).toBe(403);
      }
    } finally {
      wp(["user", "delete", "publishsub", "--yes"]);
    }
    expect(change().id).toBe(before);

    const manager = await rest(STATUS, { user: CLIENT });
    expect(Object.keys(manager.json).sort()).toEqual([
      "message",
      "retry",
      "state",
    ]);
    expect(manager.json.message).not.toMatch(/401|token|github/i);
    const admin = await rest(STATUS, { user: ADMIN });
    expect(admin.json.detail).toMatch(/401/);
    // The Photo Manager cannot reach the stored records through settings.
    const settings = await rest("/wp/v2/settings", { user: CLIENT });
    expect(settings.status).toBe(403);
    expect(admin.text + manager.text).not.toContain(TOKEN);
  });

  test("the token is nowhere WordPress can read", async () => {
    await contentChange();
    await tick();
    expect(
      sql(
        `SELECT COUNT(*) FROM wp_options WHERE option_value LIKE '%${TOKEN}%'`,
      ),
    ).toBe("0");
    const web = `${STACKS.test.project}-wordpress-1`;
    const seen = docker([
      "exec",
      web,
      "sh",
      "-c",
      "env; ls /run/secrets /opt/bog 2>&1; true",
    ]);
    expect(seen).not.toContain(TOKEN);
    expect(seen).not.toContain("bog_github_token");
    expect(seen).not.toContain("publisher.php");
    expect(docker(["inspect", RUNNER])).not.toContain(TOKEN);
  });
});

test("Miranda sees what is happening and can try again", async ({ page }) => {
  await contentChange();
  github.dispatch = () => ({ status: 401, body: {}, headers: {} });
  await tick();
  await page.goto(`${WP}/wp-login.php`);
  await page.getByLabel("Username or Email Address").fill(CLIENT);
  await page
    .getByLabel("Password", { exact: true })
    .fill(env.WP_CLIENT_PASSWORD);
  await page.getByRole("button", { name: "Log In" }).click();
  // WordPress opens the profile page after a Photo Manager signs in.
  await page.waitForURL(/wp-admin/);
  await page.goto(`${WP}/wp-admin/index.php`);
  const box = page.locator(".bog-publishing");
  await expect(box).toContainText(
    "Website update failed. Your changes are saved.",
  );
  await expect(box).not.toContainText(/401|token|github|developer:/i);

  await page.goto(`${WP}/wp-admin/post.php?post=${slotId}&action=edit`);
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toContainText("Website update scheduled");
  await expect(box.getByRole("button")).toBeHidden();

  // The message follows along without reloading the page.
  github.reset();
  letDebouncePass();
  await tick();
  await expect(box).toContainText("Website update requested", {
    timeout: 15_000,
  });
  github.run = { status: "completed", conclusion: "success" };
  await tick();
  await expect(box).toContainText("Website successfully updated", {
    timeout: 15_000,
  });

  await page.goto(`${WP}/wp-admin/post.php?post=${galleryId}&action=edit`);
  await expect(box).toContainText("Website successfully updated");
});

test("left running, it publishes on its own", async () => {
  await contentChange();
  github.run = { status: "completed", conclusion: "success" };
  // No visitor, no WP-Cron, no --once: just the container's own loop.
  const running = tick({}, ["& sleep 32; kill $!"]);
  await expect
    .poll(async () => (await rest(STATUS, { user: CLIENT })).json.state, {
      timeout: 25_000,
    })
    .toBe("live");
  // Straight after, however old the record says the change is: at most one
  // deployment a minute, counted where WordPress cannot reach.
  await contentChange();
  await running;
  expect(github.dispatches()).toHaveLength(1);
  expect((await rest(STATUS, { user: CLIENT })).json.state).toBe("retrying");
});
