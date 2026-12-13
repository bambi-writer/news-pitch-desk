import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SUPABASE_URL_PRODUCTION } from "../../../netlify/functions/_lib/site.mts";

// Ruby R3-2/R3-3: the real host is ONE literal everywhere; the old placeholder is gone outside tests/ and knowledge/.
const root = new URL("../../../", import.meta.url).pathname;
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => f && existsSync(path.join(root, f)));

test("old placeholder host does not appear outside tests/ and knowledge/", () => {
  for (const f of files) {
    if (f.startsWith("tests/") || f.startsWith("knowledge/") || /\.(png|ico|jpg|woff2?)$/.test(f)) continue;
    assert.ok(!readFileSync(path.join(root, f), "utf8").includes("localmockref000000000"), `placeholder found in ${f}`);
  }
});

test("the real host literal is the same in toml, site.mts, bundle default and dev.env", () => {
  assert.equal(SUPABASE_URL_PRODUCTION, "https://qdthkteregcxyclgqikl.supabase.co");
  for (const f of ["netlify.toml", "scripts/bundle.mjs", "tests/mocks/dev.env"]) {
    assert.ok(readFileSync(path.join(root, f), "utf8").includes(SUPABASE_URL_PRODUCTION), f);
  }
});

test("no leftover shadow-site code", () => {
  assert.ok(!existsSync(path.join(root, "scripts/dev-config.mjs")));
  assert.ok(!/dev-config|makeShadowSite/.test(readFileSync(path.join(root, "scripts/dev-mock.mjs"), "utf8")));
});
