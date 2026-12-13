import { test } from "node:test";
import assert from "node:assert/strict";
import { ingestDue, INGEST_EVERY_MIN, TICK_CRON, isOvernight } from "../../../netlify/functions/_lib/schedule.mts";

// 2026-12-14 (EST, UTC-5) and 2026-07-14 (EDT, UTC-4). ET clock decides, so both seasons behave alike.
const at = (iso) => new Date(iso);

test("constants", () => { assert.equal(INGEST_EVERY_MIN, 30); assert.equal(TICK_CRON, "*/30 * * * *"); });

test("daytime: due every 30 minutes (ET), winter and summer", () => {
  assert.equal(ingestDue(at("2026-12-14T15:00:00Z")), true);  // 10:00 EST
  assert.equal(ingestDue(at("2026-12-14T15:30:00Z")), true);  // 10:30 EST
  assert.equal(ingestDue(at("2026-07-14T14:00:00Z")), true);  // 10:00 EDT
  assert.equal(ingestDue(at("2026-07-14T14:30:00Z")), true);
});

test("overnight 21:00-06:00 ET: hourly only", () => {
  assert.equal(ingestDue(at("2026-12-15T03:00:00Z")), true);  // 22:00 EST
  assert.equal(ingestDue(at("2026-12-15T03:30:00Z")), false); // 22:30 EST
  assert.equal(ingestDue(at("2026-07-15T02:30:00Z")), false); // 22:30 EDT
  assert.equal(ingestDue(at("2026-07-15T02:00:00Z")), true);
  assert.equal(ingestDue(at("2026-12-14T11:00:00Z")), true);  // 06:00 EST, daytime again
  assert.equal(ingestDue(at("2026-12-14T10:30:00Z")), false); // 05:30 EST
  assert.equal(ingestDue(at("2026-12-14T11:30:00Z")), true);  // 06:30 EST
  assert.ok(isOvernight(21) && isOvernight(0) && isOvernight(5) && !isOvernight(6) && !isOvernight(20));
});

test("switch off overnight hourly", () => {
  assert.equal(ingestDue(at("2026-12-15T03:30:00Z"), { overnightHourly: false }), true);
});
