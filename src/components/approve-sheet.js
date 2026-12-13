import { h } from "./dom.js";
import { openDialog } from "./dialog.js";
import { diffView } from "./diff.js";
import { diffStats, parseDiff, statsText } from "../lib/diff-lines.js";

export function approveMessage(err, who = "the agent") {
  if (err?.name === "StepUpError") { // Garnet: .code and exact copy from auth-screens 10a
    const kind = { no_factor: "noauth", offline: "offline", console_off: "off", not_pending: "stale", rate_limited: "tries" }[err.code] ?? "code";
    return { kind, text: err.message };
  }
  const t = `${err?.code ?? ""} ${err?.message ?? ""}`;
  if (err?.status === 0) return { kind: "offline", text: "You're offline. Connect to approve." };
  if (/need[_ -]?totp|no[_ -]?(totp|factor|authenticator)/i.test(t)) return { kind: "noauth", text: "Approve needs two-step login. Set up an authenticator app first." };
  if (err?.status === 429 || /too many|rate/i.test(t) && !/monthly|limit reached/i.test(t)) return { kind: "tries", text: "Too many tries. Wait a minute, then try again." };
  if (/monthly|10 changes|cap/i.test(t)) return { kind: "cap", text: "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st." };
  if (/console.*(off|disabled)|kill/i.test(t)) return { kind: "off", text: "The Agent Console is turned off. Nothing was changed." };
  if (/progress|being[_ -]?approved|committing/i.test(t)) return { kind: "busy409", text: "This change is already being approved." };
  if (/stale/i.test(t)) return { kind: "stale", text: "Someone edited it after the proposal was made. Ask the agent to redo the change." };
  if (/expired/i.test(t)) return { kind: "expired", text: `This proposal expired. Ask ${who} to propose it again.` };
  if (/refus|path|not[_ -]?allowed/i.test(t)) return { kind: "refused", text: "Not allowed. This file can't be changed from the console." };
  if (/busy|unavailable/i.test(t) || err?.status === 503) return { kind: "busy", text: "Busy. Nothing was changed. Try again in a minute." };
  if (/stale[_ -]?totp|code|totp|mfa|verify/i.test(t) || err?.status === 403) return { kind: "code", text: "That code didn't work. Enter the current code from your app." };
  return { kind: "other", text: "Couldn't approve this change. Nothing was changed. Try again." };
}

// Approve flow: code -> stepUp(proposalId, code) (Garnet) -> POST approve with {proposalId, contentHash, stepUpToken} only.
export function openApproveSheet({ proposal: p, ctx, displayName, onDone }) {
  let working = false;
  openDialog({
    title: "Review change", initialFocus: "#approve-code",
    build(body, footer, { close }) {
      const stats = p.stats && typeof p.stats.added === "number" ? p.stats : diffStats(parseDiff(p.diff));
      const msg = h("div", { role: "alert", class: "field-error", hidden: true });
      const code = h("input", { id: "approve-code", class: "input", type: "text", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]*", maxlength: "6", "aria-describedby": "approve-hint" });
      const approve = h("button", { type: "button", class: "btn btn-primary", "aria-describedby": "approve-foot", disabled: true }, "Approve");
      const cancel = h("button", { type: "button", class: "btn", onclick: () => close("cancel") }, "Cancel");
      const setUp = h("a", { class: "btn btn-secondary", href: "/two-step", hidden: true, onclick: () => close("setup") }, "Set Up");
      code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 6); approve.disabled = working || code.value.length !== 6; });
      body.append(
        h("p", { class: "card-meta" }, `${p.path} · ${(Number(p.size) / 1024).toFixed(1)} KB · ${statsText(stats)}`),
        diffView(p.diff, p.path),
        h("p", { class: "muted" }, `${displayName || "The agent"} says (not checked): ${p.summary ?? ""}`),
        h("p", { id: "approve-foot", class: "muted" }, "Approving puts this change on the live site right away. You can undo it with a Netlify rollback. After a rollback, ask an agent to undo the file so the change doesn't come back."),
        h("div", { class: "field" },
          h("label", { class: "field-label", for: "approve-code" }, "6-digit code"),
          h("p", { class: "field-hint", id: "approve-hint" }, "Enter the 6-digit code from your authenticator app."), code, msg));
      footer.append(cancel, setUp, approve);
      approve.addEventListener("click", async () => {
        if (working) return;
        working = true; approve.disabled = true; approve.textContent = "Approving…"; code.readOnly = true; msg.textContent = ""; msg.hidden = true;
        try {
          const token = await ctx.stepUp(p.id, code.value);
          const r = await ctx.api.post(`/api/console/proposals/${encodeURIComponent(p.id)}/approve`, { proposalId: p.id, contentHash: p.contentHash, stepUpToken: token });
          close("ok");
          ctx.status("Approved. The site will update in about a minute.");
          onDone({ status: "committed", commitUrl: r?.commitUrl ?? r?.url ?? null });
        } catch (err) {
          if (err?.name === "AbortError") return;
          if (err?.handled || err?.code === "signed_out") { close("expired"); return; } // authFetch shows the session-expired / no-access screen
          const m = approveMessage(err, displayName);
          msg.textContent = m.text; msg.hidden = false;
          working = false; code.readOnly = false; approve.textContent = "Approve"; approve.disabled = m.kind === "noauth" || m.kind === "off" || code.value.length !== 6;
          if (m.kind === "noauth") setUp.hidden = false;
          if (["stale", "expired", "refused", "busy409"].includes(m.kind)) { approve.disabled = true; onDone({ status: m.kind === "busy409" ? "committing" : m.kind }); }
          code.focus();
        }
      });
    },
  });
}
