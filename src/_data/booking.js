import { resolveBooking } from "../../config/booking.js";
import site from "./site.json" with { type: "json" };

// BOOKING_URL (env) overrides site.json, e.g. for previews and tests.
export default resolveBooking(process.env.BOOKING_URL || site.bookingUrl);
