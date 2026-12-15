// Helpers for tests against the Docker WordPress test stack.
import { STACKS, readEnvFile, wpCli } from "../scripts/wp.mjs";

export const env = readEnvFile(STACKS.test.envFile);
export const WP = `http://localhost:${env.WP_PORT}`;
export const CLIENT = env.WP_CLIENT_USER;
export const ADMIN = env.WP_ADMIN_USER;

/** @param {string[]} args @param {{ check?: boolean }} [opts] */
export const wp = (args, opts) => wpCli(STACKS.test, args, opts);

/** @type {Record<string, string>} */
const auth = {};
function authFor(/** @type {string} */ user) {
  if (!auth[user]) {
    const pw = wp([
      "user",
      "application-password",
      "create",
      user,
      `tests-${Date.now()}`,
      "--porcelain",
    ]);
    auth[user] = `Basic ${Buffer.from(`${user}:${pw}`).toString("base64")}`;
  }
  return auth[user];
}

// Apache closes idle keep-alive sockets; Node may reuse one just as it closes
// ("other side closed"). The request never reached WordPress, so retry once.
async function fetchRetry(url, init) {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (
      !/other side closed|ECONNRESET/.test(String(err?.cause?.message ?? err))
    )
      throw err;
    return fetch(url, init);
  }
}

/**
 * REST call; `user` authenticates with an application password.
 * @param {string} path
 * @param {{ user?: string, method?: string, body?: unknown, headers?: Record<string, string> }} [opts]
 */
export async function rest(
  path,
  { user, method = "GET", body, headers = {} } = {},
) {
  const h = { ...headers };
  if (user) h.Authorization = authFor(user);
  let payload;
  if (body instanceof Uint8Array) payload = body;
  else if (body !== undefined) {
    payload = JSON.stringify(body);
    h["Content-Type"] = "application/json";
  }
  const res = await fetchRetry(`${WP}/wp-json${path}`, {
    method,
    headers: h,
    body: payload,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, json, text };
}

export function upload(user, filename, buffer, mime = "image/jpeg") {
  return rest("/wp/v2/media", {
    user,
    method: "POST",
    body: buffer,
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

const attr = (/** @type {string} */ s) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Block markup for a core Gallery, as the block editor saves it.
 * @param {{ id: number, url?: string, alt?: string, caption?: string }[]} items
 */
export function galleryMarkup(items) {
  const images = items
    .map(
      ({ id, url = "", alt = "", caption }) =>
        `<!-- wp:image {"id":${id},"sizeSlug":"large","linkDestination":"none"} -->\n` +
        `<figure class="wp-block-image size-large"><img src="${attr(url)}" alt="${attr(alt)}" class="wp-image-${id}"/>` +
        (caption
          ? `<figcaption class="wp-element-caption">${caption}</figcaption>`
          : "") +
        `</figure>\n<!-- /wp:image -->`,
    )
    .join("\n\n");
  return (
    `<!-- wp:gallery {"linkTo":"none"} -->\n` +
    `<figure class="wp-block-gallery has-nested-images columns-default is-cropped">${images}</figure>\n` +
    `<!-- /wp:gallery -->`
  );
}

/**
 * Gallery or slot post ID by slug (any status). Lists then filters, because
 * `wp post list --name=` is a singular query that hides drafts from WP-CLI.
 */
export function postId(type, slug) {
  const rows = JSON.parse(
    wp([
      "post",
      "list",
      `--post_type=${type}`,
      "--post_status=any",
      "--fields=ID,post_name",
      "--format=json",
    ]),
  );
  const row = rows.find((r) => r.post_name === slug);
  if (!row) throw new Error(`No ${type} "${slug}"`);
  return Number(row.ID);
}
