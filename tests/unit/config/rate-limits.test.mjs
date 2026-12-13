import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// A13: the Free plan allows 2 rate-limit rules: auth-stepup.mts and console-chat.mts, and no others.
const dir = new URL("../../../netlify/functions/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => /\.m?[tj]s$/.test(f));
const withRule = files.filter((f) => /\brateLimit\s*:/.test(readFileSync(path.join(dir, f), "utf8")));

test("only auth-stepup.mts and console-chat.mts carry a rateLimit config", () => {
  for (const f of withRule) assert.ok(["auth-stepup.mts", "console-chat.mts"].includes(f), `unexpected rateLimit in ${f}`);
  assert.ok(withRule.length <= 2);
});

test("when both entry points exist, exactly two rules (the final gate)", () => {
  const both = ["auth-stepup.mts", "console-chat.mts"].every((f) => files.includes(f));
  if (!both) return; // Wave 2 in progress: Garnet and Topaz have not landed both files yet
  assert.deepEqual([...withRule].sort(), ["auth-stepup.mts", "console-chat.mts"]);
  for (const f of withRule) {
    const n = (readFileSync(path.join(dir, f), "utf8").match(/\brateLimit\s*:/g) || []).length;
    assert.equal(n, 1, f);
  }
});

test("function schedules and background names live in function files, not netlify.toml", () => {
  const toml = readFileSync(new URL("../../../netlify.toml", import.meta.url), "utf8");
  assert.ok(!/schedule\s*=|rateLimit/.test(toml));
});
