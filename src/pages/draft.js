// Draft page: shows a draft the owner reviews and emails herself from her own mail app.
// Nothing here delivers anything: copy buttons and a locally built mailto link only.
import { h, replace, multiline } from "../components/dom.js";
import { banner, button, stateBlock, linkButton } from "../components/states.js";
import { isAiPaused, isBudgetUsed } from "../lib/api-core.js";

export const MAILTO_MAX = 1800;
export function buildMailto(subject, body) {
  const url = `mailto:?subject=${encodeURIComponent(subject ?? "")}&body=${encodeURIComponent(body ?? "")}`;
  return url.length > MAILTO_MAX ? null : url;
}
const DONE = new Set(["done", "complete", "completed", "succeeded", "success"]);
const FAILED = new Set(["failed", "error", "errored"]);
export const POLL_DELAYS = [1000, 1500, 2000, 3000, 4000];
export const pollDelay = (n) => POLL_DELAYS[Math.min(n, POLL_DELAYS.length - 1)];

export function classifyDraftError(err) {
  const t = `${err?.code ?? ""} ${err?.message ?? ""}`;
  if (err?.status === 0) return "offline";
  if (isAiPaused(err)) return "paused";
  if (err?.status === 409 && /sensitive|flagged/i.test(t)) return "sensitive";
  if (isBudgetUsed(err) && !/cap/i.test(t)) return "budget";
  if (err?.status === 429 || /cap|drafts? (limit|today)|too many drafts/i.test(t) || (err?.status === 409 && /limit|today/i.test(t))) return "cap";
  if (err?.status === 409) return "inprogress";
  if (err?.status === 503 || err?.status === 529 || /overload|busy/i.test(t)) return "busy";
  return "failed";
}

export async function renderDraft(ctx) {
  const id = ctx.params.id;
  const status = h("p", { role: "status", class: "page-lede", id: "draft-status" });
  const body = h("div", { class: "draft" });
  const back = h("a", { href: `/stories/${encodeURIComponent(id)}`, "aria-label": "Back to story" }, "‹ Story");
  const forLine = h("p", { class: "muted" });
  replace(ctx.container, h("div", { class: "page page-draft" }, h("p", null, back), h("h1", { class: "page-title", tabindex: "-1" }, "Draft pitch"), forLine, status, body));

  let abort = null, working = false;
  ctx.signal.addEventListener("abort", () => abort?.abort(), { once: true });
  let started = ctx.query.get("start") === "1";
  if (started) history.replaceState({}, "", location.pathname); // a reload shows Idle: never starts a second draft on its own

  const setStatus = (t) => { status.textContent = t; };
  const idle = (msg = "Ready when you are.") => {
    working = false; setStatus(msg);
    replace(body, button("Draft pitch", start, "btn btn-primary"));
  };

  function problem(kind, err) {
    working = false; setStatus("");
    if (kind === "sensitive") { replace(body, stateBlock("Not for pitching", "This story is flagged as sensitive, so there's no draft.", linkButton("/", "Back to Today", "btn btn-primary"))); return; }
    const text = {
      offline: "You're offline. Drafts need a connection.",
      paused: "AI paused: monthly limit reached.",
      budget: "Today's AI budget is used up. It resets at midnight ET.",
      cap: "You've used today's 10 drafts. More tomorrow.",
      inprogress: "A draft is already running. Give it a moment.",
      busy: "Claude is busy right now. Try again in a minute.",
      failed: "Couldn't draft this one. Try again.",
    }[kind];
    ctx.alert(text);
    const retry = ["offline", "busy", "failed", "inprogress"].includes(kind);
    replace(body, banner(kind === "offline" ? "offline" : "error", text, retry ? button("Try Again", start, "btn btn-primary") : null));
  }

  async function start() {
    if (working) return;
    working = true; abort = new AbortController();
    const sig = abort.signal;
    replace(body, button("Stop", () => { abort.abort(); idle("Stopped. Nothing was drafted."); }, "btn btn-secondary"));
    setStatus("Starting…");
    try {
      const job = await ctx.api.post("/api/pitch-drafts", { storyId: id }, { signal: sig });
      const jobId = job?.jobId;
      if (!jobId) throw Object.assign(new Error("no job"), { status: 500 });
      const t0 = Date.now();
      for (let n = 0; ; n++) {
        setStatus(Date.now() - t0 > 30000 ? "Still drafting. Hang on a moment." : "Drafting… usually about 10 seconds.");
        await new Promise((r) => { const t = setTimeout(r, pollDelay(n)); sig.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); });
        if (sig.aborted || ctx.signal.aborted) return;
        const j = await ctx.api.get(`/api/jobs/${encodeURIComponent(jobId)}`, { signal: sig });
        const st = String(j?.status ?? "").toLowerCase();
        if (DONE.has(st)) { show(j.result ?? j); return; }
        if (FAILED.has(st)) { const e = Object.assign(new Error(j?.message || j?.error || "failed"), { status: 500, code: j?.code }); throw e; }
        if (Date.now() - t0 > 180000) throw Object.assign(new Error("timeout"), { status: 504 });
      }
    } catch (err) {
      if (err?.name === "AbortError" || ctx.signal.aborted || sig.aborted) return;
      if (err?.handled) { working = false; return; } // session expired / no access: authFetch shows its screen
      problem(classifyDraftError(err), err);
    }
  }

  function show(r) {
    working = false;
    const subject = String(r?.subject ?? ""), text = String(r?.body ?? ""), follow = r?.followUp ? String(r.followUp) : "";
    const copyStatus = h("p", { role: "status", class: "muted" });
    const note = h("p", { class: "muted", id: "draft-note" }, "This app only drafts. Review it, then email it yourself from your own mail app.");
    const copy = async (what, value, label) => {
      try { await navigator.clipboard.writeText(value); copyStatus.textContent = `${what} copied`; }
      catch { selectText(label); copyStatus.textContent = "Press and hold to copy."; }
    };
    const selectText = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg); };
    const subjEl = h("p", { class: "draft-text" }, subject);
    const bodyEl = h("p", { class: "draft-text" }, multiline(text));
    const followEl = follow ? h("p", { class: "draft-text" }, multiline(follow)) : null;
    const mailto = buildMailto(subject, text);
    const cut = r?.truncated === true || r?.stopReason === "max_tokens";
    setStatus("Draft ready. Review it, then email it yourself from your own mail app.");
    replace(body,
      cut ? banner("warning", "This draft was cut short. Try Redo.") : null,
      h("section", { class: "draft-field" }, h("h2", null, "Subject"), subjEl, button("Copy subject", () => copy("Subject", subject, subjEl), "btn btn-secondary")),
      h("section", { class: "draft-field" }, h("h2", null, "Body"), bodyEl, /\[confirm\]/i.test(text) ? h("p", { class: "muted" }, "Check every [confirm] before you use this.") : null,
        button("Copy body", () => copy("Body", text, bodyEl), "btn btn-secondary")),
      followEl ? h("section", { class: "draft-field" }, h("h2", null, "Follow-up"), followEl, button("Copy follow-up", () => copy("Follow-up", follow, followEl), "btn btn-secondary")) : null,
      h("div", { class: "draft-actions" },
        mailto ? h("a", { class: "btn btn-primary", href: mailto, "aria-describedby": "draft-note" }, "Open in my email")
          : h("p", { class: "muted" }, "This draft is too long for one tap. Use Copy subject and Copy body."),
        button("Redo", () => start(), "btn btn-secondary")),
      note, copyStatus);
  }

  // Look at the story first: a sensitive story never starts a draft.
  try {
    const d = await ctx.api.get(`/api/stories/${encodeURIComponent(id)}`, { signal: ctx.signal });
    if (d?.story?.title) forLine.textContent = `For: ${d.story.title}`;
    if (d?.story?.sensitive) { problem("sensitive"); return; }
  } catch (err) {
    if (err?.name === "AbortError" || ctx.signal.aborted) return;
    if (err?.handled) return;
    if (err?.status === 409) { problem("sensitive"); return; }
  }
  if (started) await start(); else idle();
}
