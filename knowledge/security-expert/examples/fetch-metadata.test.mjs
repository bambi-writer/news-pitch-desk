import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFetchMetadata } from "./fetch-metadata.mjs";

const opts = { siteOrigin: "https://newspitchdesk.netlify.app" };
const req = (headers, method = "POST") => new Request("https://newspitchdesk.netlify.app/api/console/proposals/p1/approve", { method, headers });

test("same-origin passes", () => assert.deepEqual(checkFetchMetadata(req({ "sec-fetch-site": "same-origin" }), opts), { ok: true }));
test("cross-site and same-site are blocked", () => {
  assert.equal(checkFetchMetadata(req({ "sec-fetch-site": "cross-site" }), opts).ok, false);
  assert.equal(checkFetchMetadata(req({ "sec-fetch-site": "same-site" }), opts).ok, false);
});
test("no Fetch Metadata: Origin must match the fixed production origin", () => {
  assert.equal(checkFetchMetadata(req({ origin: opts.siteOrigin }), opts).ok, true);
  assert.equal(checkFetchMetadata(req({ origin: "https://evil.example" }), opts).reason, "bad-origin");
  assert.equal(checkFetchMetadata(req({}), opts).reason, "bad-origin");
});
test("GET is not checked", () => assert.equal(checkFetchMetadata(req({}, "GET"), opts).ok, true));
