import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRoute, compile, isRouterLink } from "../../../src/router.js";
import { renderMarkdown, safeHref, escapeHtml } from "../../../src/lib/markdown.js";
import { previewCsv, stripContactColumns, parseCsv } from "../../../src/lib/csv-preview.js";
import { apTime, nextScan, dateLabel, relativeAge } from "../../../src/lib/time.js";
import { createApi, ApiError, isAiPaused } from "../../../src/lib/api-core.js";
import { parseDiff, diffStats, statsText } from "../../../src/lib/diff-lines.js";
import { buildMailto, classifyDraftError, pollDelay, MAILTO_MAX } from "../../../src/pages/draft.js";
import { orderReporters, isTopTier, tierText } from "../../../src/pages/story.js";
import { groupByDate } from "../../../src/pages/coming-up.js";
import { classifyChatError } from "../../../src/pages/agents.js";
import { approveMessage } from "../../../src/components/approve-sheet.js";
import { navIdFor } from "../../../src/components/shell.js";

const R = [{ path: "/" }, { path: "/stories/:id/draft" }, { path: "/stories/:id" }, { path: "/agents/history" }, { path: "/agents/proposals/:id" }, { path: "/agents/:name" }, { path: "/agents" }, { path: "/more/experts" }, { path: "/more" }];

test("router: specific routes win and params decode", () => {
  assert.equal(matchRoute(R, "/agents/history").route.path, "/agents/history");
  assert.equal(matchRoute(R, "/agents/proposals/p_1").params.id, "p_1");
  assert.equal(matchRoute(R, "/agents/orchestrator").route.path, "/agents/:name");
  assert.equal(matchRoute(R, "/stories/a%20b/draft").params.id, "a b");
  assert.equal(matchRoute(R, "/stories/x/").route.path, "/stories/:id");
  assert.equal(matchRoute(R, "/nope"), null);
  assert.ok(compile("/a.b/:x").re.test("/a.b/1") && !compile("/a.b/:x").re.test("/aXb/1"));
});
test("router: full-navigation links are not taken over", () => {
  const a = (href) => ({ getAttribute: (k) => (k === "href" ? href : null), hasAttribute: () => false, target: "" });
  const loc = { origin: "https://x.test" };
  assert.equal(isRouterLink(a("/more"), loc), true);
  for (const h of ["/guide/", "/api/me", "https://evil.test/", "#main", "/.netlify/functions/x"]) assert.equal(isRouterLink(a(h), loc), false, h);
});
test("nav item follows the path", () => {
  assert.equal(navIdFor("/stories/1/draft"), "today"); assert.equal(navIdFor("/agents/history"), "agents");
  assert.equal(navIdFor("/resources"), "more"); assert.equal(navIdFor("/coming-up"), "coming");
});

test("markdown: escape first, no raw HTML", () => {
  const out = renderMarkdown('# T\n\n<script>alert(1)</script> & "q"\n\n- a <b>x</b>\n');
  assert.ok(!/<script|<b>/i.test(out)); assert.match(out, /&lt;script&gt;/); assert.match(out, /<ul><li>a &lt;b&gt;x&lt;\/b&gt;<\/li><\/ul>/);
  assert.ok(!/<h1/.test(out), "first H1 is the page title, skipped");
});
test("markdown: link rules (B5)", () => {
  for (const ok of ["https://example.com/a", "mailto:a@example.edu", "/more", "/guide/"]) assert.equal(safeHref(ok), ok);
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "//evil.test", "/\\evil.test", "http://example.com", "JaVaScRiPt:x", " javascript:x", "https://a b", "/a\nb"]) assert.equal(safeHref(bad), null, bad);
  const out = renderMarkdown("[x](javascript:alert(1)) [y](https://ok.test/?a=1&b=2) [z](//evil.test)");
  assert.ok(!/javascript:|evil/.test(out.replace(/&quot;/g, ""))); assert.match(out, /<a href="https:\/\/ok\.test\/\?a=1&amp;b=2">y<\/a>/);
  assert.equal(escapeHtml(`<>&"'`), "&lt;&gt;&amp;&quot;&#39;");
});

test("csv preview: hides contact columns, counts bad rows, strips for reporters", () => {
  const t = "name,title,email,phone,notes\nAda Example,Prof,ada@example.edu,555,secret\n,Dr,x@example.edu,1,\n";
  const p = previewCsv(t, "experts");
  assert.deepEqual(p.headers, ["name", "title"]); assert.equal(p.good, 1); assert.equal(p.problems[0], "Row 3: name is missing");
  assert.ok(!JSON.stringify(p).includes("ada@example.edu"));
  const r = previewCsv("name,outlet,email\nPat,Reuters,p@example.com\n", "reporters");
  assert.equal(r.ignoredContact, true);
  assert.equal(stripContactColumns("name,outlet,email,Phone\nPat,Reuters,p@x.com,5\n"), "name,outlet\nPat,Reuters\n");
  assert.equal(previewCsv("title\nx\n", "experts").error, "missing-column");
  assert.equal(previewCsv("name\n", "experts").error, "empty");
  assert.equal(previewCsv('name\n"open\n', "experts").error, "unclosed");
  assert.deepEqual(parseCsv('a,b\n"x,1","y ""q"""\n').rows[1], ["x,1", 'y "q"']);
});

test("time: AP style, ET, next scan, labels", () => {
  assert.equal(apTime(new Date("2026-12-14T12:31:00Z")), "7:31 a.m.");
  assert.equal(apTime(nextScan(new Date("2026-12-14T19:10:00Z"))), "2:30 p.m.");
  assert.equal(apTime(nextScan(new Date("2026-12-14T19:40:00Z"))), "3:00 p.m.");
  assert.equal(apTime(nextScan(new Date("2026-12-15T02:10:00Z"))), "10:00 p.m.", "overnight is hourly");
  const now = new Date("2026-12-14T15:00:00Z");
  assert.equal(dateLabel("2026-12-14", now), "Today"); assert.equal(dateLabel("2026-12-15", now), "Tomorrow"); assert.equal(dateLabel("2026-12-18", now), "Fri, Dec 18");
  assert.equal(relativeAge(Date.now() - 2 * 3600000), "2 hours ago");
});

test("api-core: only /api/*, error mapping, offline", async () => {
  const mk = (res) => createApi(async () => res);
  const json = (status, body) => ({ ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => body });
  await assert.rejects(() => mk(json(200, {})).get("https://evil.test/x"), /only \/api/);
  await assert.rejects(() => mk(json(409, { code: "x", message: "m" })).get("/api/a"), (e) => e.status === 409 && e.name === "ApiError");
  await assert.rejects(() => mk(json(503, { code: "offline" })).get("/api/a"), (e) => e.status === 0 && e.code === "offline");
  await assert.rejects(() => createApi(async () => { throw new TypeError("net"); }).get("/api/a"), (e) => e.status === 0);
  assert.deepEqual(await mk(json(200, { a: 1 })).get("/api/a"), { a: 1 });
  assert.equal(new ApiError(401, "sign_in_again", "x").handled, true);
  assert.equal(new ApiError(403, "no_access", "x").handled, true);
  assert.equal(new ApiError(403, "other", "x").handled, false);
  assert.equal(isAiPaused({ message: "AI paused: monthly limit reached" }), true);
});
test("api-core: SSE parsing across chunk splits", async () => {
  const enc = new TextEncoder();
  const chunks = ['data: {"type":"te', 'xt","delta":"A"}\n\nda', 'ta: {"type":"done"}\n\n'];
  let i = 0;
  const res = { ok: true, status: 200, headers: { get: () => "text/event-stream" }, body: { getReader: () => ({ read: async () => (i < chunks.length ? { value: enc.encode(chunks[i++]), done: false } : { done: true }) }) } };
  const ev = [];
  await createApi(async () => res).stream("/api/console/chat", {}, { onEvent: (e) => ev.push(e) });
  assert.deepEqual(ev, [{ type: "text", delta: "A" }, { type: "done" }]);
});

test("diff lines: markers are text and counted", () => {
  const l = parseDiff("--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n ctx");
  assert.deepEqual(l.map((x) => x.kind), ["file", "file", "hunk", "remove", "add", "context"]);
  assert.deepEqual(diffStats(l), { added: 1, removed: 1 }); assert.equal(statsText({ added: 1, removed: 3 }), "1 line added, 3 removed");
});

test("draft: mailto has no recipient and is length-guarded (B8)", () => {
  const u = buildMailto("Subject here", "Line 1\nLine 2 & more");
  assert.match(u, /^mailto:\?subject=Subject%20here&body=Line%201%0ALine%202%20%26%20more$/);
  assert.equal(buildMailto("s", "x".repeat(MAILTO_MAX)), null);
  assert.equal(pollDelay(0), 1000); assert.equal(pollDelay(99), 4000);
  assert.equal(classifyDraftError({ status: 409, message: "Story is sensitive" }), "sensitive");
  assert.equal(classifyDraftError({ status: 429, message: "daily cap" }), "cap");
  assert.equal(classifyDraftError({ status: 400, message: "AI paused: monthly limit reached" }), "paused");
  assert.equal(classifyDraftError({ status: 0 }), "offline");
});
test("story: WSJ always first, sensitive shows nobody", () => {
  const rows = orderReporters([{ name: "A", outlet: "Reuters", tier: 1 }, { name: "B", outlet: "The Wall Street Journal", tier: 0 }], false);
  assert.equal(rows[0].outlet, "The Wall Street Journal");
  const none = orderReporters([{ name: "A", outlet: "Reuters", tier: 1 }], false);
  assert.ok(isTopTier(none[0])); assert.equal(none.length, 2);
  assert.ok(isTopTier({ tier: "Top priority", outlet: "wsj.com" })); assert.ok(isTopTier({ outlet: "wsj.com" })); assert.ok(!isTopTier({ tier: "National", outlet: "reuters.com" }));
  assert.equal(tierText({ tier: "Trade" }), "Trade"); assert.equal(tierText({ tier: 2 }), "Trade");
  assert.deepEqual(orderReporters([{ name: "A" }], true), []);
});
test("coming up groups by date; chat and approve errors map to the exact copy", () => {
  const g = groupByDate([{ date: "2026-12-18T00:00", title: "b" }, { date: "2026-12-16", title: "a" }]);
  assert.deepEqual([...g.keys()], ["2026-12-16", "2026-12-18"]);
  assert.equal(classifyChatError({ message: "AI paused: monthly limit reached" }).text, "AI paused: monthly limit reached.");
  assert.equal(classifyChatError({ message: "AI paused: monthly limit reached" }).retry, false);
  assert.equal(classifyChatError({ status: 429 }).text, "Too many messages. Wait a minute, then try again.");
  assert.equal(approveMessage({ name: "StepUpError", code: "no_factor", message: "Approve needs two-step login. Set up an authenticator app first." }).kind, "noauth");
  assert.equal(approveMessage({ status: 409, code: "being-approved", message: "x" }).text, "This change is already being approved.");
  assert.equal(approveMessage({ status: 409, code: "already_in_progress" }).done, "committing", "underscore codes map the same as hyphen codes");
  assert.match(approveMessage({ status: 429, code: "monthly-limit", message: "x" }).text, /^Monthly limit reached \(10 changes\)/);
  assert.match(approveMessage({ status: 429, code: "monthly_limit" }).text, /^Monthly limit reached/);
  const unk = approveMessage({ status: 502, code: "unknown", message: "GitHub didn't answer" });
  assert.equal(unk.done, "committing"); assert.doesNotMatch(unk.text, /Nothing was changed/);
  for (const c of ["github-forbidden", "github-token", "github-not-configured", "changed", "path-not-allowed", "refused", "stale", "expired", "console_off", "console-off", "step-up", "busy", "github-busy", "not-pending"]) assert.ok(approveMessage({ code: c }).text, c);
  assert.match(approveMessage({ code: "github-forbidden" }).text, /permission or branch protection/);
  assert.equal(approveMessage({ code: "path_not_allowed" }).done, "refused");
  assert.equal(approveMessage({ name: "StepUpError", code: "needs_fresh_login", message: "m" }).kind, "fresh");
});

import { sanitizeInto } from "../../../src/lib/sanitize.js";
// Minimal fake DOM so the allow-list can be tested without a browser.
const T = (v) => ({ nodeType: 3, nodeValue: v });
const E = (name, attrs = {}, ...kids) => ({ nodeType: 1, nodeName: name.toUpperCase(), childNodes: kids, getAttribute: (k) => attrs[k] ?? null });
const fakeDoc = { createTextNode: (v) => T(v), createElement: (n) => { const el = { nodeType: 1, nodeName: n.toUpperCase(), childNodes: [], attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; }, append(c) { this.childNodes.push(c); } }; return el; } };
const ser = (n) => (n.nodeType === 3 ? n.nodeValue : `<${n.nodeName.toLowerCase()}${Object.entries(n.attrs || {}).map(([k, v]) => ` ${k}="${v}"`).join("")}>${n.childNodes.map(ser).join("")}</${n.nodeName.toLowerCase()}>`);

test("sanitize: doctored static page keeps only the allow-list (R3-6)", () => {
  const src = E("article", {}, E("h2", { onclick: "x()", style: "color:red" }, T("Title")),
    E("script", {}, T("alert(1)")), E("iframe", { src: "https://evil.test" }), E("img", { src: "x", onerror: "x()" }),
    E("p", { class: "x", onmouseover: "x()" }, T("hi "), E("strong", {}, T("b")), E("a", { href: "javascript:alert(1)" }, T("bad")), E("a", { href: "https://ok.test/", target: "_blank", onclick: "x()" }, T("ok")), E("a", { href: "//evil.test" }, T("proto"))),
    E("style", {}, T("body{display:none}")), E("div", {}, E("ul", {}, E("li", {}, T("one")))), E("form", { action: "https://evil.test" }, E("input", {})));
  const out = fakeDoc.createElement("div");
  sanitizeInto(out, src, fakeDoc);
  const html = ser(out);
  assert.equal(html, '<div><h2>Title</h2><p>hi <strong>b</strong>bad<a href="https://ok.test/" rel="noopener noreferrer">ok</a>proto</p><ul><li>one</li></ul></div>');
  assert.ok(!/script|iframe|style|onclick|javascript|evil|<img|<form/i.test(html));
});

import { plainProblem, plainWarning, noDelivery, classifyJobFailure, hasPlaceholders } from "../../../src/lib/draft-text.js";
import { expertLabel, isFlaggedExpert } from "../../../src/lib/expert-status.js";
import { rejectReason } from "../../../src/pages/uploads.js";
import { statusBanners } from "../../../src/lib/status.js";
import { hasUnsaved, setUnsaved } from "../../../src/lib/unsaved.js";

test("draft problems and warnings are shown in plain words and never use delivery verbs (CR-2, D-2, D-6)", () => {
  assert.equal(plainProblem("body too long (150 words; limit 120)"), "The body is too long (150 words; the limit is 120).");
  assert.match(plainProblem("contains a quotation: quotes must be placeholders until the expert approves wording"), /Quotes must stay as placeholders/);
  assert.match(plainProblem("offers an exclusive: the owner must decide that"), /your decision/);
  assert.match(plainProblem("missing subject"), /subject line is missing/);
  assert.equal(plainWarning("3 item(s) in [brackets] to confirm before you use it"), "3 items are in [brackets]. Confirm them before you use it.");
  const old = "Check every claim before you " + ["se", "nd"].join("") + " it.";
  assert.equal(noDelivery(old), "Check every claim before you use it it.".replace("use it it", "use it it"));
  assert.doesNotMatch(plainWarning(old), /\bsend|sent\b/i);
  assert.equal(hasPlaceholders("Quote: [quote: pending]"), true); assert.equal(hasPlaceholders("[confirm]"), true); assert.equal(hasPlaceholders("plain"), false);
});
test("job failures route to the right offer (D-3, D-4)", () => {
  assert.equal(classifyJobFailure("Instructor – your call. Confirm to draft anyway."), "expert");
  assert.equal(classifyJobFailure("Needs coaching first. Confirm to draft anyway."), "expert");
  assert.equal(classifyJobFailure("Upload your faculty list first, or no expert matches this story."), "noexpert");
  assert.equal(classifyJobFailure("Daily limit reached (10 pitch drafts). It resets at midnight Eastern time."), "cap");
  assert.equal(classifyJobFailure("Flagged: not for pitching."), "sensitive");
  assert.equal(classifyJobFailure("The draft could not be written. Try again."), "other");
});
test("expert policy labels, status banners, skipped-row sentences, unsaved registry", () => {
  assert.equal(expertLabel({ needsCoaching: true }), "Needs coaching first"); assert.equal(expertLabel({ caseByCase: true }), "Instructor – your call");
  assert.equal(expertLabel({ note: "Ready" }), "Ready"); assert.equal(expertLabel({}), ""); assert.equal(isFlaggedExpert({ needsCoaching: true }), true);
  const b = statusBanners({ newsFeedDelayed: true, aiPaused: true }, () => "3:30 p.m.", () => new Date());
  assert.deepEqual(b.map((x) => x.text), ["News feed delayed. Retrying at 3:30 p.m.", "AI paused: monthly limit reached."]);
  assert.deepEqual(statusBanners(null, () => "", () => new Date()), []);
  assert.equal(rejectReason({ code: "duplicate" }), "This person is listed twice. The first row was kept.");
  assert.equal(rejectReason({ code: "weird", message: "Server words" }), "Server words"); assert.equal(rejectReason({ code: "weird" }), "This row was skipped.");
  setUnsaved("x", true); assert.equal(hasUnsaved(), true); setUnsaved("x", false); assert.equal(hasUnsaved(), false);
});
