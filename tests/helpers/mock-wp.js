// A deterministic stand-in for the WordPress REST API and uploads folder, so
// CMS tests run without Docker. Shapes match what the plugin returns
// (verified against real WordPress in tests-wp/).
import http from "node:http";
import { createHash } from "node:crypto";
import sharp from "sharp";

export const GALLERY_KEYS = [
  "portraits",
  "couples",
  "lifestyle",
  "graduation",
  "creative",
  "events",
];
export const SLOT_KEYS = [
  "hero",
  "about",
  "portrait-service",
  "commercial-service",
];

/**
 * Starts the mock. `state` is read on every request, so tests can mutate it
 * between builds (replace, reorder, remove photos).
 * @param {{ galleries?: any[], slots?: any[], perPage?: number,
 *   files?: Map<string, { buf: Buffer, mime: string }>,
 *   handler?: (req: http.IncomingMessage, res: http.ServerResponse) => boolean }} state
 */
export async function startMockWp(state) {
  state.files ??= new Map();
  /** @type {string[]} */
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url ?? "");
    if (state.handler?.(req, res)) return;
    const url = new URL(req.url ?? "/", "http://x");
    const list = url.pathname.match(
      /^\/wp-json\/wp\/v2\/(bog-galleries|bog-slots)$/,
    );
    if (list) {
      // Like WordPress: a status filter is honoured (the build asks for publish).
      const status = url.searchParams.get("status");
      const all = (
        list[1] === "bog-galleries" ? state.galleries : state.slots
      ).filter((item) => !status || item.status === status);
      const per = state.perPage ?? 100;
      const page = Number(url.searchParams.get("page") ?? 1);
      const pages = Math.max(1, Math.ceil(all.length / per));
      if (page > pages) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end('{"code":"rest_post_invalid_page_number"}');
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/json; charset=UTF-8",
        "X-WP-Total": String(all.length),
        "X-WP-TotalPages": String(pages),
      });
      res.end(JSON.stringify(all.slice((page - 1) * per, page * per)));
      return;
    }
    const file = state.files?.get(url.pathname);
    if (file) {
      res.writeHead(200, {
        "Content-Type": file.mime,
        "Content-Length": String(file.buf.length),
      });
      res.end(file.buf);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(undefined)),
  );
  const address = /** @type {import("node:net").AddressInfo} */ (
    server.address()
  );
  const url = `http://127.0.0.1:${address.port}`;
  return {
    url,
    requests,
    close: () =>
      new Promise((resolve) => server.close(() => resolve(undefined))),
  };
}

let nextId = 100;

/**
 * Registers an image file on the mock and returns the plugin's photo shape.
 * @param {{ url: string }} mock
 * @param {Map<string, { buf: Buffer, mime: string }>} files
 * @param {Buffer} buf
 * @param {{ id?: number, alt?: string, caption?: string, name?: string, mime?: string }} [opts]
 */
export async function addPhoto(mock, files, buf, opts = {}) {
  const meta = await sharp(buf).metadata();
  const id = opts.id ?? nextId++;
  const mime = opts.mime ?? `image/${meta.format}`;
  const name =
    opts.name ?? `photo-${id}.${meta.format === "jpeg" ? "jpg" : meta.format}`;
  const path = `/wp-content/uploads/2026/12/${name}`;
  files.set(path, { buf, mime });
  return {
    id,
    src: `${mock.url}${path}`,
    filename: name,
    mime,
    width: meta.width,
    height: meta.height,
    sha256: createHash("sha256").update(buf).digest("hex"),
    alt: opts.alt ?? `Alt for ${name}`,
    caption: opts.caption ?? "",
  };
}

export const gallery = (
  slug,
  photos = [],
  cover = null,
  status = "publish",
) => ({
  id: GALLERY_KEYS.indexOf(slug) + 1,
  slug,
  status,
  bog_photos: photos,
  bog_cover: cover,
});

export const slot = (slug, photo = null, status = "publish") => ({
  id: SLOT_KEYS.indexOf(slug) + 11,
  slug,
  status,
  bog_photo: photo,
});
