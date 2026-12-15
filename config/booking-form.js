// Single source of truth for the booking form's session types and the
// query parameter that preselects one (e.g. booking.html?type=Graduation).
// Rendered into the <select> by src/booking.njk; script.js matches the
// parameter against the rendered options, so the accepted values can't drift.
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

export const PREFILL_PARAM = "type";
