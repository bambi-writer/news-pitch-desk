// Wave 4 (Diamond A-1..A-8) checks that need no browser: offlineBanner follows online/offline events and cleans up;
// static checks on src/auth/screens.js. Full screen behaviour stays in Quartz's e2e (BR rows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// minimal fake DOM + window events (only what dom.js uses)
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) { super(); this.tag = tag; this.attrs = {}; this.children = []; this.hidden = false; this.isConnected = false; this.dataset = {}; this.className = ""; }
  setAttribute(k, v) { this.attrs[k] = v; } removeAttribute(k) { delete this.attrs[k]; }
  append(...c) { this.children.push(...c); } addEventListener() {}
}
globalThis.Node = FakeNode;
globalThis.document = { createElement: (t) => new FakeEl(t), createTextNode: (t) => Object.assign(new FakeNode(), { text: t }) };
const listeners = { online: new Set(), offline: new Set() };
globalThis.addEventListener = (t, f) => listeners[t]?.add(f);
globalThis.removeEventListener = (t, f) => listeners[t]?.delete(f);
let online = true;
Object.defineProperty(globalThis, "navigator", { value: { get onLine() { return online; }, userAgent: "node" }, configurable: true });
const fire = (t) => { for (const f of [...listeners[t]]) f(); };

const { offlineBanner } = await import("../../../src/auth/dom.js");

test("A-7: offlineBanner shows and hides with the connection; role=status; removes listeners after leaving the page", async () => {
  const b = offlineBanner("You're offline. Connect to sign in.");
  b.isConnected = true;
  await Promise.resolve();
  assert.equal(b.hidden, true);
  assert.equal(b.attrs.role, "status");
  online = false; fire("offline"); assert.equal(b.hidden, false);
  online = true; fire("online"); assert.equal(b.hidden, true);
  b.isConnected = false; fire("offline");
  assert.equal(listeners.online.size + listeners.offline.size, 0);
});

test("A-7: a banner that is never mounted leaves no listeners", async () => {
  offlineBanner("x");
  await Promise.resolve();
  assert.equal(listeners.online.size + listeners.offline.size, 0);
});

test("A-1..A-6 static: no aria-label on the setup key; email pre-fill is memory only; reset shows a checking state; callback retry", async () => {
  const src = await readFile(new URL("../../../src/auth/screens.js", import.meta.url), "utf8");
  assert.ok(!/class: "totp-secret", "aria-label"/.test(src), "A-2");
  assert.ok(/let lastEmail = ""/.test(src) && !/(localStorage|sessionStorage)[^\n]*lastEmail/.test(src), "A-4 memory only");
  assert.ok(/Checking your link…/.test(src), "A-5");
  assert.ok(/async function exchangeOnce/.test(src) && /"Try Again"/.test(src), "A-6");
  assert.ok(/Still no access \(checked at/.test(src), "A-1 visible result");
  assert.ok(/offlineText\("resend the email"\)/.test(src), "A-3");
  assert.ok(!/if \(isOffline\(\)\) card\.append\(banner\("offline"/.test(src), "A-7: no static offline banners left");
});
