// Downloads a CMS photo's original into a content-addressed cache
// (<cacheDir>/<sha256>.<ext>), so unchanged photos are never fetched twice and
// a replaced photo (new hash) is always fetched. Originals stay in .cache/ and
// are never published; only processed output ships.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import sharp from "sharp";
import { CmsError } from "./cms.js";

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const FORMAT = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_REDIRECTS = 3;
const MAX_PIXELS = 110_000_000; // keep in step with BOG_MAX_PIXELS in the plugin

/** Deletes cached originals that the site no longer uses. */
export function pruneOriginals(cacheDir, files) {
  const keep = new Set([...files].map((f) => basename(f)));
  for (const name of readdirSync(cacheDir)) {
    if (!keep.has(name)) rmSync(join(cacheDir, name), { force: true });
  }
}

const sha256 = (/** @type {Buffer} */ buf) =>
  createHash("sha256").update(buf).digest("hex");

/**
 * @param {{ id: number, src: string, mime: string, sha256: string, width: number, height: number, filename?: string }} photo
 * @param {{ origin: string, cacheDir: string, timeoutMs?: number, maxBytes?: number, headers?: Record<string, string> }} opts
 *   `headers` (the Access token) only ever go to `origin`: every hop is checked first
 */
export async function downloadPhoto(
  photo,
  {
    origin,
    cacheDir,
    timeoutMs = 120_000, // a large original over a home connection's upload
    maxBytes = 50 * 1024 * 1024,
    headers = {},
  },
) {
  const name = photo.filename ?? `#${photo.id}`;
  const fail = (why) => {
    throw new CmsError(`Photo ${name}: ${why}`);
  };
  const file = join(cacheDir, `${photo.sha256}.${EXT[photo.mime]}`);
  // The cache travels between CI runs, so its files are checked like downloads.
  if (existsSync(file) && sha256(readFileSync(file)) === photo.sha256)
    return file;

  let url = photo.src;
  let res;
  for (let hop = 0; ; hop++) {
    if (new URL(url).origin !== origin) fail(`refusing to fetch from ${url}`);
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      fail(
        err?.name === "TimeoutError"
          ? `download timed out (${url})`
          : `download failed (${url})`,
      );
    }
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const next = new URL(res.headers.get("location") ?? "", url);
    if (next.origin !== origin)
      fail(`refusing redirect to another host (${next.origin})`);
    if (hop >= MAX_REDIRECTS) fail("too many redirects");
    url = next.href;
  }
  if (res.status !== 200) fail(`download answered ${res.status} (${url})`);
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  if (type !== photo.mime)
    fail(`content type ${type || "none"}, expected ${photo.mime}`);
  if (Number(res.headers.get("content-length")) > maxBytes)
    fail("file is too large");

  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > maxBytes) fail("file is too large");
      chunks.push(chunk);
    }
  } catch (err) {
    if (err instanceof CmsError) throw err;
    fail(`download interrupted (${url})`);
  }
  const buf = Buffer.concat(chunks);
  if (sha256(buf) !== photo.sha256) {
    fail("sha256 does not match WordPress (file changed or corrupted)");
  }
  let meta;
  try {
    meta = await sharp(buf, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    fail("not a valid image");
  }
  if (meta.format !== FORMAT[photo.mime] || !meta.width || !meta.height) {
    fail("not a valid image of the declared type");
  }

  mkdirSync(cacheDir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, buf);
  renameSync(tmp, file); // atomic: a half-written file is never cached
  return file;
}
