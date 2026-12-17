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
