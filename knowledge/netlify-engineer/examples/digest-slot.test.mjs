import { test } from "node:test";
import assert from "node:assert/strict";
import { digestSlot } from "./digest-slot.mjs";

test("winter (EST, UTC-5): 12:30Z Tuesday is 07:30 ET → morning", () => {
  assert.equal(digestSlot(new Date("2026-12-08T12:30:00Z")), "morning");
  assert.equal(digestSlot(new Date("2026-12-08T12:00:00Z")), null); // 07:00 ET
});
test("summer (EDT, UTC-4): 11:30Z is 07:30 ET → morning; 12:30Z is not", () => {
  assert.equal(digestSlot(new Date("2026-07-14T11:30:00Z")), "morning");
  assert.equal(digestSlot(new Date("2026-07-14T12:30:00Z")), null);
});
test("a tick that runs 2 minutes late still matches", () => {
  assert.equal(digestSlot(new Date("2026-12-08T12:32:10Z")), "morning");
});
test("weekday 14:30 ET → afternoon", () => {
  assert.equal(digestSlot(new Date("2026-12-08T19:30:00Z")), "afternoon");
});
test("Sunday: no afternoon digest, Wrap-up at 17:00 ET", () => {
  assert.equal(digestSlot(new Date("2026-12-13T19:30:00Z")), null);           // Sun 14:30 ET
  assert.equal(digestSlot(new Date("2026-12-13T22:00:00Z")), "sunday-wrapup"); // Sun 17:00 ET
});
test("Saturday still gets both digests", () => {
  assert.equal(digestSlot(new Date("2026-12-12T12:30:00Z")), "morning");
  assert.equal(digestSlot(new Date("2026-12-12T19:30:00Z")), "afternoon");
});
