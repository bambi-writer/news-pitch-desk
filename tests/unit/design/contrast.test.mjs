import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../../src/styles/tokens.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// ---- colour maths (WCAG 2.x) ----
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (fg, a, bg) => fg.map((c, i) => c * a + bg[i] * (1 - a));

// ---- read tokens: light = first :root block, dark = block inside the dark media query ----
function block(text, start) { let d = 0, i = text.indexOf("{", start); const s = i; for (; i < text.length; i++) { if (text[i] === "{") d++; if (text[i] === "}" && --d === 0) return text.slice(s + 1, i); } }
function read(body) {
  const t = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) t[m[1]] = rgb(m[2]);
  for (const m of body.matchAll(/--([\w-]+):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/g)) t[m[1]] = { rgb: [+m[2], +m[3], +m[4]], a: +m[5] };
  return t;
}
const light = read(block(css, css.indexOf(":root")));
const darkMedia = css.indexOf("@media (prefers-color-scheme: dark)");
const dark = { ...light, ...read(block(css, css.indexOf(":root", darkMedia))) };

const TEXT = [ // [fg, bg, min]
  ["label", "bg-base", 4.5], ["label", "bg-elevated", 4.5],
  ["label-secondary", "bg-base", 4.5], ["label-secondary", "bg-elevated", 4.5],
  ["accent", "bg-elevated", 4.5], ["accent", "bg-base", 4.5], ["on-accent", "accent", 4.5], ["on-accent", "accent-pressed", 4.5],
  ["status-sensitive", "bg-elevated", 4.5], ["status-sensitive", "bg-base", 4.5],
  ["status-hot", "bg-elevated", 4.5], ["status-ok", "bg-elevated", 4.5],
  ["badge-sensitive-fg", "badge-sensitive-bg", 4.5], ["badge-wsj-fg", "badge-wsj-bg", 4.5],
  ["badge-new-fg", "badge-new-bg", 4.5], ["badge-info-fg", "badge-info-bg", 4.5],
  ["label", "diff-add-bg", 4.5], ["label", "diff-remove-bg", 4.5], ["label", "diff-hunk-bg", 4.5], ["label-secondary", "diff-hunk-bg", 4.5],
  ["label", "glass-solid", 4.5], ["accent", "glass-solid", 4.5],
  ["label-secondary", "bg-base", 4.5],
  // UI components and focus ring need 3:1 against the surfaces they sit on
  ["focus", "bg-base", 3], ["focus", "bg-elevated", 3], ["label-secondary", "bg-elevated", 3], ["accent", "bg-elevated", 3],
  ["separator", "bg-elevated", 1.2], // decorative only; never carries meaning
];

test("known values: black on white is 21:1", () => assert.equal(Math.round(ratio([0, 0, 0], [255, 255, 255])), 21));

for (const [mode, t] of [["light", light], ["dark", dark]]) {
  for (const [fg, bg, min] of TEXT) {
    test(`${mode}: ${fg} on ${bg} >= ${min}:1`, () => {
      assert.ok(t[fg] && t[bg], `missing token ${fg} or ${bg}`);
      const r = ratio(t[fg], t[bg]);
      assert.ok(r >= min, `${r.toFixed(2)}:1`);
    });
  }

  // Glass: worst case is the fill over a pure black OR pure white backdrop.
  for (const [name, fg] of [["label", "label"], ["accent (active tab)", "accent"]]) {
    for (const [bn, backdrop] of [["black", [0, 0, 0]], ["white", [255, 255, 255]]]) {
      test(`${mode}: ${name} on glass over ${bn} backdrop >= 4.5:1`, () => {
        const g = t["glass-fill"];
        const eff = over(g.rgb, g.a, backdrop);
        const r = ratio(t[fg], eff);
        assert.ok(r >= 4.5, `${r.toFixed(2)}:1`);
      });
    }
  }
}

test("glass tokens exist in both modes with alpha", () => {
  for (const t of [light, dark]) assert.ok(t["glass-fill"].a > 0.7 && t["glass-fill"].a < 1);
});

test("css files have no external @import or url(http", () => {
  for (const f of ["tokens", "glass", "components", "pages"]) {
    const s = readFileSync(new URL(`../../../src/styles/${f}.css`, import.meta.url), "utf8");
    assert.ok(!/@import|url\(\s*["']?https?:/i.test(s), f);
  }
});

test("reduced transparency and reduced motion fallbacks are present", () => {
  const g = readFileSync(new URL("../../../src/styles/glass.css", import.meta.url), "utf8");
  assert.match(g, /prefers-reduced-transparency: reduce/);
  assert.match(g, /prefers-reduced-motion: reduce/);
  assert.match(g, /@supports not/);
});
