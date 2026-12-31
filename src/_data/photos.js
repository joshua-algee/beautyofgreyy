// Every photo the templates render: from WordPress when WORDPRESS_URL is set
// (strict: any problem fails the build), otherwise local placeholders.
// SITE_ENV=production without WORDPRESS_URL fails (config/cms.js).
import { join } from "node:path";
import {
  buildSiteContent,
  fetchCmsContent,
  resolveCmsConfig,
} from "../../config/cms.js";
import { downloadPhoto, pruneOriginals } from "../../config/cms-media.js";
import { CACHE_DIR, PRUNE_CACHE, localContent } from "../../config/photos.js";
import services from "./services.js";

const CONCURRENCY = 4;

export default async function () {
  const config = resolveCmsConfig(process.env);
  if (config.mode === "local") {
    return { mode: "local", ...buildSiteContent(localContent(), { services }) };
  }

  const content = await fetchCmsContent(config);
  const photos = [
    ...Object.values(content.slots),
    ...content.galleries.flatMap((g) => [...g.photos, g.cover]),
  ].filter(Boolean);

  // Each distinct file once, a few at a time.
  const bySha = new Map(photos.map((p) => [p.sha256, p]));
  const files = new Map();
  const queue = [...bySha.values()];
  // Not the API's timeout: an original takes far longer than an API answer.
  const { origin, headers } = config;
  const opts = { origin, headers, cacheDir: join(CACHE_DIR, "cms") };
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        files.set(p.sha256, await downloadPhoto(p, opts));
      }
    }),
  );
  if (PRUNE_CACHE) pruneOriginals(opts.cacheDir, files.values());
  for (const p of photos) p.file = files.get(p.sha256);

  return { mode: "wordpress", ...buildSiteContent(content, { services }) };
}
