// @ts-check
// Environment for test builds. The suite verifies the local placeholder build
// (all six galleries populated), so variables that switch the build to another
// mode must never leak in from a developer's shell or CI. A leaked
// WORDPRESS_URL once turned a local run into a CMS build with only two
// galleries and produced 41 misleading failures.

/** Variables that change what the build contains. */
export const BUILD_MODE_VARS = [
  "WORDPRESS_URL",
  "SITE_ENV",
  "BOOKING_URL",
  "FORMSPREE_ENDPOINT",
  "IMAGE_CACHE_DIR",
  "IMAGE_CACHE_PRUNE",
  "SITE_COMMERCIAL",
  "CF_ACCESS_CLIENT_ID",
  "CF_ACCESS_CLIENT_SECRET",
];

/**
 * process.env without the build-mode variables, plus explicit overrides.
 * @param {Record<string, string>} [overrides]
 * @returns {NodeJS.ProcessEnv}
 */
export function localBuildEnv(overrides = {}) {
  const env = { ...process.env };
  for (const name of BUILD_MODE_VARS) delete env[name];
  return { ...env, ...overrides };
}

/** The same isolation as webServer.env: empty strings select local mode. */
export function blankedBuildEnv() {
  return Object.fromEntries(BUILD_MODE_VARS.map((n) => [n, ""]));
}
