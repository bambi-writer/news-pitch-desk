// Server-side line diff for the proposal card (doc 06 §5, doc 07 §8): the owner reviews THIS text, built from the
// stored content, never from anything the model or the browser claims. Output is plain text with "+"/"-"/" "
// markers (not colour-only); the UI renders it with textContent only.
// Myers O(ND) diff on lines; if the edit distance is huge we fall back to "remove all, add all", which is
// still a correct (just not minimal) diff, so the owner always sees every line that will go live.
//
// Hidden characters: bidi controls, zero-width characters and other invisible code points are shown as
// visible tokens like <U+202E> in the DIFF TEXT (the committed content is unchanged), so a "Trojan Source"
// line cannot look harmless on the Approve screen. stats.hiddenChars counts them so the UI can warn.

export const CONTEXT_LINES = 3;
const MAX_EDIT_DISTANCE = 4000;

export type DiffStats = { added: number; removed: number; hiddenChars: number; oldLines: number; newLines: number };
export type DiffResult = { text: string; stats: DiffStats; identical: boolean };

const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\ufe00-\ufe0f\ufff9-\ufffb]/gu;

export function revealInvisible(line: string): { text: string; count: number } {
  let count = 0;
  const text = line.replace(INVISIBLE, (c) => {
    count++;
    return `<U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`;
  });
  return { text, count };
}

export function splitLines(s: string): string[] {
  if (s === "") return [];
  const lines = s.replace(/\r\n/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop(); // trailing newline is not an extra line
  return lines;
}

type Op = { t: " " | "-" | "+"; line: string };

function myers(a: string[], b: string[]): Op[] | null {
  const n = a.length, m = b.length, max = n + m;
  const offset = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = []; // trace[d] = v as it was BEFORE step d (i.e. after step d - 1)
  for (let d = 0; d <= max; d++) {
    if (d > MAX_EDIT_DISTANCE) return null;
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(a, b, trace, d, offset);
    }
  }
  return null;
}

function backtrack(a: string[], b: string[], trace: Int32Array[], dEnd: number, offset: number): Op[] {
  const ops: Op[] = [];
  let x = a.length, y = b.length;
  for (let d = dEnd; d > 0; d--) {
    const v = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? k + 1 : k - 1;
    const prevX = v[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push({ t: " ", line: a[x - 1] }); x--; y--; }
    if (x === prevX) { ops.push({ t: "+", line: b[y - 1] }); y--; }
    else { ops.push({ t: "-", line: a[x - 1] }); x--; }
  }
  while (x > 0 && y > 0) { ops.push({ t: " ", line: a[x - 1] }); x--; y--; }
  return ops.reverse();
}

function lineOps(a: string[], b: string[]): Op[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const midA = a.slice(pre, a.length - suf), midB = b.slice(pre, b.length - suf);
  const mid = myers(midA, midB) ?? [...midA.map((line): Op => ({ t: "-", line })), ...midB.map((line): Op => ({ t: "+", line }))];
  return [
    ...a.slice(0, pre).map((line): Op => ({ t: " ", line })),
    ...mid,
    ...a.slice(a.length - suf).map((line): Op => ({ t: " ", line })),
  ];
}

/**
 * Unified diff of oldText (null = new file) -> newText, as plain text.
 * Header lines name the path; hunks use @@ -a,b +c,d @@ with CONTEXT_LINES of context.
 */
export function unifiedDiff(path: string, oldText: string | null, newText: string): DiffResult {
  const a = oldText === null ? [] : splitLines(oldText);
  const b = splitLines(newText);
  const ops = lineOps(a, b);
  const stats: DiffStats = { added: 0, removed: 0, hiddenChars: 0, oldLines: a.length, newLines: b.length };
  for (const o of ops) { if (o.t === "+") stats.added++; if (o.t === "-") stats.removed++; }
  const eolNote: string[] = [];
  if (oldText !== null && oldText !== "" && !oldText.endsWith("\n")) eolNote.push("old file has no newline at end");
  if (newText !== "" && !newText.endsWith("\n")) eolNote.push("new file has no newline at end");
  const identical = oldText !== null && oldText === newText;

  const out: string[] = [`--- ${oldText === null ? "/dev/null (new file)" : `a/${path}`}`, `+++ b/${path}`];
  // Group ops into hunks.
  const changeIdx = ops.map((o, i) => (o.t === " " ? -1 : i)).filter((i) => i >= 0);
  let i = 0;
  while (i < changeIdx.length) {
    let start = Math.max(0, changeIdx[i] - CONTEXT_LINES);
    let end = Math.min(ops.length, changeIdx[i] + CONTEXT_LINES + 1);
    let j = i + 1;
    while (j < changeIdx.length && changeIdx[j] - CONTEXT_LINES <= end) { end = Math.min(ops.length, changeIdx[j] + CONTEXT_LINES + 1); j++; }
    let oldStart = 1, newStart = 1;
    for (let q = 0; q < start; q++) { if (ops[q].t !== "+") oldStart++; if (ops[q].t !== "-") newStart++; }
    const slice = ops.slice(start, end);
    const oldCount = slice.filter((o) => o.t !== "+").length;
    const newCount = slice.filter((o) => o.t !== "-").length;
    out.push(`@@ -${oldCount ? oldStart : oldStart - 1},${oldCount} +${newCount ? newStart : newStart - 1},${newCount} @@`);
    for (const o of slice) {
      const r = revealInvisible(o.line);
      if (o.t !== " ") stats.hiddenChars += r.count;
      out.push(`${o.t}${r.text}`);
    }
    i = j;
  }
  if (identical) out.push("(no change)");
  for (const n of eolNote) out.push(`\\ ${n}`);
  return { text: out.join("\n") + "\n", stats, identical };
}
