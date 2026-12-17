import { resolveServices } from "../../config/services.js";
import site from "./site.json" with { type: "json" };

// SITE_COMMERCIAL (env) overrides site.json, e.g. to preview commercial work.
export default resolveServices(site.services, process.env.SITE_COMMERCIAL);
