// @ts-check
// What kind of site the suite is testing. Normally the local placeholder build
// (all six galleries populated). In the deploy pipeline SITE_DIR points at the
// artifact about to be published, which may hold Miranda's real photos: then
// only the galleries that have photos exist (docs/cms.md, "Which gallery pages
// exist"), and tests that need a particular arrangement of photos can't apply.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.SITE_DIR;

/** The artifact was built from WordPress, not from labelled placeholders. */
export const realContent =
  Boolean(dir) &&
  // About: its portrait always has alt text (the portfolio's strips have none).
  !readFileSync(join(dir ?? "", "about.html"), "utf8").includes(
    'alt="Placeholder',
  );

/** Whether the site under test should have this page. */
export const inArtifact = (/** @type {string} */ path) =>
  !realContent || existsSync(join(dir ?? "", path));
