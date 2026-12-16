// Run from the Fern repo root: node scripts/generate-brand-icons.mjs
// Uses the existing Next.js sharp dependency; never changes the SVG masters.
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const mark = await readFile("public/brand/fern-mark.svg", "utf8");
// Include the square 120px upload for Google OAuth branding.
for (const size of [512, 120, 32, 16]) {
  await sharp(Buffer.from(mark), { density: 1536 })
    .resize(size, size).png().toFile(`public/brand/preview-${size}.png`);
}
const darkMark = await readFile("public/brand/fern-mark-dark.svg", "utf8");
for (const size of [512, 32, 16]) {
  await sharp(Buffer.from(darkMark), { density: 1536 })
    .resize(size, size).png().toFile(`public/brand/preview-dark-${size}.png`);
}
for (const theme of ["light", "dark"]) {
  await sharp(`public/brand/fern-logo-${theme}.svg`, { density: 288 })
    .png().toFile(`public/brand/fern-logo-${theme}.png`);
}
// Visual proof at native 512/32/16px, on the corresponding light/dark surfaces.
const previews = [];
for (const [row, theme, background] of [[0, "", "#f6f1e8"], [1, "dark-", "#18161c"]]) {
  previews.push({ input: await sharp({ create: { width: 672, height: 544, channels: 4, background } }).png().toBuffer(), left: 0, top: row * 544 });
  for (const [left, size] of [[16, 512], [552, 32], [616, 16]]) {
    previews.push({ input: `public/brand/preview-${theme}${size}.png`, left, top: row * 544 + 16 });
  }
}
await sharp({ create: { width: 672, height: 1088, channels: 4, background: "#f6f1e8" } })
  .composite(previews).png().toFile("public/brand/preview-contexts.png");
// iOS provides the corner mask: supply opaque, full-bleed artwork.
await sharp(Buffer.from(mark.replace('rx="9"', 'rx="0"')), { density: 720 })
  .resize(180, 180).png().toFile("src/app/apple-icon.png");

// ICO: ICONDIR + three ICONDIRENTRY records + 32-bit BGRA DIB images.
// Each DIB includes bottom-up pixels and a DWORD-padded 1-bit transparency mask.
const sizes = [16, 32, 48];
const images = [];
for (const size of sizes) {
  const pixels = await sharp(Buffer.from(mark), { density: 720 })
    .resize(size, size).ensureAlpha().raw().toBuffer();
  const maskStride = Math.ceil(size / 32) * 4;
  const colorBytes = size * size * 4;
  const maskBytes = maskStride * size;
  const dib = Buffer.alloc(40 + colorBytes + maskBytes);
  dib.writeUInt32LE(40, 0); // BITMAPINFOHEADER
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8); // XOR image + AND mask
  dib.writeUInt16LE(1, 12); // planes
  dib.writeUInt16LE(32, 14); // bits per pixel
  dib.writeUInt32LE(colorBytes + maskBytes, 20);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const source = (y * size + x) * 4;
      const target = 40 + ((size - 1 - y) * size + x) * 4;
      dib[target] = pixels[source + 2];
      dib[target + 1] = pixels[source + 1];
      dib[target + 2] = pixels[source];
      dib[target + 3] = pixels[source + 3];
      if (pixels[source + 3] === 0) {
        dib[40 + colorBytes + (size - 1 - y) * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  images.push(dib);
}
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2); // icon resource
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
for (const [index, size] of sizes.entries()) {
  const entry = 6 + index * 16;
  directory[entry] = size;
  directory[entry + 1] = size;
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(images[index].length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += images[index].length;
}
await writeFile("src/app/favicon.ico", Buffer.concat([directory, ...images]));
console.log("Generated brand PNGs, Apple icon, and ICO (16/32/48px).");
