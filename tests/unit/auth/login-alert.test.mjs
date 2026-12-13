// Quartz N-8 / BR-3: on Log in, the wrong-password text lives in the page's single role="alert" region, inside the
// form, and both fields point at it (aria-describedby + aria-invalid). Same text for every credential failure.
// Rendered with a small fake DOM (no browser); the real-browser check stays in tests/e2e/auth.e2e.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";

class FakeNode { constructor() { this.parent = null; this.children = []; } get textContent() { return this.children.map((c) => c.textContent).join(""); } }
class FakeText extends FakeNode { constructor(t) { super(); this.t = String(t); } get textContent() { return this.t; } }
class FakeEl extends FakeNode {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.attrs = {}; this.listeners = {}; this.dataset = {}; this.hidden = false; this.value = ""; this.className = ""; }
  get id() { return this.attrs.id ?? ""; } set id(v) { this.attrs.id = String(v); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; } removeAttribute(k) { delete this.attrs[k]; }
  get textContent() { return super.textContent; }
  set textContent(v) { this.replaceChildren(); if (v !== "" && v != null) this.append(String(v)); }
  append(...cs) { for (let c of cs) { if (!(c instanceof FakeNode)) c = new FakeText(c); if (c.parent) c.parent.children = c.parent.children.filter((x) => x !== c); c.parent = this; this.children.push(c); } }
  prepend(...cs) { const old = this.children; this.children = []; this.append(...cs); for (const c of old) this.children.push(c); }
  after(c) { const p = this.parent; const i = p.children.indexOf(this); if (c.parent) c.parent.children = c.parent.children.filter((x) => x !== c); c.parent = p; p.children.splice(i + 1, 0, c); }
  replaceChildren(...cs) { for (const c of this.children) c.parent = null; this.children = []; this.append(...cs); }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  dispatch(t, ev = {}) { for (const f of this.listeners[t] ?? []) f({ preventDefault() {}, ...ev }); }
  focus() { globalThis.document.activeElement = this; }
  closest(sel) { let n = this; while (n) { if (n instanceof FakeEl && matches(n, sel)) return n; n = n.parent; } return null; }
  get isConnected() { return true; }
  all() { return this.children.flatMap((c) => (c instanceof FakeEl ? [c, ...c.all()] : [])); }
}
const matches = (el, sel) => sel.split(",").some((s) => { s = s.trim(); const m = /^\[role="(\w+)"\]$/.exec(s); if (m) return el.attrs.role === m[1]; return el.tagName === s.toUpperCase(); });
globalThis.Node = FakeNode;
globalThis.document = { createElement: (t) => new FakeEl(t), createTextNode: (t) => new FakeText(t), activeElement: null, querySelector: () => null };
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "Mozilla/5.0 (Macintosh)" }, configurable: true });
globalThis.location ??= { origin: "https://news-pitch-desk.netlify.app", pathname: "/login", search: "", hash: "" };
globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { setClientForTests } = await import("../../../src/auth/client.js");
const { renderLogin } = await import("../../../src/auth/screens.js");

let answer;
setClientForTests({ auth: { signInWithPassword: async () => answer, getSession: async () => ({ data: { session: null } }) } });

async function submit(container, emailV, pwV) {
  const els = container.all();
  const inputs = els.filter((e) => e.tagName === "INPUT");
  const [email, pw] = [inputs.find((i) => i.attrs.name === "email"), inputs.find((i) => i.attrs.name === "password")];
  email.value = emailV; pw.value = pwV;
  els.find((e) => e.tagName === "FORM").dispatch("submit");
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  return { email, pw, els: container.all() };
}

test("N-8: wrong password → text inside the single role=alert, in the form, tied to both fields; focus on password; email kept", async () => {
  const container = new FakeEl("div");
  renderLogin(container);
  const alerts = () => container.all().filter((e) => e.attrs.role === "alert");
  assert.equal(alerts().length, 1, "exactly one role=alert region");
  assert.equal(alerts()[0].textContent, "", "empty before any error");
  answer = { error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } };
  const { email, pw } = await submit(container, "super_admin@example.edu", "wrong-password");
  const [region] = alerts();
  assert.equal(alerts().length, 1);
  assert.match(region.textContent, /Email or password didn't work\. Check them and try again\./);
  assert.match(region.textContent, /Haven't confirmed your email\? Check your inbox\./);
  assert.ok(region.closest("form"), "alert region is inside the login form");
  assert.equal(region.id, "login-error");
  for (const f of [email, pw]) {
    assert.ok(f.attrs["aria-describedby"].split(" ").includes("login-error"));
    assert.equal(f.attrs["aria-invalid"], "true");
  }
  assert.equal(email.value, "super_admin@example.edu", "email kept");
  assert.equal(pw.value, "", "password cleared");
  assert.equal(document.activeElement, pw, "focus stays in the form");
  assert.equal(container.all().filter((e) => /error-summary/.test(e.className)).length, 0, "no second, non-live error box");

  // unknown account: identical text (no enumeration)
  const first = region.textContent;
  answer = { error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } };
  await submit(container, "nobody@example.edu", "whatever-pass");
  assert.equal(alerts()[0].textContent, first);

  // next submit clears the error and the field links before trying again
  answer = new Promise(() => {}); // stays pending: we only look at the state right after submit
  const s = await submit(container, "super_admin@example.edu", "right-password");
  assert.equal(alerts()[0].textContent, "");
  assert.ok(!s.email.attrs["aria-describedby"].split(" ").includes("login-error"));
  assert.equal(s.email.attrs["aria-invalid"], undefined);
});
