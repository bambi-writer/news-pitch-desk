import { h } from "./dom.js";
import { parseDiff } from "../lib/diff-lines.js";

const WORD = { add: "added: ", remove: "removed: " };
// Full diff as plain text. "+"/"-" markers are real characters, plus a hidden "added"/"removed" word for screen readers.
export function diffView(diffText, path) {
  const lines = parseDiff(diffText);
  return h("div", { class: "diff", role: "region", "aria-label": "Changes to review", tabindex: "0" },
    path ? h("div", { class: "diff-file" }, path) : null,
    lines.map((l) => l.kind === "hunk" || l.kind === "file"
      ? h("div", { class: "diff-line diff-hunk" }, h("span", { class: "diff-text" }, l.text))
      : h("div", { class: `diff-line diff-${l.kind}` },
        h("span", { class: "diff-marker", "aria-hidden": "true" }, l.marker),
        WORD[l.kind] ? h("span", { class: "visually-hidden" }, WORD[l.kind]) : null,
        h("span", { class: "diff-text" }, l.text))));
}
