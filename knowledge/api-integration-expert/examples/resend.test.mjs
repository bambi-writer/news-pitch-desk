import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDigestRequest, sendDigest } from "./resend.mjs";

const base = { slot: "morning", date: "2026-12-10", html: "<p>3 angles</p>", text: "3 angles", from: "News Pitch Desk <digest@example.edu>", to: "owner@example.edu", apiKey: "re_test" };

test("one recipient, idempotency key, text + html parts", () => {
  const { init } = buildDigestRequest(base);
  const body = JSON.parse(init.body);
  assert.deepEqual(body.to, ["owner@example.edu"]);
  assert.equal(init.headers["Idempotency-Key"], "digest:morning:2026-12-10");
  assert.ok(body.html && body.text);
});
test("refuses a list of recipients (the app never mass-emails)", () => {
  assert.throws(() => buildDigestRequest({ ...base, to: ["a@x.com", "b@y.com"] }));
});
test("Sunday Wrap-up subject", () => {
  const body = JSON.parse(buildDigestRequest({ ...base, slot: "sunday-wrapup" }).init.body);
  assert.match(body.subject, /Sunday Wrap-up/);
});
test("sendDigest returns the id from a mocked Resend", async () => {
  const id = await sendDigest(base, async () => new Response(JSON.stringify({ id: "49a3999c" }), { status: 200 }));
  assert.equal(id, "49a3999c");
});
