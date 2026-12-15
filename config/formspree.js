// Resolves the Formspree endpoint used by the booking form.
// Configured in src/_data/site.json (`formspreeEndpoint`) or the
// FORMSPREE_ENDPOINT env var. Missing or placeholder values throw, so a
// nonfunctional form can never be published.
const ENDPOINT = /^https:\/\/formspree\.io\/f\/[A-Za-z0-9]+$/;

/** @param {unknown} value */
export function resolveFormspree(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!ENDPOINT.test(raw)) {
    throw new Error(
      `Invalid or missing Formspree endpoint "${raw}": set formspreeEndpoint in src/_data/site.json (or FORMSPREE_ENDPOINT) to https://formspree.io/f/<form id>.`,
    );
  }
  return { endpoint: raw };
}
