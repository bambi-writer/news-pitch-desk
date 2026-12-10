// Checks the example manifest against MDN's Chromium installability list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const m = JSON.parse(readFileSync(new URL("./manifest.webmanifest", import.meta.url), "utf8"));
const sizes = m.icons.flatMap((i) => i.sizes.split(" "));

test("has name or short_name", () => assert.ok(m.name || m.short_name));
test("has 192px and 512px icons", () => { assert.ok(sizes.includes("192x192")); assert.ok(sizes.includes("512x512")); });
test("has start_url inside scope", () => assert.ok(m.start_url.startsWith(m.scope)));
test("display is installable", () => assert.ok(["standalone", "fullscreen", "minimal-ui"].includes(m.display) || m.display_override));
test("prefer_related_applications is false or absent", () => assert.notEqual(m.prefer_related_applications, true));
test("richer Android dialog: description + screenshots", () => { assert.ok(m.description); assert.ok(m.screenshots.length > 0); });
