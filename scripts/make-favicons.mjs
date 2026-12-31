// Regenerates the raster favicon fallbacks from the client's logo.
// The SVG (src/brand/logo.svg) is never modified; it is the favicon itself.
// Run by hand after the logo changes: node scripts/make-favicons.mjs
import { writeFileSync } from "node:fs";
import sharp from "sharp";

const SOURCE = "src/brand/logo.svg";
const PAPER = "#f1efeb"; // --ground, for the Apple icon only (iOS paints transparency black)

const render = (size) =>
  sharp(SOURCE, { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();

// Browser tabs: the mark fills the square, transparent corners kept.
writeFileSync("src/brand/favicon-32.png", await render(32));

// favicon.ico: 16, 32 and 48 px PNG images in one ICO container.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(render));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  header.writeUInt8(size, at); // width
  header.writeUInt8(size, at + 1); // height
  header.writeUInt16LE(1, at + 4); // colour planes
  header.writeUInt16LE(32, at + 6); // bits per pixel
  header.writeUInt32LE(images[i].length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += images[i].length;
});
writeFileSync("src/favicon.ico", Buffer.concat([header, ...images]));

// Home-screen icon: the mark on the site's paper ground with a margin.
const inner = await render(140);
await sharp({
  create: { width: 180, height: 180, channels: 3, background: PAPER },
})
  .composite([{ input: inner, left: 20, top: 20 }])
  .png({ compressionLevel: 9 })
  .toFile("src/brand/apple-touch-icon.png");
