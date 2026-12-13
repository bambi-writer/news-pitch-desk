import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCsrf, csrfTokenFor } from "./csrf.mjs";

const opts = { siteOrigin: "https://newspitchdesk.netlify.app", secret: "s".repeat(32), sessionId: "sess123" };
const req = (headers, method = "POST") => new Request("https://newspitchdesk.netlify.app/api/console/proposals/p1/approve", { method, headers });
const good = csrfTokenFor(opts.secret, opts.sessionId);

test("same-origin request with the right token passes", () => {
  assert.deepEqual(checkCsrf(req({ "sec-fetch-site": "same-origin", "x-csrf-token": good }), opts), { ok: true });
});
test("cross-site request is blocked even with a token", () => {
  assert.equal(checkCsrf(req({ "sec-fetch-site": "cross-site", "x-csrf-token": good }), opts).ok, false);
});
test("older browser: falls back to Origin check", () => {
  assert.equal(checkCsrf(req({ origin: opts.siteOrigin, "x-csrf-token": good }), opts).ok, true);
  assert.equal(checkCsrf(req({ origin: "https://evil.example", "x-csrf-token": good }), opts).reason, "bad-origin");
});
test("token for another session is rejected", () => {
  const other = csrfTokenFor(opts.secret, "someone-else");
  assert.equal(checkCsrf(req({ "sec-fetch-site": "same-origin", "x-csrf-token": other }), opts).reason, "bad-token");
});
test("GET is not state-changing and is not checked", () => {
  assert.equal(checkCsrf(req({}, "GET"), opts).ok, true);
});
