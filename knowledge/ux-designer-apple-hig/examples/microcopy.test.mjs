// Lints example microcopy against HIG alert/sheet rules: button titles are 1–2 words, never "OK";
// Done is always paired with Cancel; no Cancel+Done+Back together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const md = readFileSync(new URL("./approve-sheet-microcopy.md", import.meta.url), "utf8")
  + readFileSync(new URL("./states-table.md", import.meta.url), "utf8");
// Bold Title-Case phrases without a colon are button titles; "**Label:**" lines are field labels.
const buttons = [...md.matchAll(/\*\*([A-Z][\w ]{0,20})\*\*/g)].map((m) => m[1].trim());

test("found the button titles", () => assert.ok(buttons.includes("Approve") && buttons.includes("Cancel")));
test("every button title is one or two words", () => {
  for (const b of buttons) assert.ok(b.split(/\s+/).length <= 2, b);
});
test("no OK buttons", () => assert.ok(!buttons.some((b) => /^ok$/i.test(b))));
test("Done (if used) is paired with Cancel; never Cancel+Done+Back", () => {
  if (buttons.includes("Done")) assert.ok(buttons.includes("Cancel"));
  assert.ok(!(buttons.includes("Done") && buttons.includes("Back") && buttons.includes("Cancel")));
});
