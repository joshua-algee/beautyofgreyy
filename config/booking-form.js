// Single source of truth for the booking form's selectable values and the
// query parameters that preselect them (e.g. booking.html?package=Mini+Session).
// Rendered into the <select> by src/booking.njk, matched by script.js against
// the rendered options, and used to validate CTA links at build time.
// Only non-personal values are ever read from the URL. There is no shoot-type
// field: visitors describe the shoot in their message, and an old ?type= link
// is simply ignored.

// Names match the cards on pricing.njk.
export const SESSION_PACKAGES = ["Full Session", "Mini Session"];

/** Query parameter name → accepted values. */
export const PREFILL_PARAMS = {
  package: SESSION_PACKAGES,
};
