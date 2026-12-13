import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../../../public/guide/index.html", import.meta.url), "utf8");

test("guide is CSP-clean: no inline script or style, no handlers, no off-site assets", () => {
  assert.ok(!/<script/i.test(html), "no script tags at all");
  assert.ok(!/<style/i.test(html));
  assert.ok(!/\sstyle\s*=/i.test(html));
  assert.ok(!/\son[a-z]+\s*=/i.test(html));
  for (const m of html.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/gi)) {
    const v = m[1];
    if (/^https:\/\/(www\.weather\.gov|www\.gdeltproject\.org)/.test(v)) continue;
    assert.ok(v.startsWith("/") || v.startsWith("#"), `unexpected link ${v}`);
  }
  assert.ok(!/<link[^>]+href="https?:/i.test(html));
});

test("guide says the app never sends, mentions rollback, the cap and the credits, and has no secrets", () => {
  assert.match(html, /never sends anything/i);
  assert.match(html, /Publish deploy/);
  assert.match(html, /\$10 a month/);
  assert.match(html, /15 credits/);
  assert.match(html, /weather\.gov/);
  assert.match(html, /GDELT/);
  assert.ok(!/sk-ant-|ghp_|github_pat_|sb_secret_|BEGIN [A-Z ]*KEY/.test(html));
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<h1>/);
});
