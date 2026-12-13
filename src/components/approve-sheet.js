import { h } from "./dom.js";
import { openDialog } from "./dialog.js";
import { diffView } from "./diff.js";
import { diffStats, parseDiff, statsText } from "../lib/diff-lines.js";

// Server refusal codes (Topaz _lib/proposals.mts MESSAGES). Both "already-in-progress" and "already_in_progress" forms are accepted.
// done: the status the card should show afterwards. keep: Approve stays usable (nothing went live and a retry is sensible).
const COPY = {
  "step-up": { kind: "code", text: "Your code expired or was already used. Enter a new code from your authenticator app.", keep: true },
  "monthly-limit": { kind: "cap", text: "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st." },
  "changed": { kind: "changed", text: "This proposal changed after you reviewed it. Nothing was changed. Close this and review it again.", done: "stale" },
  "not-pending": { kind: "handled", text: "This proposal was already handled. Reload to see what happened." },
  "already-in-progress": { kind: "busy409", text: "This change is already being approved.", done: "committing" },
  "being-approved": { kind: "busy409", text: "This change is already being approved.", done: "committing" },
  "stale": { kind: "stale", text: "This file changed since the proposal. Ask the agent for a new proposal.", done: "stale" },
  "expired": { kind: "expired", text: "This proposal is more than 24 hours old. Ask the agent for a new one.", done: "expired" },
  "path-not-allowed": { kind: "refused", text: "Not allowed. This file can't be changed from the console.", done: "refused" },
  "refused": { kind: "refused", text: "This change failed a safety check. Nothing was changed.", done: "refused" },
  "busy": { kind: "busy", text: "Busy. Nothing was changed. Try again in a minute.", keep: true },
  "github-busy": { kind: "busy", text: "GitHub is busy. Nothing was changed. Try again in a minute.", keep: true },
  "github-token": { kind: "github", text: "GitHub needs a new access token. Nothing was changed. Tell the site owner." },
  "github-forbidden": { kind: "github", text: "GitHub refused the change (permission or branch protection). Nothing was changed." },
  "github-not-configured": { kind: "github", text: "GitHub isn't set up for the console yet. Nothing was changed." },
  "console-off": { kind: "off", text: "The Agent Console is turned off. Nothing was changed." },
  "bad-request": { kind: "other", text: "That request wasn't valid. Nothing was changed.", keep: true },
  "id-mismatch": { kind: "other", text: "That request wasn't valid. Nothing was changed.", keep: true },
  "not-found": { kind: "handled", text: "That proposal no longer exists." },
  // The commit may or may not have happened: never say "Nothing was changed". Server message + the card shows "being approved".
  "unknown": { kind: "unknown", text: "GitHub didn't answer in time. We'll check whether it went through. It will never be applied twice.", done: "committing" },
};
const STEP_UP_KIND = { no_factor: "noauth", offline: "offline", console_off: "off", not_pending: "handled", rate_limited: "tries", needs_fresh_login: "fresh", signed_out: "signedout", expired: "expired", monthly_limit: "cap", bad_request: "other" };

export const normalizeCode = (c) => String(c ?? "").toLowerCase().replace(/_/g, "-");

export function approveMessage(err, who = "the agent") {
  if (err?.name === "StepUpError") { // Garnet: .code and exact copy from auth-screens 10a
    return { kind: STEP_UP_KIND[err.code] ?? "code", text: err.message, keep: !["no_factor", "console_off", "needs_fresh_login", "expired", "monthly_limit", "not_pending"].includes(err.code) };
  }
  if (err?.status === 0) return { kind: "offline", text: "You're offline. Connect to approve.", keep: true };
  const entry = COPY[normalizeCode(err?.code)] || COPY[normalizeCode(err?.code).replace(/^monthly-cap$/, "monthly-limit")];
  if (entry) {
    // `unknown` and `changed` rely on our copy; for other codes the server's own sentence wins only when ours is missing.
    return { ...entry, text: entry.kind === "expired" ? entry.text.replace("the agent", who) : entry.text };
  }
  if (err?.status === 429) return { kind: "tries", text: "Too many tries. Wait a minute, then try again.", keep: true };
  if (err?.status === 502 || err?.status === 504) return { kind: "unknown", text: typeof err?.message === "string" && err.message ? err.message : COPY.unknown.text, done: "committing" };
  if (err?.status === 503) return { kind: "busy", text: "Busy. Nothing was changed. Try again in a minute.", keep: true };
  return { kind: "other", text: "Couldn't approve this change. Try again, or reload to check its status.", keep: true };
}

// A stale or changed file is a decision point: an alert dialog with the safe action (Close) focused.
function staleAlert(ctx, p) {
  openDialog({
    title: "This file changed", role: "alertdialog", initialFocus: "[data-close]",
    build(body, footer, { close }) {
      body.append(h("p", { id: "stale-msg" }, "Someone edited it after the proposal was made. Ask the agent to redo the change."));
      footer.append(
        h("button", { type: "button", class: "btn", "data-close": "", onclick: () => close("close") }, "Close"),
        h("button", { type: "button", class: "btn btn-primary", onclick: () => { close("ask"); if (p?.agent) ctx.navigate(`/agents/${encodeURIComponent(p.agent)}`); } }, "Ask Again"));
    },
  });
}

// Approve flow: code -> stepUp(proposalId, code) (Garnet) -> POST approve with {proposalId, contentHash, stepUpToken} only.
export function openApproveSheet({ proposal: p, ctx, displayName, onDone }) {
  let working = false, blocked = false;
  openDialog({
    title: "Review change", initialFocus: "h2",
    build(body, footer, { close }) {
      const stats = p.stats && typeof p.stats.added === "number" ? p.stats : diffStats(parseDiff(p.diff));
      const msg = h("div", { role: "alert", class: "field-error", hidden: true });
      const code = h("input", { id: "approve-code", class: "input", type: "text", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]*", maxlength: "6", "aria-describedby": "approve-hint" });
      const approve = h("button", { type: "button", class: "btn btn-primary", "aria-describedby": "approve-foot", disabled: true }, "Approve");
      const cancel = h("button", { type: "button", class: "btn", onclick: () => close("cancel") }, "Cancel");
      const setUp = h("a", { class: "btn btn-secondary", href: "/two-step", hidden: true, onclick: (e) => { e.preventDefault(); close("setup"); (ctx.openTwoStepSetup || ctx.navigate)(location.pathname + location.search); } }, "Set Up");
      const logOut = h("button", { type: "button", class: "btn btn-secondary", hidden: true, onclick: () => { close("logout"); ctx.signOut?.(); } }, "Log out");
      const refresh = () => { approve.disabled = working || blocked || code.value.length !== 6; };
      const show = (m, invalid = false) => { msg.textContent = m.text; msg.hidden = false; if (invalid) code.setAttribute("aria-invalid", "true"); };
      code.addEventListener("input", () => { code.removeAttribute("aria-invalid"); code.value = code.value.replace(/\D/g, "").slice(0, 6); refresh(); });
      body.append(
        h("p", { class: "card-meta" }, `${p.path} · ${(Number(p.size) / 1024).toFixed(1)} KB · ${statsText(stats)}`),
        diffView(p.diff, p.path),
        h("p", { class: "muted" }, `${displayName || "The agent"} says (not checked): ${p.summary ?? ""}`),
        h("p", { id: "approve-foot", class: "muted" }, "Approving puts this change on the live site right away. You can undo it with a Netlify rollback. After a rollback, ask an agent to undo the file so the change doesn't come back."),
        h("div", { class: "field" },
          h("label", { class: "field-label", for: "approve-code" }, "6-digit code"),
          h("p", { class: "field-hint", id: "approve-hint" }, "Enter the 6-digit code from your authenticator app."), code, msg));
      footer.append(cancel, setUp, logOut, approve);

      // Pre-checks (D-9): offline, or no authenticator set up, so the owner learns before typing a code.
      if (typeof navigator !== "undefined" && navigator.onLine === false) { blocked = true; show({ text: "You're offline. Connect to approve." }); }
      else if (ctx.getTwoStepStatus) {
        Promise.resolve(ctx.getTwoStepStatus()).then((st) => {
          if (st === "off") { blocked = true; setUp.hidden = false; show({ text: "Approve needs two-step login. Set up an authenticator app first." }); refresh(); }
        }).catch(() => {});
      }
      const onOnline = () => { if (blocked && msg.textContent.startsWith("You're offline")) { blocked = false; msg.hidden = true; refresh(); } };
      window.addEventListener("online", onOnline, { once: true });

      approve.addEventListener("click", async () => {
        if (working || blocked) return;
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
          working = false; code.readOnly = false; approve.textContent = "Approve";
          show(m, ["code", "tries"].includes(m.kind));
          if (m.kind === "stale" || m.kind === "changed") { close("stale"); onDone({ status: "stale" }); staleAlert(ctx, p); return; }
          if (!m.keep) blocked = true;
          if (m.kind === "noauth") setUp.hidden = false;
          if (m.kind === "fresh") logOut.hidden = false;
          if (m.done) onDone({ status: m.done });
          refresh();
          if (m.keep) code.focus(); else cancel.focus();
        }
      });
    },
  });
}
