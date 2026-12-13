import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { checkUrl, domainAllowed, extractBylines, fetchArticle, robotsAllows, normalizeAuthors, outletDomains } from "../../../netlify/functions/_lib/bylines.mts";

const page = (n) => readFileSync(new URL(`../../fixtures/articles/${n}.html`, import.meta.url), "utf8");
const outlets = { national: ["wsj.com", "cnbc.com"], trade: ["freightwaves.com"], priority: ["wsj.com"] };
const allowed = outletDomains(outlets);
const H = { "content-type": "text/html" };

test("outletDomains ignores the priority flag list duplicates safely", () => { assert.ok(allowed.includes("wsj.com") && allowed.includes("cnbc.com")); });
test("SSRF: only https + outlet domains, no ports, creds, IPs, lookalikes", () => {
  assert.ok(checkUrl("https://www.wsj.com/a", allowed));
  for (const bad of ["http://wsj.com/a", "https://evil.com/a", "https://wsj.com.evil.com/a", "https://notwsj.com/a", "https://wsj.com:8443/a", "https://u:p@wsj.com/a", "https://127.0.0.1/a", "https://[::1]/a", "file:///etc/passwd", "ftp://wsj.com", "javascript:1", "//wsj.com"]) assert.equal(checkUrl(bad, allowed), null, bad);
  assert.equal(domainAllowed("localhost", ["localhost"]), false);
});
test("JSON-LD authors, meta author, wire, staff, paywalled", () => {
  assert.deepEqual(extractBylines(page("jsonld")).names, ["Dana Fictional", "Lee Imaginary"]);
  assert.deepEqual(extractBylines(page("meta")).names, ["Pat Madeup"]);
  const w = extractBylines(page("wire")); assert.equal(w.wire, true); assert.deepEqual(w.names, []);
  assert.deepEqual(extractBylines(page("staff")).names, []);
  assert.equal(extractBylines(page("paywalled")).note, "byline unavailable");
});
test("hostile metadata yields no instruction text and no markup", () => {
  const r = extractBylines(page("injection"));
  assert.ok(r.names.every((n) => !/[<>]|instructions/i.test(n)), JSON.stringify(r));
});
test("normalizeAuthors: By, and, caps, non-person", () => {
  assert.deepEqual(normalizeAuthors("By JANE DOE and John Q. Public").people, ["Jane Doe", "John Q. Public"]);
  assert.deepEqual(normalizeAuthors("Staff, The Editors, a@b.com").people, []);
});
test("robots.txt rules", () => {
  assert.equal(robotsAllows("User-agent: *\nDisallow: /private/", "/private/x"), false);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /private/\nAllow: /private/ok", "/private/ok"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /", "/a"), false);
  assert.equal(robotsAllows("User-agent: other\nDisallow: /", "/a"), true);
});
const resp = (body, init = {}) => new Response(body, { status: 200, headers: H, ...init });
test("fetch: happy path, no redirect following off-host, never a request for a blocked URL", async () => {
  const calls = [];
  const ok = await fetchArticle("https://www.wsj.com/a", { allowed, fetchImpl: async (u) => { calls.push(u); return u.endsWith("robots.txt") ? new Response("", { status: 404 }) : resp(page("jsonld")); } });
  assert.equal(ok.ok, true);
  const bad = await fetchArticle("https://evil.com/a", { allowed, fetchImpl: async (u) => { calls.push(u); return resp(""); } });
  assert.equal(bad.ok, false); assert.ok(!calls.some((c) => c.includes("evil.com")));
});
test("fetch: redirect to another host refused; same-host redirect followed; loop capped at 2 hops", async () => {
  const off = await fetchArticle("https://wsj.com/a", { allowed, checkRobots: false, fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://cnbc.com/x" } }) });
  assert.deepEqual(off, { ok: false, reason: "redirect to another host" });
  let n = 0;
  const same = await fetchArticle("https://wsj.com/a", { allowed, checkRobots: false, fetchImpl: async () => (n++ === 0 ? new Response(null, { status: 301, headers: { location: "/b" } }) : resp("<html></html>")) });
  assert.equal(same.ok, true);
  let hops = 0;
  const loop = await fetchArticle("https://wsj.com/a", { allowed, checkRobots: false, fetchImpl: async () => { hops++; return new Response(null, { status: 302, headers: { location: "/a" } }); } });
  assert.equal(loop.reason, "too many redirects"); assert.equal(hops, 3); // first request + 2 hops
  const toIp = await fetchArticle("https://wsj.com/a", { allowed, checkRobots: false, fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/x" } }) });
  assert.equal(toIp.ok, false);
});
test("fetch: non-html, oversize and robots-blocked are refused", async () => {
  assert.equal((await fetchArticle("https://wsj.com/a", { allowed, checkRobots: false, fetchImpl: async () => new Response("{}", { headers: { "content-type": "application/json" } }) })).reason, "not html");
  assert.equal((await fetchArticle("https://wsj.com/a", { allowed, checkRobots: false, fetchImpl: async () => resp("x".repeat(1_100_000)) })).reason, "too large");
  const robots = await fetchArticle("https://wsj.com/a", { allowed, fetchImpl: async (u) => (u.endsWith("robots.txt") ? new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }) : resp("hi")) });
  assert.equal(robots.reason, "blocked by robots.txt");
});
test("dev mode rewrites the origin to the mock base after validation", async () => {
  const seen = [];
  await fetchArticle("https://wsj.com/story/jsonld.html", { allowed, checkRobots: false, devBase: "http://127.0.0.1:9999/articles", fetchImpl: async (u) => { seen.push(u); return resp(page("jsonld")); } });
  assert.equal(seen[0], "http://127.0.0.1:9999/articles/story/jsonld.html");
});

test("SSRF: internal-looking hosts never pass even if an outlet list contained them", () => {
  for (const h of ["https://app.netlify.app/a", "https://printer.local/a", "https://db.internal/a", "https://intranet/a"]) assert.equal(checkUrl(h, ["netlify.app", "local", "internal", "intranet"]), null, h);
});
test("robots.txt: fetched once per domain per day, cached in Blobs; errors fail closed; 404 allows", async () => {
  const store = fakeStore(); let robotsCalls = 0;
  const fetchImpl = async (u) => { if (u.endsWith("robots.txt")) { robotsCalls++; return new Response("User-agent: *\nDisallow: /private/", { headers: { "content-type": "text/plain" } }); } return resp("<html></html>"); };
  const opts = { allowed, fetchImpl, robotsCache: { store, day: "2026-12-13" } };
  assert.equal((await fetchArticle("https://wsj.com/a", opts)).ok, true);
  assert.equal((await fetchArticle("https://wsj.com/b", opts)).ok, true);
  assert.equal((await fetchArticle("https://wsj.com/private/c", opts)).reason, "blocked by robots.txt");
  assert.equal(robotsCalls, 1);
  assert.equal((await fetchArticle("https://wsj.com/a", { ...opts, robotsCache: { store, day: "2026-12-14" } })).ok, true); assert.equal(robotsCalls, 2);
  const err = await fetchArticle("https://cnbc.com/a", { allowed, fetchImpl: async (u) => (u.endsWith("robots.txt") ? new Response("no", { status: 500 }) : resp("hi")) });
  assert.equal(err.reason, "blocked by robots.txt");
  const nf = await fetchArticle("https://cnbc.com/a", { allowed, fetchImpl: async (u) => (u.endsWith("robots.txt") ? new Response("", { status: 404 }) : resp("hi")) });
  assert.equal(nf.ok, true);
});
test("byline names: control and bidi characters stripped, long text refused", () => {
  assert.deepEqual(normalizeAuthors("Jane\u202e Doe\u0000").people, ["Jane Doe"]);
  assert.deepEqual(normalizeAuthors(`${"Abc ".repeat(40)}`).people, []);
});
