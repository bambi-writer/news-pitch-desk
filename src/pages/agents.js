// Agent Console pages: loaded lazily from /console.js (separate bundle, never cached by the service worker).
import { h, replace, multiline, nextId, externalLink } from "../components/dom.js";
import { skeleton, banner, button, stateBlock, linkButton, loadInto } from "../components/states.js";
import { proposalCard, STATUS_TEXT } from "../components/proposal-card.js";
import { isAiPaused, isBudgetUsed } from "../lib/api-core.js";
import { relativeAge } from "../lib/time.js";
import { setUnsaved } from "../lib/unsaved.js";

const MODEL_LABEL = (m) => (m ? String(m).charAt(0).toUpperCase() + String(m).slice(1) : "");
let roster = [];
export const agentName = (name) => roster.find((a) => a.name === name)?.displayName || name;
const proposalsOf = (d) => (Array.isArray(d) ? d : d?.proposals ?? []);

export async function renderAgents(ctx) {
  const host = h("div", { class: "stack" });
  const waiting = h("div", { id: "waiting" });
  replace(ctx.container, h("div", { class: "page page-agents" },
    h("h1", { class: "page-title", tabindex: "-1" }, "Agents"),
    h("p", { class: "page-lede" }, "Chat with the team. Changes only go live when you approve them."),
    h("p", null, h("a", { href: "/agents/history" }, "History")), waiting, host));
  await loadInto(ctx, host, {
    skeletonView: skeleton(6),
    fetch: () => ctx.api.get("/api/console/agents", { signal: ctx.signal }),
    copy: { error: "Couldn't load the team. Try again.", offline: "You're offline. Agents need a connection." },
    render: (list) => {
      roster = Array.isArray(list) ? list : [];
      if (!roster.length) { host.append(stateBlock("No agents found.", "Try again later.", button("Try Again", () => ctx.rerender?.(), "btn btn-primary"))); return; }
      host.append(h("div", { class: "agent-list" }, roster.map((a) => {
        const id = nextId("agent");
        return h("article", { class: "agent-card", "aria-labelledby": id },
          h("h2", { id }, a.displayName || a.name),
          h("p", null, `${a.name} · ${MODEL_LABEL(a.model)}`),
          a.modelId ? h("p", { class: "card-meta" }, `Model: ${a.modelId}`) : null,
          a.personality ? h("p", null, String(a.personality)) : null,
          a.knowledgeFolder ? h("p", { class: "card-meta" }, `Knowledge folder: ${a.knowledgeFolder}`) : null,
          h("div", { class: "card-actions" }, h("a", { class: "btn btn-primary", href: `/agents/${encodeURIComponent(a.name)}`, "aria-label": `Chat with ${a.displayName || a.name}` }, "Chat")));
      })));
    },
  });
  try {
    const pend = proposalsOf(await ctx.api.get("/api/console/proposals", { signal: ctx.signal })).filter((p) => p.status === "pending");
    ctx.setWaiting?.(pend.length);
    if (pend.length) replace(waiting, banner("info", `${pend.length} ${pend.length === 1 ? "change is" : "changes are"} waiting for you.`, h("a", { class: "btn btn-secondary", href: `/agents/proposals/${encodeURIComponent(pend[0].id)}` }, "Review")));
  } catch { /* the list is optional */ }
}

async function ensureRoster(ctx) {
  if (roster.length) return;
  try { const l = await ctx.api.get("/api/console/agents", { signal: ctx.signal }); roster = Array.isArray(l) ? l : []; } catch { /* name falls back to id */ }
}

export function classifyChatError(err) {
  const t = `${err?.code ?? ""} ${err?.message ?? ""}`;
  if (err?.status === 0) return { kind: "offline", text: "You're offline. Chat needs a connection.", retry: true };
  if (isAiPaused(err)) return { kind: "paused", text: "AI paused: monthly limit reached.", retry: false };
  if (isBudgetUsed(err)) return { kind: "budget", text: "Today's AI budget is used up. It resets at midnight ET.", retry: false };
  if (err?.status === 429 || /rate/i.test(t)) return { kind: "rate", text: "Too many messages. Wait a minute, then try again.", retry: true };
  if (/console.*(off|disabled)|kill/i.test(t)) return { kind: "off", text: "The Agent Console is turned off.", retry: false };
  return { kind: "other", text: "Something went wrong. Try again.", retry: true };
}

export async function renderChat(ctx) {
  const name = ctx.params.name;
  await ensureRoster(ctx);
  const who = agentName(name);
  const agent = roster.find((a) => a.name === name);
  const log = h("div", { class: "chat-log", role: "log", "aria-label": "Conversation", "aria-live": "polite" });
  const typing = h("p", { class: "chat-typing", role: "status" });
  const errBox = h("div", { role: "status" }); // polite: no-retry notices (AI paused, budget) are announced here
  const input = h("textarea", { class: "textarea", id: "chat-input", rows: "3", "aria-describedby": "chat-hint" });
  const ask = h("button", { type: "button", class: "btn btn-primary", disabled: true }, "Ask");
  const stop = h("button", { type: "button", class: "btn btn-secondary", hidden: true }, "Stop");
  const composer = h("div", { class: "stack" },
    h("div", { class: "field" }, h("label", { class: "field-label", for: "chat-input" }, "Message"), h("p", { class: "field-hint", id: "chat-hint" }, "Ask or give a task"), input),
    h("div", { class: "chat-composer" }, ask, stop));
  const empty = h("p", { class: "muted" }, `Say what you need. ${who} can propose changes, but nothing goes live until you approve.`);
  replace(ctx.container, h("div", { class: "page page-chat" },
    h("p", null, h("a", { href: "/agents", "aria-label": "Back to Agents" }, "‹ Agents")),
    h("h1", { class: "page-title", tabindex: "-1" }, `Chat with ${who}`),
    agent ? h("p", { class: "muted" }, `${agent.name} · ${MODEL_LABEL(agent.model)}`) : null,
    empty, log, typing, errBox, composer));

  const history = [];
  let ctl = null, last = null;
  ctx.signal.addEventListener("abort", () => ctl?.abort(), { once: true });
  const busy = (b) => { ask.hidden = b; stop.hidden = !b; input.readOnly = b; typing.textContent = b ? `${who} is writing…` : ""; };
  input.addEventListener("input", () => { ask.disabled = !input.value.trim(); setUnsaved("chat", !!input.value.trim()); });
  ctx.signal.addEventListener("abort", () => setUnsaved("chat", false), { once: true });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } });
  ask.addEventListener("click", () => submit());
  stop.addEventListener("click", () => ctl?.abort());

  const bubble = (cls, label, text) => h("article", { class: `chat-message ${cls}` }, h("p", { class: "chat-meta" }, label), h("div", { class: "chat-text" }, multiline(text)));
  // Streamed text shows in a hidden-from-readers area (no per-token announcements). When the reply is finished, the
  // finished message is appended to the polite log in one go, so it is announced once (D-8).
  const live = h("div", { class: "chat-log", "aria-hidden": "true" });
  log.after(live);
  let failedOut = null;

  async function send(text, { retry = false } = {}) {
    empty.hidden = true; replace(errBox);
    if (failedOut) { failedOut.remove(); failedOut = null; }
    if (!retry) { // a retry must not add the question twice (D-7)
      history.push({ role: "user", content: text });
      log.append(bubble("chat-message-user", "You", text));
    }
    const out = bubble("chat-message-agent", who, "");
    const outText = out.querySelector(".chat-text");
    replace(live, out);
    ctl = new AbortController(); busy(true);
    let acc = "", failed = null, stopped = false;
    const proposals = [];
    try {
      await ctx.api.stream("/api/console/chat", { agent: name, messages: history }, {
        signal: ctl.signal,
        onEvent: (ev) => {
          if (ev.type === "text") { acc += ev.delta ?? ev.text ?? ""; replace(outText, multiline(acc)); }
          else if (ev.type === "proposal") proposals.push(ev);
          else if (ev.type === "error") failed = classifyChatError({ code: ev.code, message: ev.message, status: ev.status });
        },
      });
    } catch (err) {
      if (err?.name === "AbortError") stopped = true;
      else if (err?.handled) { busy(false); replace(live); return; }
      else failed = classifyChatError(err);
    }
    replace(live);
    if (stopped) acc = `${acc}${acc ? "\n" : ""}Stopped.`;
    if (acc) {
      const done = bubble("chat-message-agent", who, acc);
      log.append(done); // appended to the polite log once
      if (!failed) failedOut = null; else failedOut = done;
      if (!stopped && !failed) history.push({ role: "assistant", content: acc });
    }
    for (const ev of proposals) {
      const p = ev.proposal && ev.proposal.diff !== undefined ? ev.proposal : null;
      const show = (pp) => log.append(proposalCard(pp, ctx, { displayName: who }));
      if (p) show(p); else if (ev.id) ctx.api.get(`/api/console/proposals/${encodeURIComponent(ev.id)}`).then(show).catch(() => {});
    }
    busy(false);
    if (failed) {
      if (failed.retry) ctx.alert(failed.text);
      replace(errBox, banner(failed.kind === "offline" ? "offline" : "error", failed.text, failed.retry ? button("Try Again", () => retry_(), "btn btn-primary") : null));
      if (failed.kind === "off") composer.hidden = true;
      if (!failed.retry) { // AI paused / budget used / console off: explain and stop (no retry)
        ask.disabled = true; input.disabled = true;
        const hint = document.getElementById("chat-hint"); if (hint) hint.textContent = failed.text;
      }
    } else ctx.status(`${who} finished writing.`);
    ctl = null;
  }
  const retry_ = () => { if (last) send(last, { retry: true }); };
  function submit() {
    const text = input.value.trim();
    if (!text || ctl) return;
    last = text; input.value = ""; ask.disabled = true;
    send(text);
  }
}

export async function renderProposal(ctx) {
  const host = h("div", { class: "stack" });
  replace(ctx.container, h("div", { class: "page page-proposal" }, h("p", null, h("a", { href: "/agents", "aria-label": "Back to Agents" }, "‹ Agents")), h("h1", { class: "page-title", tabindex: "-1" }, "Proposed change"), host));
  await ensureRoster(ctx);
  await loadInto(ctx, host, {
    skeletonView: skeleton(1),
    fetch: () => ctx.api.get(`/api/console/proposals/${encodeURIComponent(ctx.params.id)}`, { signal: ctx.signal }),
    copy: { error: "Couldn't load this change. Try again.", offline: "You're offline. Agents need a connection." },
    notFound: () => stateBlock("Change not found", "It may have been removed.", linkButton("/agents", "Open Agents", "btn btn-primary")),
    render: (p) => host.append(proposalCard(p?.proposal ?? p, ctx, { displayName: agentName((p?.proposal ?? p)?.agent) })),
  });
}

export async function renderHistory(ctx) {
  const host = h("div", { class: "stack" });
  replace(ctx.container, h("div", { class: "page page-history" }, h("p", null, h("a", { href: "/agents", "aria-label": "Back to Agents" }, "‹ Agents")), h("h1", { class: "page-title", tabindex: "-1" }, "History"), host));
  await loadInto(ctx, host, {
    skeletonView: skeleton(3),
    fetch: () => ctx.api.get("/api/console/history", { signal: ctx.signal }),
    copy: { error: "Couldn't load the history. Try again.", offline: "You're offline. Agents need a connection." },
    render: (d) => {
      const items = Array.isArray(d) ? d : d?.entries ?? d?.history ?? [];
      if (!items.length) { host.append(stateBlock("Nothing yet.", "Approved and rejected changes show up here.")); return; }
      host.append(h("ul", { class: "card-list" }, items.map((e) => {
        const st = String(e.action || e.status || e.outcome || "").toLowerCase();
        const label = /commit|approv/.test(st) ? "Approved" : /reject/.test(st) ? "Rejected" : /expir/.test(st) ? "Expired" : STATUS_TEXT[st] ? STATUS_TEXT[st].replace(/\.$/, "") : (st || "Update");
        const at = e.at ?? e.time ?? e.createdAt ?? e.endedAt;
        return h("li", { class: "card" },
          h("p", { class: "card-title" }, `${label}: ${e.path ?? ""}`),
          h("p", { class: "card-meta" }, [at ? relativeAge(at) : "", e.actor === "you" || e.actor === undefined ? "you" : String(e.actor)].filter(Boolean).join(" · ")),
          e.commitUrl ? h("p", null, externalLink(e.commitUrl, "View commit")) : null);
      })));
    },
  });
}
