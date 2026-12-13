import { h, replace, externalLink } from "./dom.js";
import { banner, button } from "./states.js";
import { diffView } from "./diff.js";
import { diffStats, parseDiff } from "../lib/diff-lines.js";
import { openApproveSheet } from "./approve-sheet.js";

export const STATUS_TEXT = {
  pending: "Waiting for you",
  committing: "Already being approved.",
  committed: "Approved. The site will update in about a minute.",
  rejected: "Rejected. Nothing was changed.",
  stale: "This file changed. Ask the agent to redo the change.",
  refused: "Not allowed. This file can't be changed from the console.",
  expired: "Expired. Ask the agent to propose it again.",
};

export function sizeText(n) { const b = Number(n) || 0; return b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`; }

export function proposalCard(p, ctx, { displayName } = {}) {
  const root = h("article", { class: "proposal-card", "aria-label": `Proposed change to ${p.path}` });
  const draw = () => {
    const st = p.status || "pending";
    const stats = p.stats && typeof p.stats.added === "number" ? p.stats : diffStats(parseDiff(p.diff));
    const who = displayName || p.agent || "The agent";
    const pending = st === "pending";
    replace(root,
      h("h3", null, "Proposed change"),
      h("p", { class: "card-meta" }, `File: ${p.path}`),
      h("p", { class: "card-meta" }, `${sizeText(p.size)} · ${stats.added} lines added, ${stats.removed} removed`),
      p.isNewFile ? h("p", { class: "card-meta" }, "New file") : null,
      p.stats?.hiddenChars ? banner("warning", "This change contains hidden characters. They are shown as <U+XXXX> in the diff.") : null,
      diffView(p.diff, p.path),
      h("p", { class: "muted" }, `${who} says (not checked):`),
      p.summary ? h("p", null, String(p.summary)) : null,
      p.rationale ? h("p", { class: "muted" }, String(p.rationale)) : null,
      h("p", null, h("span", { class: "badge badge-info" }, STATUS_TEXT[st] || st)),
      st === "committed" && p.commitUrl ? h("p", null, externalLink(p.commitUrl, "View commit")) : null,
      pending ? h("div", { class: "card-actions" },
        button("Review", () => openApproveSheet({ proposal: p, ctx, displayName: who, onDone: (patch) => { Object.assign(p, patch); draw(); } }), "btn btn-primary"),
        button("Reject", async (e) => {
          e.currentTarget.disabled = true;
          try { await ctx.api.post(`/api/console/proposals/${encodeURIComponent(p.id)}/reject`, {}); p.status = "rejected"; ctx.status("Rejected. Nothing was changed."); }
          catch (err) { if (!err?.handled) ctx.alert(err?.status === 0 ? "You're offline. Connect to reject." : "Couldn't reject this change. Try again."); }
          draw();
        }, "btn btn-danger")) : null);
  };
  draw();
  return root;
}
