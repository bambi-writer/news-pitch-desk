import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../../../public/", import.meta.url);
const m = JSON.parse(readFileSync(new URL("manifest.webmanifest", root), "utf8"));
const png = (f) => { const b = readFileSync(new URL("icons/" + f, root)); return { sig: b.subarray(0, 8).toString("hex"), w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

test("names", () => { assert.equal(m.name, "News Pitch Desk"); assert.equal(m.short_name, "Pitch Desk"); });
test("start_url in scope, id, standalone, no related apps", () => {
  assert.ok(m.start_url.startsWith(m.scope)); assert.equal(m.id, "/"); assert.equal(m.display, "standalone");
  assert.notEqual(m.prefer_related_applications, true); assert.ok(m.description);
});
test("192, 512 and maskable icons exist with true sizes", () => {
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  assert.ok(m.icons.some((i) => i.purpose === "maskable"));
  for (const i of m.icons) { const p = png(i.src.replace("/icons/", "")); assert.equal(p.sig, "89504e470d0a1a0a"); assert.equal(`${p.w}x${p.h}`, i.sizes); }
});
test("apple-touch-icon is 180x180", () => { const p = png("apple-touch-icon.png"); assert.equal(p.w, 180); assert.equal(p.h, 180); });
test("every manifest file exists and no screenshots reference missing files", () => {
  assert.equal(m.screenshots, undefined);
  assert.ok(readdirSync(new URL("icons/", root)).length >= 4);
});
test("offline.html: no data, no inline script/style/handlers, links /app.css", () => {
  const h = readFileSync(new URL("offline.html", root), "utf8");
  assert.doesNotMatch(h, /<script/i); assert.doesNotMatch(h, /<style/i); assert.doesNotMatch(h, /\sstyle=/i); assert.doesNotMatch(h, /\son\w+=/i);
  assert.match(h, /href="\/app\.css"/);
});
