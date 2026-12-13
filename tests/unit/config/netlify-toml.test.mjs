import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SUPABASE_URL_PRODUCTION } from "../../../netlify/functions/_lib/site.mts";

const text = readFileSync(new URL("../../../netlify.toml", import.meta.url), "utf8");
const cfg = parseToml(text);

// Minimal TOML reader for this file's shape (tables, array tables, string values), so no dependency is needed.
function parseToml(src) {
  const root = {}; let cur = root;
  for (const raw of src.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    let m;
    if ((m = /^\[\[([\w.]+)\]\]$/.exec(line))) {
      const parts = m[1].split("."); let o = root;
      for (const p of parts.slice(0, -1)) o = Array.isArray(o[p]) ? o[p].at(-1) : (o[p] ??= {});
      const last = parts.at(-1); (o[last] ??= []).push({}); cur = o[last].at(-1);
    } else if ((m = /^\[([\w."-]+)\]$/.exec(line))) {
      let o = root;
      for (const p of m[1].split(".")) o = Array.isArray(o[p]) ? o[p].at(-1) : (o[p] ??= {});
      cur = o;
    } else if ((m = /^([\w"-]+)\s*=\s*(.*)$/.exec(line))) {
      let v = m[2]; v = /^"(.*)"$/.test(v) ? v.slice(1, -1) : v;
      cur[m[1]] = /^\d+$/.test(v) ? Number(v) : v;
    } else throw new Error("unparsed line: " + line);
  }
  return root;
}

const headers = Object.fromEntries(cfg.headers.map((h) => [h.for, h.values]));
const SUPA = process.env.SUPABASE_URL || SUPABASE_URL_PRODUCTION;

test("build and functions", () => {
  assert.equal(cfg.build.publish, "public");
  assert.equal(cfg.build.command, "npm run build");
  assert.equal(cfg.functions.directory, "netlify/functions");
  assert.equal(cfg.functions.node_bundler, "esbuild");
});

test("CSP is exactly the doc 07 section 3.5 shape with the Supabase origin", () => {
  assert.equal(
    headers["/*"]["Content-Security-Policy"],
    `default-src 'self'; script-src 'self'; connect-src 'self' ${SUPA}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  );
  assert.ok(!/unsafe-|data:|\*/.test(headers["/*"]["Content-Security-Policy"]));
});

test("production CSP names the real Supabase host, never the mock placeholder", () => {
  assert.equal(SUPABASE_URL_PRODUCTION, "https://qdthkteregcxyclgqikl.supabase.co");
  assert.ok(headers["/*"]["Content-Security-Policy"].includes(SUPABASE_URL_PRODUCTION));
  assert.ok(!text.includes("localmockref"));
});

test("security headers", () => {
  const h = headers["/*"];
  assert.equal(h["X-Robots-Tag"], "noindex");
  assert.equal(h["X-Content-Type-Options"], "nosniff");
  assert.equal(h["Referrer-Policy"], "same-origin"); // doc 07 section 6 (B15)
  assert.equal(h["Permissions-Policy"], "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  assert.ok(h["Permissions-Policy"]);
  assert.equal(headers["/sw.js"]["Cache-Control"], "no-cache");
  assert.equal(headers["/manifest.webmanifest"]["Cache-Control"], "no-cache");
  assert.equal(headers["/manifest.webmanifest"]["Content-Type"], "application/manifest+json");
});

test("SPA fallback does not force and does not name /api", () => {
  const r = cfg.redirects.find((x) => x.from === "/*");
  assert.equal(r.to, "/index.html"); assert.equal(r.status, 200);
  assert.ok(!("force" in r));
  const api = cfg.redirects.find((x) => x.from === "/api/*");
  assert.equal(api.to, "/api-not-found.json"); assert.equal(api.status, 404); assert.ok(!("force" in api));
  assert.ok(cfg.redirects.indexOf(api) < cfg.redirects.indexOf(r), "api rule above the catch-all");
  assert.ok(!cfg.redirects.some((x) => /^\/guide/.test(x.from)));
});

test("no env values, no secrets, no function schedules in the toml", () => {
  assert.deepEqual(Object.keys(cfg.build.environment), ["NODE_VERSION"]);
  assert.ok(!/ANTHROPIC|GITHUB_TOKEN|RESEND|FRED_API|SESSION_SECRET|service_role|sb_secret|sk-ant|ghp_/i.test(text));
  assert.ok(!/schedule\s*=/.test(text));
});
