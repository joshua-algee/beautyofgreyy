// Which services the public site offers. Commercial photography is off until
// Miranda is ready to offer it; switching it on restores its page, nav and
// footer links, home card and pricing-page promo, and makes its WordPress
// page photo required again. Nothing in WordPress is ever deleted.
//   src/_data/site.json  "services": { "commercial": false }
//   SITE_COMMERCIAL=true|false  overrides it (previews and tests)

/**
 * @param {{ commercial?: unknown } | undefined} site  site.json `services`
 * @param {string | undefined} env  SITE_COMMERCIAL
 * @returns {{ commercial: boolean }}
 */
export function resolveServices(site, env) {
  const configured = site?.commercial ?? false;
  if (typeof configured !== "boolean") {
    throw new Error(
      `site.json services.commercial must be true or false, not ${JSON.stringify(configured)}.`,
    );
  }
  const raw = (env ?? "").trim();
  if (!raw) return { commercial: configured };
  if (raw !== "true" && raw !== "false") {
    throw new Error(`SITE_COMMERCIAL must be "true" or "false", not "${raw}".`);
  }
  return { commercial: raw === "true" };
}
