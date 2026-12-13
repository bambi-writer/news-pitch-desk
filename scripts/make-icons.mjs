// Generates the PWA icons as plain PNGs with node:zlib only (no dependencies).
// Run: node scripts/make-icons.mjs   (output is committed; re-run only if the design changes)
// Original artwork: a news column (headline bar + text lines) on navy. Not derived from any trademark.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
const NAVY = [0x0b, 0x10, 0x20, 255];
const ACCENT = [0x4f, 0x9d, 0xff, 255];
const WHITE = [0xf5, 0xf7, 0xfb, 255];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

// `inset` is the fraction of the canvas the artwork may use (maskable icons keep to the central safe zone).
export function renderPng(size, inset) {
  const px = Buffer.alloc(size * size * 4);
  const fill = (x0, y0, x1, y1, col) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(size, Math.round(y1)); y++)
      for (let x = Math.max(0, Math.round(x0)); x < Math.min(size, Math.round(x1)); x++) px.set(col, (y * size + x) * 4);
  };
  fill(0, 0, size, size, NAVY);
  const area = size * inset, o = (size - area) / 2;
  const u = (f) => o + area * f;
  fill(u(0.12), u(0.14), u(0.88), u(0.36), ACCENT);            // headline bar
  fill(u(0.12), u(0.46), u(0.88), u(0.54), WHITE);             // text lines
  fill(u(0.12), u(0.62), u(0.88), u(0.70), WHITE);
  fill(u(0.12), u(0.78), u(0.60), u(0.86), WHITE);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(OUT, { recursive: true });
  const jobs = [["icon-192.png", 192, 1], ["icon-512.png", 512, 1], ["icon-maskable-512.png", 512, 0.7], ["apple-touch-icon.png", 180, 1]];
  for (const [name, size, inset] of jobs) writeFileSync(join(OUT, name), renderPng(size, inset));
  console.log("wrote", jobs.map((j) => j[0]).join(", "));
}
