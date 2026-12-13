// src/auth pure logic in Node: return paths (B5, OA-1/2), QR rebuild (B1), otpauth link (B1), stepUp mapping (STEP-20/21),
// token hint. DOM screens are covered by Quartz's e2e (BR rows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

globalThis.location ??= { origin: "https://news-pitch-desk.netlify.app", pathname: "/", search: "" };
const { safeReturnPath, isAuthPath } = await import("../../../src/auth/paths.js");
const { parseQrSvg, safeOtpauthUri, groupSecret, QR_PREFIX } = await import("../../../src/auth/qr.js");
const { stepUp, StepUpError } = await import("../../../src/auth/stepup.js");
const { hasPrimarySignIn, readTokenHint } = await import("../../../src/auth/client.js");
const { mintToken } = await import("../../mocks/supabase.mjs");

const O = "https://news-pitch-desk.netlify.app";

test("B5 / OA-1 / OA-2 return path: only same-origin single-slash paths; auth screens never", () => {
  assert.equal(safeReturnPath("/stories/abc?x=1#y", O), "/stories/abc?x=1#y");
  assert.equal(safeReturnPath("/agents", O), "/agents");
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "\\\\evil.example", "/%2f%2fevil.example/../x".slice(0, 0) || "//%2f", "javascript:alert(1)",
    "data:text/html,x", "https:evil.example", "/\u0000x", " /x", "\t/x", "/x\n", "x".repeat(600), "", null, 42, "/login", "/auth/callback", "/two-step", "/session-expired"]) {
    assert.equal(safeReturnPath(bad, O), null, JSON.stringify(bad));
  }
  assert.equal(safeReturnPath("/%2f%2fevil.example", O), "/%2f%2fevil.example"); // stays a same-origin path
  assert.ok(isAuthPath("/auth/callback") && isAuthPath("/two-step/code") && !isAuthPath("/agents"));
});

// ---- tiny strict XML reader for the QR tests (test-only stand-in for DOMParser) ----
function miniParse(text) {
  const root = { localName: "#doc", children: [], attrs: {} };
  const stack = [root];
  const all = [];
  const re = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|<\?[^>]*\?>|<!--[\s\S]*?-->/g;
  let m, last = 0, bad = false;
  while ((m = re.exec(text))) {
    if (text.slice(last, m.index).trim()) bad = true;
    last = re.lastIndex;
    if (!m[2]) continue;
    if (m[1]) { const top = stack.pop(); if (!top || top.localName !== m[2]) bad = true; continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = a[2];
    const el = { localName: m[2], attrs, children: [] };
    stack.at(-1).children.push(el);
    if (stack.length > 1) all.push(el);
    if (!m[4]) stack.push(el);
  }
  if (text.slice(last).trim() || stack.length !== 1) bad = true;
  const wrap = (e) => ({ localName: e.localName, tagName: e.localName, getAttribute: (n) => (n in e.attrs ? e.attrs[n] : null),
    getElementsByTagName: (n) => all.filter((x) => n === "*" || x.localName === n).map(wrap) });
  if (bad || root.children.length !== 1) return { documentElement: wrap({ localName: "parsererror", attrs: {}, children: [] }), getElementsByTagName: (n) => (n === "parsererror" ? [1] : []) };
  return { documentElement: wrap(root.children[0]), getElementsByTagName: (n) => (n === "parsererror" ? [] : all.filter((x) => n === "*" || x.localName === n)) };
}
function goqrsvg(n = 21, block = 3) { // same shape as Supabase's goqrsvg output: one rect per module, black or white
  let s = `<?xml version="1.0"?>\n<svg width="${n * block}" height="${n * block}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">\n`;
  let black = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const on = (x * 7 + y * 3) % 5 < 2; if (on) black++;
    s += `<rect x="${x * block}" y="${y * block}" width="${block}" height="${block}" style="fill:${on ? "black" : "white"};stroke:none" />\n`;
  }
  return { svg: s + "</svg>\n", black };
}

test("B1 QR: goqrsvg fixture → exactly N black modules, geometry kept", () => {
  const { svg, black } = goqrsvg();
  const m = parseQrSvg(QR_PREFIX + svg, miniParse);
  assert.ok(m);
  assert.equal(m.blocks.length, black);
  assert.equal(m.module, 3); assert.equal(m.width, 63); assert.equal(m.height, 63);
});

test("B1 QR: hostile or odd SVG → null (fall back to the key)", () => {
  const ok = goqrsvg(5).svg;
  const inject = (extra) => ok.replace("</svg>", `${extra}</svg>`);
  const cases = [
    inject('<script>alert(1)</script>'), inject('<foreignObject width="1" height="1"></foreignObject>'),
    inject('<image href="https://evil.example/x.png" width="1" height="1" />'), inject("<style>rect{fill:red}</style>"),
    inject('<rect x="0" y="0" width="3" height="3" style="fill:black;stroke:none" onload="alert(1)" />'.replace(' onload="alert(1)"', "") + '<g></g>'),
    ok.replace('style="fill:black;stroke:none"', 'style="fill:red;stroke:none"'),
    ok.replace('style="fill:black;stroke:none"', 'style="fill:black;stroke:none;background:url(x)"'),
    ok.replace(/x="3"/, 'x="99999"'), ok.replace(/x="3"/, 'x="-3"'), ok.replace(/x="3"/, 'x="3.5"'),
    ok.replace(/width="3"/, 'width="4"'),
    "<svg>" + '<rect x="0" y="0" width="1" height="1" style="fill:black;stroke:none" />'.repeat(10001) + "</svg>",
    "<html><body/></html>", "<svg><rect", "",
  ];
  for (const [i, c] of cases.entries()) assert.equal(parseQrSvg(QR_PREFIX + c, miniParse), null, `case ${i}`);
  assert.equal(parseQrSvg("data:image/svg+xml;base64," + ok, miniParse), null);
  assert.equal(parseQrSvg(QR_PREFIX + ok, () => { throw new Error("parser blew up"); }), null);
  assert.equal(parseQrSvg(QR_PREFIX + "x".repeat(200 * 1024 + 1), miniParse), null);
});

test("B1 otpauth link only when it parses as otpauth://totp with the same secret", () => {
  const s = "JBSWY3DPEHPK3PXP";
  assert.ok(safeOtpauthUri(`otpauth://totp/News%20Pitch%20Desk:owner?secret=${s}&issuer=News%20Pitch%20Desk`, s));
  for (const bad of [`javascript:alert(1)//?secret=${s}`, `https://evil.example/?secret=${s}`, `otpauth://hotp/x?secret=${s}`,
    "otpauth://totp/x?secret=OTHER", "not a url", null]) assert.equal(safeOtpauthUri(bad, s), null, String(bad));
  assert.equal(groupSecret("ABCDEFGHIJKLMN"), "ABCD EFGH IJKL MN");
});

test("B1 static: auth code never uses inner-HTML style sinks or <img src=data:>", async () => {
  const dir = new URL("../../../src/auth/", import.meta.url);
  for (const f of await readdir(dir)) {
    const src = await readFile(new URL(f, dir), "utf8");
    assert.ok(!/\.innerHTML|outerHTML|insertAdjacentHTML|importNode|document\.write|\beval\(|new Function\(/.test(src), f);
    assert.ok(!/src\s*[:=]\s*[^;\n]*qr_code/.test(src), `${f}: QR data URL used as a src`);
    assert.ok(!/localStorage\.setItem|console\.(log|info|debug)\(/.test(src), `${f}: storage write or console logging`);
  }
});

function fakeClient({ factors = [{ id: "f1", status: "verified" }], verifyError = null, token } = {}) {
  return { auth: {
    mfa: { listFactors: async () => ({ data: { totp: factors, all: factors }, error: null }), challengeAndVerify: async () => ({ error: verifyError }) },
    getSession: async () => ({ data: { session: token ? { access_token: token } : null } }),
    signOut: async () => ({ error: null }),
  } };
}
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PID = "p_ABCDEFGHIJKLMNOPQRST";

test("stepUp: success returns the token; sends only {proposalId}, never the code", async () => {
  let sent;
  const t = await stepUp(PID, "123 456", { client: fakeClient({ token: "a.b.c" }), fetchImpl: async (u, init) => { sent = { u, init }; return new Response(JSON.stringify({ stepUpToken: "T".repeat(43) }), { status: 200 }); } });
  assert.equal(t, "T".repeat(43));
  assert.equal(sent.u, "/api/auth/step-up");
  assert.deepEqual(JSON.parse(sent.init.body), { proposalId: PID });
  assert.equal(sent.init.headers.authorization, "Bearer a.b.c");
  assert.equal(sent.init.credentials, "omit");
});

test("stepUp error mapping: no factor (STEP-20), bad format, wrong code, 429, stale (STEP-21b), console off, not pending", async () => {
  const code = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof StepUpError); return e.code; } return "ok"; };
  assert.equal(await code(stepUp(PID, "123456", { client: fakeClient({ factors: [] }) })), "no_factor");
  assert.equal(await code(stepUp(PID, "12345", { client: fakeClient() })), "invalid_code_format");
  assert.equal(await code(stepUp("bad", "123456", { client: fakeClient() })), "not_pending");
  assert.equal(await code(stepUp(PID, "123456", { client: fakeClient({ verifyError: { status: 422 } }) })), "wrong_code");
  assert.equal(await code(stepUp(PID, "123456", { client: fakeClient({ verifyError: { status: 429 } }) })), "rate_limited");
  const c = fakeClient({ token: "a.b.c" });
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(403, { code: "stale_totp" }) })), "needs_fresh_login");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(503, { code: "console_off" }) })), "console_off");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(409, { code: "not_pending" }) })), "not_pending");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(429, {}) })), "rate_limited");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: async () => { throw new TypeError("net"); } })), "unavailable");
  assert.equal(new StepUpError("needs_fresh_login").message, "For your security, log out and log in again, then approve.");
});

test("token hint (UI only): primary sign-in = password or oauth, as the server", () => {
  const now = Math.floor(Date.now() / 1000);
  assert.equal(hasPrimarySignIn(mintToken({ amr: [{ method: "password", timestamp: now }] })), true);
  assert.equal(hasPrimarySignIn(mintToken({ amr: [{ method: "oauth", timestamp: now }] })), true);
  assert.equal(hasPrimarySignIn(mintToken({ amr: [{ method: "otp", timestamp: now }] })), false);
  assert.equal(readTokenHint("garbage").aal, "aal1");
});

// ---- Wave 4: G3-3 expired / monthly_limit codes; G3-1 consoleSwitch + getConsoleSwitch ----
const { consoleSwitch, getConsoleSwitch, STEP_UP_MESSAGES } = await import("../../../src/auth/stepup.js");

test("W4 G3-3: stepUp maps 410 → expired, 429 monthly_limit → monthly_limit, plain 429 → rate_limited, 404 → not_pending, 400 → bad_request", async () => {
  const code = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof StepUpError); return e.code; } return "ok"; };
  const c = fakeClient({ token: "a.b.c" });
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(410, { code: "expired" }) })), "expired");
  assert.equal(new StepUpError("expired").message, "This request expired. Ask the agent again.");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(429, { code: "monthly_limit" }) })), "monthly_limit");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(429, {}) })), "rate_limited");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(404, { code: "not_found" }) })), "not_pending");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(409, { code: "refused" }) })), "not_pending");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(400, { code: "bad_request" }) })), "bad_request");
  assert.equal(await code(stepUp(PID, "123456", { client: c, fetchImpl: reply(418, {}) })), "unavailable"); // unknown → fail closed
  for (const k of Object.keys(STEP_UP_MESSAGES)) assert.equal(new StepUpError(k).code, k);
});

test("W4 G3-1: consoleSwitch(false) needs no code; consoleSwitch(true, code) verifies TOTP first and never sends the code", async () => {
  let sent = [];
  const fetchImpl = async (u, init) => { sent.push({ u, init }); return new Response(JSON.stringify({ enabled: JSON.parse(init.body).enabled, effective: true }), { status: 200 }); };
  let verified = 0;
  const client = fakeClient({ token: "a.b.c" });
  client.auth.mfa.challengeAndVerify = async () => { verified++; return { error: null }; };
  assert.deepEqual(await consoleSwitch(false, undefined, { client, fetchImpl }), { enabled: false, effective: true });
  assert.equal(verified, 0);
  assert.equal(sent[0].u, "/api/auth/console-switch");
  assert.deepEqual(JSON.parse(sent[0].init.body), { enabled: false });
  assert.equal(sent[0].init.headers.authorization, "Bearer a.b.c");
  assert.equal(sent[0].init.credentials, "omit");
  assert.equal(sent[0].init.redirect, "error");
  assert.deepEqual(await consoleSwitch(true, "123 456", { client, fetchImpl }), { enabled: true, effective: true });
  assert.equal(verified, 1);
  assert.ok(!sent[1].init.body.includes("123456") && !sent[1].init.body.includes("123 456"));
  const code = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof StepUpError); return e.code; } return "ok"; };
  assert.equal(await code(consoleSwitch(true, "12", { client, fetchImpl })), "invalid_code_format");
  assert.equal(await code(consoleSwitch(true, "123456", { client: fakeClient({ factors: [], token: "a.b.c" }), fetchImpl })), "no_factor");
  assert.equal(await code(consoleSwitch(true, "123456", { client: fakeClient({ token: "a.b.c", verifyError: { status: 422 } }), fetchImpl })), "wrong_code");
  assert.equal(await code(consoleSwitch(true, "123456", { client, fetchImpl: reply(403, { code: "stale_totp" }) })), "needs_fresh_login");
  assert.equal(await code(consoleSwitch("yes", "123456", { client, fetchImpl })), "bad_request");
  assert.equal(await code(consoleSwitch(false, undefined, { client, fetchImpl: reply(200, { nope: 1 }) })), "unavailable");
});

test("W4 G3-1: getConsoleSwitch reads {enabled, effective, envEnabled} with GET and no body", async () => {
  let sent;
  const r = await getConsoleSwitch({ client: fakeClient({ token: "a.b.c" }), fetchImpl: async (u, init) => { sent = { u, init }; return new Response(JSON.stringify({ enabled: true, effective: false, envEnabled: false }), { status: 200 }); } });
  assert.deepEqual(r, { enabled: true, effective: false, envEnabled: false });
  assert.equal(sent.init.method, "GET");
  assert.equal(sent.init.body, undefined);
  assert.equal(sent.init.headers["content-type"], undefined);
});
