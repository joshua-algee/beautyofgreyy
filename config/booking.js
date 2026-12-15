// Resolves the single booking destination used by every "Book ..." link.
// Configured in src/_data/site.json (`bookingUrl`) or the BOOKING_URL env var.
// - Empty: link to the on-site request form (booking.html).
// - A valid absolute https URL: link there, as an external link.
// - Anything else throws, so a typo fails the build instead of shipping a
//   broken or misleading link.
const LOCAL = "booking.html";

const escapeAttr = (/** @type {string} */ s) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** @param {unknown} value */
export function resolveBooking(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) {
    return { url: LOCAL, external: false, attrs: `href="${LOCAL}"` };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(
      `Invalid bookingUrl "${raw}": must be an absolute https URL.`,
    );
  }
  const placeholder = /your|placeholder|example\.com/i.test(parsed.hostname);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    placeholder
  ) {
    throw new Error(
      `Invalid bookingUrl "${raw}": must be a real https URL without credentials.`,
    );
  }
  const url = parsed.href;
  return {
    url,
    external: true,
    attrs: `href="${escapeAttr(url)}" rel="external noopener noreferrer"`,
  };
}
