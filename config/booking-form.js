// Single source of truth for the booking form's selectable values and the
// query parameters that preselect them (e.g. booking.html?type=Commercial).
// Rendered into the <select>s by src/booking.njk, matched by script.js
// against the rendered options, and used to validate CTA links at build time.
// Only non-personal values are ever read from the URL.
export const SHOOT_TYPES = [
  "Portrait",
  "Couples",
  "Lifestyle",
  "Graduation",
  "Creative",
  "Event",
  "Commercial",
  "Other",
];

// Names match the cards on pricing.njk.
export const SESSION_PACKAGES = ["Full Session", "Mini Session"];

/** Query parameter name → accepted values. */
export const PREFILL_PARAMS = {
  type: SHOOT_TYPES,
  package: SESSION_PACKAGES,
};
