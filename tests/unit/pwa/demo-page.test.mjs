// Public /demo page (owner request 2026-12-13): made-up data only, no network, no sign-in code, CSP unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { createDemoApi } from "../../../src/demo/api.js";
import { demoData, DEMO_BANNER } from "../../../src/demo/data.js";
import { toDemoPath, isDemoPath } from "../../../src/demo/paths.js";
import { isRouterLink } from "../../../src/router.js";
import { keywordSensitivity } from "../../../netlify/functions/_lib/sensitivity.mts";

const root = new URL("../../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");

test("demo bundle never pulls in sign-in code, the real API client, Supabase or the console", async () => {
  const r = await build({ entryPoints: [join(root, "src/demo/main.js")], bundle: true, format: "esm", write: false, metafile: true, logLevel: "silent" });
  const inputs = Object.keys(r.metafile.inputs);
  assert.ok(inputs.some((f) => f.endsWith("src/pages/today.js")), "reuses the real Today screen");
  for (const f of inputs) {
    assert.ok(!/src\/auth\//.test(f), `imports auth: ${f}`);
    assert.ok(!/src\/api\.js$/.test(f), `imports the real API client: ${f}`);
    assert.ok(!/supabase/i.test(f), `imports Supabase: ${f}`);
    assert.ok(!/console\.js$|src\/pages\/(agents|uploads|more)\.js$/.test(f), `imports a private screen: ${f}`);
  }
  const out = r.outputFiles[0].text;
  assert.ok(!/supabase/i.test(out), "no Supabase reference in the demo bundle");
  assert.ok(!/\b(window|globalThis|self)\.fetch\(|\bfetch\(\s*["'`]|XMLHttpRequest\(|WebSocket\(|EventSource\(|sendBeacon\(/.test(out), "no network call in the demo bundle (loadInto's own fetch option is a local callback)");
});

test("built public/demo.js (if built) has no Supabase host, key constant or fetch call", () => {
  const p = join(root, "public/demo.js");
  if (!existsSync(p)) return;
  const t = readFileSync(p, "utf8");
  assert.ok(!/supabase|sb_publishable_|qdthkteregcxyclgqikl/i.test(t));
  assert.ok(!/\b(window|globalThis|self)\.fetch\(|\bfetch\(\s*["'`]|XMLHttpRequest\(|WebSocket\(|EventSource\(|sendBeacon\(/.test(t));
});

test("demo API answers Today, Story and Draft from bundled data and never uses the network", async () => {
  const realFetch = globalThis.fetch;
  let netCalls = 0;
  globalThis.fetch = () => { netCalls++; throw new Error("network used"); };
  try {
    const api = createDemoApi({ delayMs: 0 });
    const today = await api.get("/api/stories?view=today");
    assert.equal(today.stories.length, 5);
    const id = today.stories[0].id;
    const detail = await api.get(`/api/stories/${id}`);
    assert.equal(detail.story.id, id);
    assert.ok(detail.experts.length >= 1 && detail.reporters.length >= 1);
    assert.deepEqual(await api.get("/api/status"), { newsFeedDelayed: false, aiPaused: false });
    for (const s of today.stories) {
      const job = await api.post("/api/pitch-drafts", { storyId: s.id, variant: "full" });
      const j = await api.get(`/api/jobs/${job.jobId}`);
      assert.equal(j.status, "succeeded");
      assert.ok(j.result.subject && j.result.body);
    }
    for (const bad of ["/api/console/agents", "/api/me", "/api/experts", "/api/reporters", "/api/stories/real-id", "/api/jobs/x"]) {
      await assert.rejects(api.get(bad), (e) => e.name === "ApiError" && e.status === 404, bad);
    }
    await assert.rejects(api.post("/api/console/approve", {}), (e) => e.status === 404);
    await assert.rejects(api.post("/api/pitch-drafts", { storyId: "real-id" }), (e) => e.status === 404);
    await assert.rejects(api.stream("/api/console/chat", {}, {}), (e) => e.status === 404);
    assert.equal(netCalls, 0, "no network call");
  } finally { globalThis.fetch = realFetch; }
});

test("demo data is clearly made up and never newsjacks tragedy", () => {
  const d = demoData(Date.parse("2026-12-13T15:00:00Z"));
  const text = JSON.stringify(d);
  for (const m of text.matchAll(/https?:\/\/([^/"]+)/g)) assert.equal(m[1], "example.com", `only example.com links: ${m[1]}`);
  assert.ok(!/@|mailto:|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.test(text), "no emails or phone numbers");
  assert.ok(!/wsj|wall street|new york times|reuters|bloomberg|associated press|miami herald|sun sentinel/i.test(text), "no real outlets");
  for (const s of d.stories) {
    assert.match(s.title, /\(fictional\)$/);
    assert.equal(s.sensitive, false);
    assert.equal(keywordSensitivity(`${s.title} ${s.angle}`).level, "none", `the app's own sensitivity filter passes it: ${s.title}`);
    assert.ok(!/death|dead|dies|killed|fire|shooting|crash|storm|hurricane|flood|disaster|injur|layoff|bankrupt|victim/i.test(`${s.title} ${s.angle}`), s.title);
  }
  for (const det of Object.values(d.details)) for (const e of det.experts) assert.match(e.title, /\(fictional\)/);
  for (const dr of Object.values(d.drafts)) assert.ok(/Maria/.test(dr.body) && /demo persona/.test(dr.body), "drafts signed by the demo persona");
  assert.equal(DEMO_BANNER, "Demo with made-up data. Nothing here is real or sent.");
});

test("demo HTML is CSP-clean: one external module script (/demo.js), never /app.js, no inline code", () => {
  const html = read("public/demo/index.html");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  assert.match(scripts[0][1], /type="module" src="\/demo\.js"/);
  assert.equal(scripts[0][2].trim(), "");
  assert.ok(!/\/app\.js|\/console\.js|supabase/i.test(html));
  assert.ok(!/\sstyle=|<style|\son[a-z]+=/i.test(html));
  assert.ok(html.includes("Demo with made-up data. Nothing here is real or sent."));
  assert.ok(!/rel="manifest"/.test(html), "the demo is not an install entry point");
});

test("netlify.toml: /demo/* rule sits above the SPA fallback; CSP still has one Supabase host and no new hosts", () => {
  const t = read("netlify.toml");
  const demo = t.indexOf('from = "/demo/*"'), spa = t.indexOf('from = "/*"');
  assert.ok(demo > 0 && demo < spa);
  assert.match(t, /from = "\/demo\/\*"\s*\n\s*to = "\/demo\/index\.html"\s*\n\s*status = 200/);
  const csp = /Content-Security-Policy = "([^"]+)"/.exec(t)[1];
  assert.equal(csp, "default-src 'self'; script-src 'self'; connect-src 'self' https://qdthkteregcxyclgqikl.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
});

test("demo links stay inside the demo; the app router hands /demo to the browser", () => {
  assert.equal(toDemoPath("/"), "/demo/");
  assert.equal(toDemoPath("/stories/demo-ports"), "/demo/stories/demo-ports");
  assert.equal(toDemoPath("/stories/demo-ports/draft?start=1"), "/demo/stories/demo-ports/draft?start=1");
  for (const keep of ["/more/experts", "/agents", "/guide/", "/login", "https://example.com/x", "/stories/a/b/c"]) assert.equal(toDemoPath(keep), keep);
  assert.ok(isDemoPath("/demo") && isDemoPath("/demo/") && isDemoPath("/demo/stories/x") && !isDemoPath("/demonstrate"));
  const loc = { origin: "https://site.test" };
  const a = (href) => ({ getAttribute: (k) => (k === "href" ? href : null), hasAttribute: () => false, target: "" });
  assert.equal(isRouterLink(a("/demo/"), loc), false);
  assert.equal(isRouterLink(a("/demo"), loc), false);
  assert.equal(isRouterLink(a("/stories/x"), loc), true);
});

test("login screen, guide and How it works link to the demo", () => {
  assert.match(read("src/auth/screens.js"), /h\("a", \{ href: "\/demo\/" \}, "See a demo"\)/);
  assert.match(read("public/guide/index.html"), /<a href="\/demo\/">See a demo<\/a>/);
  assert.match(read("src/content/how-it-works.md"), /\[See a demo\]\(\/demo\/\)/);
});
