// Turns the server's unified diff text into typed lines. The server builds the diff from stored content;
// the browser only displays it (plain text, "+"/"-" markers, never colour alone).
export function parseDiff(text) {
  const out = [];
  for (const line of String(text ?? "").replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("@@")) out.push({ kind: "hunk", marker: "", text: line });
    else if (line.startsWith("+++") || line.startsWith("---")) out.push({ kind: "file", marker: "", text: line });
    else if (line.startsWith("+")) out.push({ kind: "add", marker: "+", text: line.slice(1) });
    else if (line.startsWith("-")) out.push({ kind: "remove", marker: "-", text: line.slice(1) });
    else if (line.startsWith(" ")) out.push({ kind: "context", marker: " ", text: line.slice(1) });
    else if (line !== "") out.push({ kind: "context", marker: " ", text: line });
  }
  return out;
}
export function diffStats(lines) {
  return { added: lines.filter((l) => l.kind === "add").length, removed: lines.filter((l) => l.kind === "remove").length };
}
export function statsText(st) {
  const a = Number(st?.added) || 0, r = Number(st?.removed) || 0;
  return `${a} ${a === 1 ? "line" : "lines"} added, ${r} removed`;
}
