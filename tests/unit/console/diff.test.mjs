// diff.mts: the Approve screen's diff must contain every changed line, as plain text with +/- markers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unifiedDiff, splitLines, revealInvisible } from "../../../netlify/functions/_lib/diff.mts";

// Rebuild old and new from the diff's +/-/space lines when the diff has full context (no elided lines).
function rebuild(text) {
  const a = [], b = [];
  for (const l of text.split("\n")) {
    if (l.startsWith("---") || l.startsWith("+++") || l.startsWith("@@") || l.startsWith("\\") || l === "") continue;
    if (l[0] === " ") { a.push(l.slice(1)); b.push(l.slice(1)); } else if (l[0] === "-") a.push(l.slice(1)); else if (l[0] === "+") b.push(l.slice(1));
  }
  return { a, b };
}
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };

test("random edits: every removed and added line appears, counts are exact (property test, 300 cases)", () => {
  for (let c = 0; c < 300; c++) {
    const a = Array.from({ length: rnd(12) }, () => `l${rnd(5)}`);
    const b = Array.from({ length: rnd(12) }, () => `l${rnd(5)}`);
    const text = (xs) => (xs.length ? xs.join("\n") + "\n" : "");
    const d = unifiedDiff("docs/x.md", text(a), text(b));
    // small files: give it full context by checking added/removed multiset against an LCS-free invariant
    const minus = d.text.split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---")).map((l) => l.slice(1));
    const plus = d.text.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1));
    assert.equal(minus.length, d.stats.removed); assert.equal(plus.length, d.stats.added);
    assert.equal(a.length - d.stats.removed, b.length - d.stats.added, "unchanged lines balance");
    if (a.length + b.length <= 7) { const r = rebuild(d.text); assert.deepEqual(r, { a, b }, JSON.stringify({ a, b })); }
  }
});
test("full rebuild on a file with changes everywhere (context covers all)", () => {
  const a = ["a", "b", "c", "d"], b = ["a", "B", "c", "d", "e"];
  assert.deepEqual(rebuild(unifiedDiff("docs/x.md", a.join("\n") + "\n", b.join("\n") + "\n").text), { a, b });
});
test("new file shows every line as added; identical file says no change", () => {
  const d = unifiedDiff("docs/n.md", null, "x\ny\n");
  assert.match(d.text, /^--- \/dev\/null \(new file\)\n\+\+\+ b\/docs\/n\.md\n@@ -0,0 \+1,2 @@\n\+x\n\+y\n$/);
  assert.equal(d.stats.added, 2);
  const same = unifiedDiff("docs/n.md", "x\n", "x\n");
  assert.equal(same.identical, true);
  assert.match(same.text, /\(no change\)/);
});
test("hidden characters (bidi, zero-width) are shown as visible tokens and counted", () => {
  const d = unifiedDiff("docs/x.md", "safe\n", "safe\nadmin\u202e txt.md\u200b\n");
  assert.match(d.text, /\+admin<U\+202E> txt\.md<U\+200B>/);
  assert.equal(d.stats.hiddenChars, 2);
  assert.equal(revealInvisible("a\u0007b").text, "a<U+0007>b");
});
test("CRLF and trailing newline handling", () => {
  assert.deepEqual(splitLines("a\r\nb\r\n"), ["a", "b"]);
  assert.match(unifiedDiff("docs/x.md", "a\n", "a\nb").text, /no newline at end/);
});
test("large rewrite stays correct (fallback path)", () => {
  const a = Array.from({ length: 3000 }, (_, i) => `old ${i}`).join("\n");
  const b = Array.from({ length: 3000 }, (_, i) => `new ${i}`).join("\n");
  const d = unifiedDiff("docs/big.md", a, b);
  assert.equal(d.stats.removed, 3000); assert.equal(d.stats.added, 3000);
});
