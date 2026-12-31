// @ts-check
// Guards the CI/CD supply-chain settings: a workflow edit that un-pins an
// action or the Node version should fail here, not silently weaken the pipeline.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const workflowDir = path.join(root, ".github", "workflows");
const workflows = fs
  .readdirSync(workflowDir)
  .filter((f) => f.endsWith(".yml"))
  .map((f) => ({
    name: f,
    text: fs.readFileSync(path.join(workflowDir, f), "utf8"),
  }));

test("there are workflows to check", () => {
  expect(workflows.map((w) => w.name)).toEqual(
    expect.arrayContaining(["ci.yml", "deploy.yml"]),
  );
});

test("every external action is pinned to a full commit SHA with a version comment", () => {
  const unpinned = [];
  for (const { name, text } of workflows) {
    for (const line of text.split("\n")) {
      const m = line.match(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/);
      if (!m || m[1].startsWith("./")) continue;
      // `owner/repo@<40 hex>  # v1.2.3` (the comment is what Dependabot updates)
      if (
        !/@[0-9a-f]{40}$/.test(m[1]) ||
        !/^\s+#\s*v\d+\.\d+\.\d+/.test(m[2])
      ) {
        unpinned.push(`${name}: ${line.trim()}`);
      }
    }
  }
  expect(unpinned).toEqual([]);
});

test("Node is pinned in .nvmrc and every setup-node reads it", () => {
  const nvmrc = fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim();
  expect(nvmrc).toMatch(/^\d+\.\d+\.\d+$/);

  for (const { name, text } of workflows) {
    const setups = text
      .split("\n")
      .filter((l) => l.includes("actions/setup-node@"));
    if (setups.length === 0) continue;
    expect(text, `${name} must not float on lts/*`).not.toMatch(
      /node-version:\s*['"]?(lts|latest|current|\d+\.x)/,
    );
    const withFile = text.match(/node-version-file:\s*\.nvmrc/g) ?? [];
    expect(withFile.length, `${name}: node-version-file per setup-node`).toBe(
      setups.length,
    );
  }
});

test("deploy.yml smoke-tests the live site after publishing", () => {
  const deploy = workflows.find((w) => w.name === "deploy.yml")?.text ?? "";
  expect(deploy).toMatch(/smoke:\s*\n\s+needs:\s*deploy/);
  expect(deploy).toContain("node scripts/smoke.mjs");
  expect(deploy).toMatch(
    /page_url:\s*\$\{\{\s*steps\.deployment\.outputs\.page_url/,
  );
});

// Build once, test that artifact, deploy it (roadmap T22, docs/ci-cd.md).
const deployText = workflows.find((w) => w.name === "deploy.yml")?.text ?? "";
/** The text of one top-level job in deploy.yml. */
const job = (/** @type {string} */ name) => {
  const m = deployText.match(
    new RegExp(
      String.raw`^  ${name}:\n([\s\S]*?)(?=^  [\w-]+:\n|(?![\s\S]))`,
      "m",
    ),
  );
  expect(m, `deploy.yml has a ${name} job`).toBeTruthy();
  return m?.[1] ?? "";
};

test("deploy.yml builds the site exactly once", () => {
  expect(deployText).not.toMatch(/uses:\s*\.\/\.github\/workflows\/ci\.yml/);
  expect(deployText.match(/npm run build\b/g) ?? []).toHaveLength(1);
  expect(job("build")).toContain("npm run build");
  // `npm run lint` and `npm test` would each build again.
  expect(deployText).not.toMatch(/npm run (lint|check)\s*$/m);
  expect(deployText).not.toMatch(/eleventy/);
});

test("the build job's image cache and upload feed the pipeline", () => {
  const build = job("build");
  expect(build).toMatch(/actions\/cache\/restore@[0-9a-f]{40}/);
  // Saved even when the build fails, so slow first downloads are not repeated.
  expect(build).toMatch(
    /if: always\(\)\s*\n\s+uses: actions\/cache\/save@[0-9a-f]{40}/,
  );
  expect(build.match(/path: \.cache$/gm)).toHaveLength(2);
  expect(build).toContain('IMAGE_CACHE_PRUNE: "true"');
  expect(build).toMatch(/actions\/upload-pages-artifact@/);
  expect(build).toMatch(/path:\s*_site/);
});

test("check tests the artifact that build uploaded, not a rebuild", () => {
  const check = job("check");
  expect(check).toMatch(/needs:\s*build\b/);
  expect(check).toMatch(/actions\/download-artifact@[0-9a-f]{40}/);
  expect(check).toMatch(/name:\s*github-pages/);
  expect(check).toContain("SITE_DIR: _site");
  expect(check).toContain("npm test");
  expect(check).toContain("html-validate");
  expect(check).not.toContain("npm run build");
});

test("deploy publishes only after build and check pass, and only the tested artifact", () => {
  const deploy = job("deploy");
  expect(deploy).toMatch(/needs:\s*\[\s*build,\s*check\s*\]/);
  expect(deploy).toMatch(/actions\/deploy-pages@/);
  // Nothing here may produce a different artifact.
  expect(deploy).not.toMatch(/upload-pages-artifact|checkout|\brun:/);
  expect(job("smoke")).toMatch(/needs:\s*deploy\b/);
});

test("Playwright serves SITE_DIR without building when it is set", async () => {
  const load = async (/** @type {string | undefined} */ dir) => {
    const saved = process.env.SITE_DIR;
    if (dir === undefined) delete process.env.SITE_DIR;
    else process.env.SITE_DIR = dir;
    try {
      const url = new URL("../playwright.config.js", import.meta.url);
      url.search = `?site-dir=${dir ?? "none"}`;
      return (await import(url.href)).default.webServer.command;
    } finally {
      if (saved === undefined) delete process.env.SITE_DIR;
      else process.env.SITE_DIR = saved;
    }
  };
  const served = await load("some-dir");
  expect(served).toContain("http-server some-dir");
  expect(served).not.toContain("build");
  const local = await load(undefined);
  expect(local).toContain("npm run build");
  expect(local).toContain("http-server _site");
});

test("no checkout leaves the job token in .git/config", () => {
  const bad = [];
  for (const { name, text } of workflows) {
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      if (!/uses:\s*actions\/checkout@/.test(line)) return;
      // The step's "with:" block follows; stop at the next step.
      const rest = [];
      for (const l of lines.slice(i + 1)) {
        if (/^\s*-\s/.test(l)) break;
        rest.push(l);
      }
      if (!rest.some((l) => /persist-credentials:\s*false/.test(l)))
        bad.push(name + ":" + (i + 1));
    });
  }
  expect(bad).toEqual([]);
});

test("no expression is pasted into a shell command (pass it through env:)", () => {
  const bad = [];
  for (const { name, text } of workflows) {
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
      if (!m) return;
      const body = [m[2]];
      if (/^[|>][+-]?$/.test(m[2].trim())) {
        body.length = 0;
        for (const l of lines.slice(i + 1)) {
          if (l.trim() && l.search(/\S/) <= m[1].length) break;
          body.push(l);
        }
      }
      if (body.some((l) => l.includes("${{"))) bad.push(name + ":" + (i + 1));
    });
  }
  expect(bad).toEqual([]);
});

// Automatic publishing (docs/publishing.md).
test("a content update can only publish real WordPress photos, never placeholders", () => {
  expect(deployText).toMatch(
    /workflow_dispatch:\s*\n\s+inputs:\s*\n\s+content_update:/,
  );
  const siteEnv =
    /SITE_ENV: \$\{\{ inputs\.content_update && 'production' \|\| vars\.SITE_ENV \}\}/;
  expect(job("build")).toMatch(siteEnv);
  expect(job("build")).toContain("WORDPRESS_URL: ${{ vars.WORDPRESS_URL }}");
  // The tests then refuse an artifact that shows a placeholder (smoke.spec.js).
  expect(job("check")).toMatch(siteEnv);
});

test("the Access service token reaches the build step only", () => {
  const uses = deployText.match(/secrets\.\w+/g) ?? [];
  expect(uses.sort()).toEqual([
    "secrets.CF_ACCESS_CLIENT_ID",
    "secrets.CF_ACCESS_CLIENT_SECRET",
  ]);
  const step = job("build")
    .split(/^ {6}- /m)
    .find((s) => s.includes("secrets."));
  expect(step).toMatch(/^run: npm run build\b/);
});

test("an old run cannot publish again over a newer one", () => {
  // Deployments run one at a time, in order. Re-running an old run would bring
  // back its old commit or artifact, so only a first attempt may deploy.
  expect(deployText).toMatch(
    /concurrency:\s*\n\s+group: pages\s*\n\s+cancel-in-progress: false/,
  );
  expect(job("deploy")).toMatch(/if: github\.run_attempt == 1/);
  expect(job("build")).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
  expect(job("rerun-blocked")).toMatch(/needs:\s*deploy/);
  expect(job("rerun-blocked")).toContain("exit 1");
});

test("the publisher can only deploy this repository's main branch", () => {
  const read = (/** @type {string} */ f) =>
    fs.readFileSync(path.join(root, "wordpress", f), "utf8");
  const publisher = read("publisher/publisher.php");
  expect(publisher).toContain("const REPO     = 'joshua-algee/beautyofgreyy';");
  expect(publisher).toContain("const WORKFLOW = 'deploy.yml';");
  expect(publisher).toContain("const REF      = 'main';");
  expect(publisher).toContain("const API      = 'https://api.github.com';");
  expect(publisher).not.toMatch(/wp-load|wp-config|unserialize/);

  // Off unless switched on, no port, no access to WordPress's files.
  const compose = read("compose.publish.yaml");
  expect(compose).toContain(
    "BOG_PUBLISH_ENABLED: ${BOG_PUBLISH_ENABLED:-false}",
  );
  expect(compose).not.toMatch(/ports:|wp-core|wp-uploads/);
  // The local stack knows nothing about publishing, and WordPress never sees
  // where the token is.
  expect(read("compose.yaml")).not.toMatch(/publisher|BOG_PUBLISH|token/i);
  expect(read("compose.yaml")).toContain("WP_ENVIRONMENT_TYPE: local");
  const plugin = path.join(root, "wordpress", "beautyofgreyy-cms");
  for (const f of fs.readdirSync(plugin, {
    recursive: true,
    encoding: "utf8",
  })) {
    const file = path.join(plugin, f);
    if (fs.statSync(file).isFile())
      expect(fs.readFileSync(file, "utf8"), f).not.toMatch(
        /api\.github\.com|github_token|PUBLISH_TOKEN|wp_remote_/i,
      );
  }
});
