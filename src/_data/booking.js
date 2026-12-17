import { resolveBooking, bookingAttrs } from "../../config/booking.js";
import { PREFILL_PARAMS } from "../../config/booking-form.js";
import site from "./site.json" with { type: "json" };

// BOOKING_URL (env) overrides site.json, e.g. for previews and tests.
const booking = resolveBooking(process.env.BOOKING_URL || site.bookingUrl);

// `booking.attrs` for general CTAs; `booking.attrsFor({ package: "Mini Session" })`
// for service-specific ones.
export default {
  ...booking,
  attrsFor: (/** @type {Record<string, string>} */ params) =>
    bookingAttrs(booking, params, PREFILL_PARAMS),
};
