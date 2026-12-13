// Draft page: shows a draft the owner reviews and emails herself from her own mail app.
// Nothing here delivers anything: copy buttons and a locally built mailto link only.
import { h, replace, multiline } from "../components/dom.js";
import { banner, button, stateBlock, linkButton } from "../components/states.js";
import { isAiPaused, isBudgetUsed } from "../lib/api-core.js";
import { plainProblem, plainWarning, hasPlaceholders, classifyJobFailure, noDelivery } from "../lib/draft-text.js";
import { expertLabel } from "../lib/expert-status.js";
import { loadStatus } from "../lib/status.js";
import { setUnsaved } from "../lib/unsaved.js";

export const MAILTO_MAX = 1800;
export function buildMailto(subject, body) {
  const url = `mailto:?subject=${encodeURIComponent(subject ?? "")}&body=${encodeURIComponent(body ?? "")}`;
  return url.length > MAILTO_MAX ? null : url;
}
const DONE = new Set(["done", "complete", "completed", "succeeded", "success"]);
const FAILED = new Set(["failed", "error", "errored"]);
export const POLL_DELAYS = [1000, 1500, 2000, 3000, 4000];
export const pollDelay = (n) => POLL_DELAYS[Math.min(n, POLL_DELAYS.length - 1)];
export const STYLES = [["full", "Full pitch"], ["quick", "Quick note"], ["push_ahead", "Push-ahead"]];

export function classifyDraftError(err) {
  const t = `${err?.code ?? ""} ${err?.message ?? ""}`;
  if (err?.status === 0) return "offline";
  if (isAiPaused(err)) return "paused";
  if (err?.status === 409 && /sensitive|flagged|not[_ -]for[_ -]pitching/i.test(t)) return "sensitive";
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
  const capLine = h("p", { class: "muted" });
  replace(ctx.container, h("div", { class: "page page-draft" }, h("p", null, back), h("h1", { class: "page-title", tabindex: "-1" }, "Draft pitch"), forLine, status, capLine, body));

  let abort = null, working = false, experts = [], capLeft = null, styleInfo = null;
  const opts = { expertId: "", variant: "full" };
  ctx.signal.addEventListener("abort", () => { abort?.abort(); setUnsaved("draft", false); }, { once: true });
  const started = ctx.query.get("start") === "1";
  if (started) history.replaceState({}, "", location.pathname); // a reload shows Idle: never starts a second draft on its own

  const setStatus = (t) => { status.textContent = t; };

  // Options disclosure: expert (Best match by default) and style.
  let optionsEl = null;
  const buildOptions = () => {
    const sel = h("select", { class: "select", id: "draft-expert", onchange: (e) => { opts.expertId = e.target.value; } },
      h("option", { value: "" }, "Best match"),
      experts.map((e) => h("option", { value: e.id }, `${e.name}${expertLabel(e) ? ` (${expertLabel(e)})` : ""}`)));
    sel.value = opts.expertId;
    const styles = h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, "Style"),
      STYLES.map(([v, label]) => { const i = styleInfo?.[v]; return h("label", { class: "checkbox-row" }, h("input", { type: "radio", name: "draft-style", value: v, checked: opts.variant === v, onchange: () => { opts.variant = v; } }), i?.label || label, i?.hint ? h("span", { class: "muted" }, ` ${i.hint}`) : null); }));
    optionsEl = h("details", { class: "stack" }, h("summary", { class: "btn btn-plain" }, "Options"),
      h("div", { class: "field" }, h("label", { class: "field-label", for: "draft-expert" }, "Expert"), sel), styles);
    return optionsEl;
  };

  const capReached = () => capLeft !== null && capLeft <= 0;
  const idle = (msg = "Ready when you are.") => {
    working = false; setStatus(msg);
    const go = button("Draft pitch", () => start(false), "btn btn-primary");
    if (capReached()) go.disabled = true;
    replace(body, buildOptions(), capReached() ? banner("info", "You've used today's 10 drafts. More tomorrow.") : null, go);
  };

  function problem(kind, err, msg) {
    working = false; setStatus("");
    if (kind === "sensitive") { replace(body, stateBlock("Not for pitching", "This story is flagged as sensitive, so there's no draft.", linkButton("/", "Back to Today", "btn btn-primary"))); return; }
    if (kind === "expert") {
      ctx.alert(msg);
      replace(body, banner("warning", msg || "This expert needs a check first.",
        button("Pick Another", () => { idle("Pick another expert, then draft again."); optionsEl.open = true; document.getElementById("draft-expert")?.focus(); }, "btn btn-secondary"),
        button("Draft Anyway", () => start(true), "btn btn-primary")),
      h("p", { class: "muted" }, "Your call. The draft will say this expert needs a check."));
      return;
    }
    if (kind === "noexpert") { ctx.alert(msg); replace(body, banner("warning", msg || "Upload your faculty list first.", linkButton("/more/experts", "Upload experts", "btn btn-primary")), buildOptions()); return; }
    const text = {
      offline: "You're offline. Drafts need a connection.",
      paused: "AI paused: monthly limit reached.",
      budget: "Today's AI budget is used up. It resets at midnight ET.",
      cap: "You've used today's 10 drafts. More tomorrow.",
      inprogress: "A draft is already running. Give it a moment.",
      busy: "Claude is busy right now. Try again in a minute.",
      failed: msg || "Couldn't draft this one. Try again.",
      other: msg || "Couldn't draft this one. Try again.",
    }[kind] || "Couldn't draft this one. Try again.";
    ctx.alert(text);
    const retry = ["offline", "busy", "failed", "inprogress", "other"].includes(kind);
    replace(body, banner(kind === "offline" ? "offline" : "error", text, retry ? button("Try Again", () => start(false), "btn btn-primary") : null));
  }

  async function start(allowFlagged) {
    if (working) return;
    working = true; abort = new AbortController();
    const sig = abort.signal;
    replace(body, button("Stop", () => { abort.abort(); idle("Stopped. Nothing was drafted."); }, "btn btn-secondary"));
    setStatus("Starting…");
    try {
      const payload = { storyId: id, variant: opts.variant };
      if (opts.expertId) payload.expertId = opts.expertId;
      if (allowFlagged) payload.allowFlagged = true;
      const job = await ctx.api.post("/api/pitch-drafts", payload, { signal: sig });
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
        if (FAILED.has(st)) { jobFailed(j); return; }
        if (Date.now() - t0 > 180000) throw Object.assign(new Error("timeout"), { status: 504 });
      }
    } catch (err) {
      if (err?.name === "AbortError" || ctx.signal.aborted || sig.aborted) return;
      if (err?.handled) { working = false; return; } // session expired / no access: authFetch shows its screen
      problem(classifyDraftError(err), err, typeof err?.message === "string" && err.status !== 0 && err.status < 500 ? noDelivery(err.message) : "");
    }
  }

  function jobFailed(j) {
    const message = noDelivery(typeof j?.error === "string" ? j.error : typeof j?.message === "string" ? j.message : "");
    problem(classifyJobFailure(message, j?.code), null, message);
  }

  function show(r) {
    working = false;
    const subject = String(r?.subject ?? ""), text = String(r?.body ?? ""), follow = r?.followUp ? String(r.followUp) : "";
    const problems = Array.isArray(r?.problems) ? r.problems.map(plainProblem) : [];
    const warnings = Array.isArray(r?.warnings) ? r.warnings.map(plainWarning) : [];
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
    const needsFixes = problems.length > 0 || r?.needsEdit === true || r?.ok === false;
    const actions = h("div", { class: "draft-actions" });
    const drawActions = (used) => replace(actions,
      mailto && (!needsFixes || used) ? h("a", { class: "btn btn-primary", href: mailto, "aria-describedby": "draft-note" }, "Open in my email")
        : mailto ? button("Use Anyway", () => drawActions(true), "btn btn-secondary") : h("p", { class: "muted" }, "This draft is too long for one tap. Use Copy subject and Copy body."),
      button("Redo", () => start(false), "btn btn-secondary"));
    drawActions(false);
    setUnsaved("draft", true);
    setStatus(needsFixes ? "Draft needs fixes. Read the notes below before you use it." : "Draft ready. Review it, then email it yourself from your own mail app.");
    replace(body,
      cut ? banner("warning", "This draft was cut short. Try Redo.") : null,
      needsFixes ? banner("warning", "Fix before using:", problems.length ? h("ul", null, problems.map((p) => h("li", null, p))) : null) : null,
      h("section", { class: "draft-field" }, h("h2", null, "Subject"), subjEl, button("Copy subject", () => copy("Subject", subject, subjEl), "btn btn-secondary")),
      h("section", { class: "draft-field" }, h("h2", null, "Body"), bodyEl, hasPlaceholders(text) ? h("p", { class: "muted" }, "Check every [confirm] and [quote] placeholder before you use this.") : null,
        button("Copy body", () => copy("Body", text, bodyEl), "btn btn-secondary")),
      followEl ? h("section", { class: "draft-field" }, h("h2", null, "Follow-up"), followEl, button("Copy follow-up", () => copy("Follow-up", follow, followEl), "btn btn-secondary")) : null,
      warnings.length ? h("section", { class: "draft-field" }, h("h2", null, "Before you use it"), h("ul", null, warnings.map((w) => h("li", null, w)))) : null,
      actions, buildOptions(), note, copyStatus);
  }

  // Look at the story first: a sensitive story never starts a draft. Also read the draft cap.
  const [detail, st] = await Promise.all([
    ctx.api.get(`/api/stories/${encodeURIComponent(id)}`, { signal: ctx.signal }).catch((err) => ({ __err: err })),
    loadStatus(ctx),
  ]);
  if (ctx.signal.aborted) return;
  if (st?.pitchStyles && typeof st.pitchStyles === "object") styleInfo = st.pitchStyles;
  if (st?.draftCap) { capLeft = Number(st.draftCap.left); capLine.textContent = `Drafts left today: ${st.draftCap.left} of ${st.draftCap.limit}.`; }
  if (detail?.__err) {
    const err = detail.__err;
    if (err?.name === "AbortError" || err?.handled) return;
    if (err?.status === 409) { problem("sensitive"); return; }
  } else {
    if (detail?.story?.title) forLine.textContent = `For: ${detail.story.title}`;
    if (detail?.story?.sensitive) { problem("sensitive"); return; }
    experts = Array.isArray(detail?.experts) ? detail.experts : [];
  }
  if (started && !capReached()) await start(false); else idle();
}
