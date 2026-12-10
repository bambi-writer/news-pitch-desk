import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { releaseDatesUrl, upcomingHooks } from "./fred.mjs";

const json = JSON.parse(readFileSync(new URL("./fixtures/fred-release-dates.json", import.meta.url), "utf8"));

test("url asks for future dates (include_release_dates_with_no_data=true)", () => {
  const u = new URL(releaseDatesUrl("k".repeat(32), "2026-12-10", "2026-12-31"));
  assert.equal(u.searchParams.get("include_release_dates_with_no_data"), "true");
  assert.equal(u.searchParams.get("file_type"), "json");
});
test("keeps only watched releases inside the 14-day window", () => {
  const hooks = upcomingHooks(json, "2026-12-10");
  assert.deepEqual(hooks.map((h) => h.name), ["Consumer Price Index", "New Residential Construction", "Gross Domestic Product"]);
  assert.equal(hooks[0].beat, "inflation");
});
