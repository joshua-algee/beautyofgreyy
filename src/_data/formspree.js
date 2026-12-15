import { resolveFormspree } from "../../config/formspree.js";
import site from "./site.json" with { type: "json" };

// FORMSPREE_ENDPOINT (env) overrides site.json.
export default resolveFormspree(
  process.env.FORMSPREE_ENDPOINT || site.formspreeEndpoint,
);
