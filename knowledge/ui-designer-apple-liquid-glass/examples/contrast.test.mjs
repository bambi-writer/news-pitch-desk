import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contrast, readTokens } from "./contrast.mjs";

const { light, dark } = readTokens(readFileSync(new URL("./tokens.css", import.meta.url), "utf8"));
const PAIRS = [
  ["label", "bg-base", 4.5], ["label", "bg-elevated", 4.5],
  ["label-secondary", "bg-elevated", 4.5], ["label-secondary", "bg-base", 4.5],
  ["accent", "bg-elevated", 4.5], ["on-accent", "accent", 4.5],
  ["status-sensitive", "bg-elevated", 4.5], ["status-hot", "bg-elevated", 4.5],
  ["separator", "bg-elevated", 1.2], // decorative only; never carries meaning
];

test("known values: black on white is 21:1", () => assert.equal(Math.round(contrast("#000000", "#ffffff")), 21));
for (const [mode, t] of [["light", light], ["dark", dark]])
  for (const [fg, bg, min] of PAIRS)
    test(`${mode}: ${fg} on ${bg} ≥ ${min}:1`, () => {
      const r = contrast(t[fg], t[bg]);
      assert.ok(r >= min, `${r.toFixed(2)}:1`);
    });
