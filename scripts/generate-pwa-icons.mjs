// Run from the Fern repo root: node scripts/generate-pwa-icons.mjs
// Builds the install icons the web app manifest points at, from the SVG master.
import { mkdir, readFile } from "node:fs/promises";
import sharp from "sharp";

const mark = await readFile("public/brand/fern-mark.svg", "utf8");
await mkdir("public/icons", { recursive: true });

// "any" icons: the mark as it appears everywhere else, rounded corners included.
for (const size of [192, 512]) {
  await sharp(Buffer.from(mark), { density: 1536 }).resize(size, size).png().toFile(`public/icons/icon-${size}.png`);
}

// Maskable icon: full-bleed purple, with the leaf scaled to 80% so it sits inside
// the safe circle when Android crops it to a circle, squircle or rounded square.
const maskable = mark
  .replace('rx="9"', 'rx="0"')
  .replace('<g fill="#f6f1e8">', '<g fill="#f6f1e8" transform="translate(3.2 3.2) scale(.8)">');
await sharp(Buffer.from(maskable), { density: 1536 }).resize(512, 512).png().toFile("public/icons/maskable-512.png");

console.log("Generated public/icons: icon-192, icon-512, maskable-512.");
