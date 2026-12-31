// Headless WordPress content for the site (docs/cms.md).
//   resolveCmsConfig(env)    which source to use; throws on unsafe config
//   fetchCmsContent(config)  read + validate the public REST API (no auth)
//   buildSiteContent(data)   what the templates render (pure)
// Anything invalid throws: a build never publishes half-valid CMS content.

/** Site order and display names. WordPress entries are keyed by slug. */
export const GALLERIES = [
  { key: "portraits", name: "Portraits" },
  { key: "couples", name: "Couples" },
  { key: "lifestyle", name: "Lifestyle" },
  { key: "graduation", name: "Graduation" },
  { key: "creative", name: "Creative" },
  { key: "events", name: "Events" },
];

/** Page photos; all are required. Labels match the WordPress dashboard. */
export const SLOTS = {
  hero: "Homepage hero",
  about: "About portrait",
  "portrait-service": "Portrait sessions photo",
  "commercial-service": "Commercial photo",
};

/**
 * Page photos used only while a service is shown (config/services.js). While
 * it is off the photo is not required, but WordPress keeps it untouched.
 */
const SLOT_SERVICE = { "commercial-service": "commercial" };

/**
 * Galleries preferred for the home page's Recent work, in this order. Empty
 * ones are replaced by other galleries with photos, in site order.
 */
export const FEATURED = ["portraits", "graduation", "creative"];
const RECENT_WORK_SIZE = 3;

export const MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_PAGES = 50;

export class CmsError extends Error {
  name = "CmsError";
}

/**
 * Request headers that sign the build in to a WordPress behind Cloudflare
 * Access (docs/publishing.md). Both values or neither; an error never prints
 * them, because it ends up in a public CI log.
 * @param {Record<string, string | undefined>} env
 * @returns {Record<string, string>}
 */
function accessHeaders(env) {
  const id = (env.CF_ACCESS_CLIENT_ID ?? "").trim();
  const secret = (env.CF_ACCESS_CLIENT_SECRET ?? "").trim();
  if (!id && !secret) return {};
  if (![id, secret].every((v) => /^[\w.-]+$/.test(v))) {
    throw new CmsError(
      "CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET must both be set, exactly as Cloudflare shows them.",
    );
  }
  return { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret };
}

/** @param {Record<string, string | undefined>} env */
export function resolveCmsConfig(env) {
  const raw = (env.WORDPRESS_URL ?? "").trim();
  const production = env.SITE_ENV === "production";
  if (!raw) {
    if (production) {
      throw new CmsError(
        "SITE_ENV=production needs WORDPRESS_URL: refusing to publish placeholder photos.",
      );
    }
    return { mode: "local" };
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new CmsError(`WORDPRESS_URL "${raw}" is not a URL.`);
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  const safe =
    (url.protocol === "https:" || (url.protocol === "http:" && local)) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  if (!safe) {
    throw new CmsError(
      `WORDPRESS_URL "${raw}" must be https (http only for localhost), without credentials or a query.`,
    );
  }
  if (production && url.protocol !== "https:") {
    throw new CmsError("SITE_ENV=production needs an https WORDPRESS_URL.");
  }
  return {
    mode: "wordpress",
    baseUrl: url.origin + url.pathname.replace(/\/+$/, ""),
    origin: url.origin,
    timeoutMs: Number(env.WORDPRESS_TIMEOUT_MS) || 15_000,
    headers: accessHeaders(env),
  };
}

/** GET with a timeout; retries once if a kept-alive socket was closed. */
async function get(url, { timeoutMs, headers }) {
  const attempt = () =>
    fetch(url, {
      redirect: "error",
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  try {
    try {
      return await attempt();
    } catch (err) {
      if (!/other side closed|ECONNRESET/.test(String(err?.cause?.message)))
        throw err;
      return await attempt();
    }
  } catch (err) {
    if (err?.name === "TimeoutError") {
      throw new CmsError(`WordPress timed out after ${timeoutMs} ms: ${url}`);
    }
    throw new CmsError(
      `WordPress is unreachable (${url}): ${err?.cause?.message ?? err}`,
    );
  }
}

/** Largest API page the build will read; real pages are a few hundred KB. */
const MAX_API_BYTES = 8 * 1024 * 1024;

/**
 * WordPress-supplied text, made safe to print in an error (and so in a CI log,
 * where a line starting "::" is a workflow command): only letters, digits and
 * _ . - survive, and it is cut short.
 */
const plain = (value, max = 80) =>
  String(value)
    .replace(/[^\w.-]/g, "_")
    .slice(0, max);

/** The response body as text, refusing to buffer more than MAX_API_BYTES. */
async function readBounded(res, url) {
  const tooLarge = () =>
    new CmsError(
      `WordPress sent a response too large to trust (over ${MAX_API_BYTES} bytes) for ${url}`,
    );
  if (Number(res.headers.get("content-length")) > MAX_API_BYTES)
    throw tooLarge();
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_API_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Every item of a paginated collection route. */
async function getAll(config, route, fields) {
  const items = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const url = `${config.baseUrl}/wp-json/wp/v2/${route}?per_page=100&page=${page}&status=publish&_fields=${fields}`;
    const res = await get(url, config);
    if (res.status !== 200) {
      throw new CmsError(`WordPress answered ${res.status} for ${url}`);
    }
    const header = res.headers.get("x-wp-totalpages");
    const total = header === null ? NaN : Number(header); // Number(null) is 0
    if (!Number.isInteger(total) || total < 0 || total > MAX_PAGES) {
      throw new CmsError(
        `Missing or invalid X-WP-TotalPages header from ${url}`,
      );
    }
    pages = Math.max(total, 1);
    let body;
    try {
      body = JSON.parse(await readBounded(res, url));
    } catch (err) {
      if (err instanceof CmsError) throw err;
      throw new CmsError(`WordPress sent malformed JSON for ${url}`);
    }
    if (!Array.isArray(body)) {
      throw new CmsError(`Expected a list from ${url}, got ${typeof body}`);
    }
    items.push(...body);
  }
  return items;
}

const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

/**
 * Validates one photo from the plugin's REST fields.
 * @param {any} p @param {string} origin @param {string} where @param {boolean} needsAlt
 */
function validatePhoto(p, origin, where, needsAlt) {
  const fail = (why) => {
    throw new CmsError(`${where}: ${why}`);
  };
  if (!p || typeof p !== "object") fail("not a photo object");
  if (!isInt(p.id, 1, Number.MAX_SAFE_INTEGER)) fail("invalid id");
  let src;
  try {
    src = new URL(p.src);
  } catch {
    fail("invalid src URL");
  }
  if (src.origin !== origin)
    fail(
      `src ${plain(src.href, 200)} is not on the WordPress origin ${origin}`,
    );
  if (!MIME_TYPES.includes(p.mime)) fail(`unsupported type ${plain(p.mime)}`);
  if (!isInt(p.width, 1, 20_000)) fail(`invalid width ${plain(p.width)}`);
  if (!isInt(p.height, 1, 20_000)) fail(`invalid height ${plain(p.height)}`);
  if (typeof p.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.sha256)) {
    fail("invalid sha256");
  }
  const alt = typeof p.alt === "string" ? p.alt.trim() : "";
  const caption = typeof p.caption === "string" ? p.caption.trim() : "";
  const name = typeof p.filename === "string" ? plain(p.filename) : `#${p.id}`;
  if (needsAlt && !alt)
    fail(`photo ${name} has no alt text (add it in WordPress)`);
  return {
    id: p.id,
    src: src.href,
    mime: p.mime,
    width: p.width,
    height: p.height,
    sha256: p.sha256,
    alt,
    caption,
    filename: name,
  };
}

/** Reads and validates the public CMS content. */
export async function fetchCmsContent(config) {
  const [galleryItems, slotItems] = await Promise.all([
    getAll(config, "bog-galleries", "id,slug,status,bog_photos,bog_cover"),
    getAll(config, "bog-slots", "id,slug,status,bog_photo"),
  ]);
  const published = (items, kind) => {
    /** @type {Map<string, any>} */
    const bySlug = new Map();
    for (const item of items) {
      if (!item || typeof item !== "object" || typeof item.slug !== "string") {
        throw new CmsError(`WordPress returned a malformed ${kind} entry`);
      }
      if (item.status !== "publish") continue; // never build drafts/private
      if (bySlug.has(item.slug)) {
        throw new CmsError(`Duplicate ${kind} "${plain(item.slug)}"`);
      }
      bySlug.set(item.slug, item);
    }
    return bySlug;
  };

  const galleries = published(galleryItems, "gallery");
  const slots = published(slotItems, "page photo");
  // The anonymous API never returns drafts, so a hidden gallery cannot be told
  // from a missing one; but no entries at all means the plugin is not installed.
  if (galleryItems.length === 0) {
    throw new CmsError(
      'WordPress returned no galleries: is the Beautyofgreyy CMS plugin active? Run "wp bog install".',
    );
  }
  return {
    galleries: GALLERIES.filter(({ key }) => galleries.has(key)).map(
      ({ key, name }) => {
        const g = galleries.get(key);
        if (!Array.isArray(g.bog_photos)) {
          throw new CmsError(`Gallery "${name}": bog_photos is missing`);
        }
        return {
          key,
          photos: g.bog_photos.map((p, i) =>
            validatePhoto(
              p,
              config.origin,
              `Gallery "${name}", photo ${i + 1}`,
              true,
            ),
          ),
          cover: g.bog_cover
            ? validatePhoto(
                g.bog_cover,
                config.origin,
                `Gallery "${name}" cover`,
                false,
              )
            : null,
        };
      },
    ),
    slots: Object.fromEntries(
      Object.entries(SLOTS).map(([key, label]) => {
        const s = slots.get(key);
        return [
          key,
          s?.bog_photo
            ? validatePhoto(s.bog_photo, config.origin, label, false)
            : null,
        ];
      }),
    ),
  };
}

/**
 * What the templates render: non-empty galleries (cover falls back to the
 * first photo), the Recent work selection, and the page photos.
 * `services` (config/services.js) says which service-only photos are
 * required; without it every page photo is.
 * @param {{ galleries: any[], slots: Record<string, any> }} content
 * @param {{ services?: Record<string, boolean> }} [options]
 */
export function buildSiteContent({ galleries, slots }, { services } = {}) {
  for (const [key, label] of Object.entries(SLOTS)) {
    const service = SLOT_SERVICE[key];
    if (service && services && !services[service]) continue;
    if (!slots[key]) {
      throw new CmsError(`Page photo "${label}" is not set in WordPress.`);
    }
  }
  if (!slots.about.alt) {
    throw new CmsError(
      'Page photo "About portrait" needs alt text in WordPress.',
    );
  }
  const names = Object.fromEntries(GALLERIES.map((g) => [g.key, g.name]));
  const visible = galleries
    .filter((g) => g.photos.length > 0)
    .map((g) => ({
      key: g.key,
      name: names[g.key],
      url: `portfolio-${g.key}.html`,
      photos: g.photos,
      cover: g.cover ?? g.photos[0],
    }));
  if (visible.length === 0) {
    throw new CmsError(
      "No published gallery has photos yet: add some in WordPress.",
    );
  }
  const byKey = new Map(visible.map((g) => [g.key, g]));
  const others = GALLERIES.map((g) => g.key).filter(
    (k) => !FEATURED.includes(k),
  );
  const featured = [...FEATURED, ...others]
    .map((k) => byKey.get(k))
    .filter(Boolean)
    .slice(0, RECENT_WORK_SIZE);
  return { slots, galleries: visible, featured };
}
