// Downloads a CMS photo's original into a content-addressed cache
// (<cacheDir>/<sha256>.<ext>), so unchanged photos are never fetched twice and
// a replaced photo (new hash) is always fetched. Originals stay in .cache/ and
// are never published; only processed output ships.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

/**
 * @param {{ id: number, src: string, mime: string, sha256: string, width: number, height: number, filename?: string }} photo
 * @param {{ origin: string, cacheDir: string, timeoutMs?: number, maxBytes?: number }} opts
 */
export async function downloadPhoto(
  photo,
  { origin, cacheDir, timeoutMs = 30_000, maxBytes = 50 * 1024 * 1024 },
) {
  const name = photo.filename ?? `#${photo.id}`;
  const fail = (why) => {
    throw new CmsError(`Photo ${name}: ${why}`);
  };
  const file = join(cacheDir, `${photo.sha256}.${EXT[photo.mime]}`);
  if (existsSync(file)) return file;

  let url = photo.src;
  let res;
  for (let hop = 0; ; hop++) {
    if (new URL(url).origin !== origin) fail(`refusing to fetch from ${url}`);
    try {
      res = await fetch(url, {
        redirect: "manual",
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
  if (createHash("sha256").update(buf).digest("hex") !== photo.sha256) {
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
