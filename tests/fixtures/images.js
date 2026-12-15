// Deterministic synthetic test images (no real or stock photography).
// Shared by the mocked CMS tests (tests/) and the WordPress integration
// tests (tests-wp/).
import sharp from "sharp";

const escapeXml = (/** @type {string} */ s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/**
 * A labelled flat-colour image.
 * @param {{ width?: number, height?: number, tone?: string, label?: string,
 *   format?: "jpeg" | "png" | "webp", gps?: boolean, xmp?: boolean,
 *   orientation?: number, icc?: string }} [opts]
 */
export async function makeImage({
  width = 600,
  height = 400,
  tone = "#7a6f66",
  label = "TEST",
  format = "jpeg",
  gps = false,
  xmp = false,
  orientation,
  icc,
} = {}) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="${tone}"/>` +
    `<text x="5%" y="20%" font-family="sans-serif" font-size="${Math.round(height / 8)}" fill="#fff">${escapeXml(label)}</text></svg>`;
  let img = sharp(Buffer.from(svg));
  if (orientation) img = img.withMetadata({ orientation });
  if (gps) {
    img = img.withExif({
      IFD0: { Make: "TestCam", Model: "Serial-0042", Artist: "Owner Name" },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "51/1 30/1 0/1",
        GPSLongitudeRef: "W",
        GPSLongitude: "0/1 7/1 0/1",
      },
    });
  }
  if (xmp) {
    img = img.withXmp(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
        '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Owner Name</dc:creator></rdf:Description>' +
        "</rdf:RDF></x:xmpmeta>",
    );
  }
  if (icc) img = img.withIccProfile(icc);
  return img.toFormat(format).toBuffer();
}

/** Metadata summary used by privacy assertions. */
export async function inspect(/** @type {Buffer} */ buf) {
  const m = await sharp(buf).metadata();
  return {
    format: m.format,
    width: m.width,
    height: m.height,
    orientation: m.orientation,
    exif: Boolean(m.exif),
    xmp: Boolean(m.xmp),
    iptc: Boolean(m.iptc),
    icc: m.icc ? m.icc.toString("latin1") : null,
  };
}
