// Photo composition helpers (docs/design.md). Nothing is ever reordered, so
// DOM, focus and reading order always match the order Miranda set.
//
// galleryRows (gallery pages): two consecutive photos share a row when they
// are both portrait or both square and their ratios are within 12% (so the
// pair is level and symmetric, not staggered); landscapes, and any photo
// without such a partner, get a row of their own. A lone landscape spans the
// frame ("wide"); lone portraits and squares are hung like plates in a book,
// alternating sides at full height with every third one set smaller
// ("start", "end", "intimate"), so a long gallery has a rhythm instead of a
// column of identical frames.
//
// printRow (home Recent work): gallery covers side by side at one shared
// height, each widened in proportion to its shape.

const PAIR_TOLERANCE = 1.12;
const PLACES = ["start", "end", "intimate"];
/** Box ratios used for covers (they are cropped to their shape's box). */
export const SHAPE_RATIO = { portrait: 0.8, square: 1, landscape: 1.5 };

/** @param {{ width: number, height: number }} p */
export function shapeOf(p) {
  if (p.height > p.width * 1.05) return "portrait";
  if (p.width > p.height * 1.05) return "landscape";
  return "square";
}

/** @param {{ width: number, height: number }} a @param {typeof a} b */
function pairs(a, b) {
  if (shapeOf(a) !== shapeOf(b)) return false;
  const ra = a.width / a.height;
  const rb = b.width / b.height;
  return Math.max(ra, rb) / Math.min(ra, rb) <= PAIR_TOLERANCE;
}

/**
 * @template {{ width: number, height: number }} P
 * @param {P[]} photos
 * @returns {{ layout: "pair" | "single", place: string, photos: P[], shapes: string[] }[]}
 */
export function galleryRows(photos) {
  const rows = [];
  let singles = 0;
  for (let i = 0; i < photos.length; i++) {
    const shape = shapeOf(photos[i]);
    const next = photos[i + 1];
    if (next && shape !== "landscape" && pairs(photos[i], next)) {
      rows.push({
        layout: "pair",
        place: "pair",
        photos: [photos[i], next],
        shapes: [shape, shapeOf(next)],
      });
      i++;
    } else {
      const place =
        shape === "landscape" ? "wide" : PLACES[singles++ % PLACES.length];
      rows.push({
        layout: "single",
        place,
        photos: [photos[i]],
        shapes: [shape],
      });
    }
  }
  return rows;
}

/**
 * Covers for one row at a shared height. Each item carries the cover photo
 * with `print` = { share, ratio, count }: its share of the row's width and
 * its box ratio, which config/photos.js turns into an exact `sizes`.
 * @template {{ cover: { width: number, height: number } }} G
 * @param {G[]} galleries
 */
export function printRow(galleries) {
  const shapes = galleries.map((g) => shapeOf(g.cover));
  const total = shapes.reduce((sum, s) => sum + SHAPE_RATIO[s], 0);
  return galleries.map((gallery, i) => ({
    gallery,
    shape: shapes[i],
    cover: {
      ...gallery.cover,
      print: {
        share: SHAPE_RATIO[shapes[i]] / total,
        ratio: SHAPE_RATIO[shapes[i]],
        count: galleries.length,
      },
    },
  }));
}

/**
 * Portfolio index strip: the cover Miranda chose first (it falls back to the
 * first photo), then the gallery's other photos in order, up to `max`.
 * @template {{ sha256?: string }} P
 * @param {{ cover: P, photos: P[] }} gallery
 */
export function stripPhotos({ cover, photos }, max = 4) {
  const same = (a, b) => a === b || (a.sha256 && a.sha256 === b.sha256);
  return [cover, ...photos.filter((p) => !same(p, cover))].slice(0, max);
}

/** "1 photograph", "12 photographs". */
export function photoCount(n) {
  return `${n} photograph${n === 1 ? "" : "s"}`;
}
