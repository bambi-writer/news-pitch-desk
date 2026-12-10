import { test } from "node:test";
import assert from "node:assert/strict";
import { validateScore, combinedRank } from "./validate-score.mjs";

const good = {
  beat: "ports", newsjack_score: 88,
  angle: "An FAU supply chain professor can explain why import surges before tariff deadlines raise holiday prices in Florida.",
  why_now: "breaking", florida_hook: "PortMiami and Port Everglades volumes", sensitivity: "none",
  reason: "National story, Florida ports angle, direct faculty research match.",
};

test("a good score passes", () => assert.deepEqual(validateScore(good), []));
test("out-of-range score and unknown beat are caught", () => {
  const e = validateScore({ ...good, newsjack_score: 140, beat: "weather" });
  assert.ok(e.includes("newsjack_score out of 0-100"));
  assert.ok(e.includes("beat not in enum"));
});
test("extra fields and multi-sentence angles are caught", () => {
  const e = validateScore({ ...good, angle: "Two ideas. Second idea.", quote: "made up" });
  assert.ok(e.includes("angle must be one sentence"));
  assert.ok(e.includes("unexpected quote"));
});
test("fresh, spiking, nationally covered story ranks highest", () => {
  assert.equal(combinedRank(good, { hoursOld: 2, spiking: true, nationalCoverage: true }), 121);
  assert.equal(combinedRank(good, { hoursOld: 30, spiking: false, nationalCoverage: false }), 44);
});
test("avoid is never alerted, however strong the score", () => {
  assert.equal(combinedRank({ ...good, newsjack_score: 99, sensitivity: "avoid" }, { hoursOld: 1, spiking: true, nationalCoverage: true }), 0);
});
