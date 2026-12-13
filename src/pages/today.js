import { h, replace, nextId } from "../components/dom.js";
import { skeleton, banner, button, stateBlock, loadInto } from "../components/states.js";
import { apTime, nextScan, relativeAge, etParts, endSentence } from "../lib/time.js";
import { loadStatus, statusBanners } from "../lib/status.js";
import { expertLabel } from "../lib/expert-status.js";

export function humanBeat(b) {
  const s = String(b ?? "").replace(/[-_]+/g, " ").replace(/\band\b/g, "&").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}
const firstText = (a) => (typeof a === "string" ? a : a?.text || a?.angle || a?.headline || "");

export function storyCard(s, ctx) {
  const id = nextId("story");
  const sensitive = s.sensitive === true;
  const whyNow = s.whyNow || (s.spiking ? "Spiking now" : isToday(s.firstSeen) ? "New today" : "");
  const angle = firstText(s.angle ?? s.angles?.[0]);
  const eName = s.topExpert?.name ?? s.topExpert ?? s.expert;
  const eNote = typeof s.topExpert === "object" ? expertLabel(s.topExpert) : "";
  const expert = eName ? `${eName}${eNote ? ` (${eNote})` : ""}` : "";
  const tone = s.caution === true && !sensitive;
  const age = relativeAge(s.firstSeen);
  return h("article", { class: "card", "aria-labelledby": id, "data-sensitive": sensitive ? "true" : "false" },
    sensitive ? h("p", null, h("span", { class: "badge badge-sensitive" }, "Flagged: not for pitching")) : null,
    sensitive && s.sensitiveReason ? h("p", { class: "card-meta" }, String(s.sensitiveReason)) : null,
    tone ? h("p", null, h("span", { class: "badge badge-info" }, "Tone check")) : null,
    tone ? h("p", { class: "card-meta" }, s.cautionReason ? `Tone check: ${s.cautionReason}` : "Tone check: data or policy angle only.") : null,
    h("p", { class: "card-meta" }, sensitive ? h("span", null, "Sensitive") : null, h("span", null, `${humanBeat(s.beatLabel || s.beat)}${s.beat || s.beatLabel ? " · " : ""}`), h("span", { class: "score" }, `Score ${Math.round(Number(s.score) || 0)}`)),
    h("h2", { class: "card-title", id }, h("a", { href: `/stories/${encodeURIComponent(s.id)}` }, String(s.title ?? ""))),
    h("p", { class: "card-meta" }, h("span", null, String(s.outlet ?? "")), age ? h("span", null, " · ", h("time", { datetime: isoOf(s.firstSeen) }, age)) : null),
    whyNow ? h("p", null, whyNow) : null,
    angle ? h("p", null, `Angle: ${angle}`) : null,
    expert ? h("p", null, `Expert: ${expert}`) : null,
    h("div", { class: "card-actions" },
      sensitive ? null : button("Draft pitch", () => ctx.navigate(`/stories/${encodeURIComponent(s.id)}/draft?start=1`), "btn btn-primary", { "aria-label": `Draft pitch: ${s.title}` }),
      h("a", { class: "btn btn-plain", href: `/stories/${encodeURIComponent(s.id)}`, "aria-label": `Details: ${s.title}` }, "Details")));
}

function isoOf(t) { const d = new Date(t); return Number.isNaN(+d) ? false : d.toISOString(); }
function isToday(t) {
  if (!t) return false;
  const d = new Date(t); if (Number.isNaN(+d)) return false;
  return etParts(d).key === etParts(new Date()).key;
}

export async function renderToday(ctx) {
  const list = h("div", { class: "card-list", "aria-live": "off" });
  const statusLine = h("p", { class: "page-lede", role: "status" });
  const notices = h("div", { class: "stack" });
  const refresh = button("Refresh", () => load(), "btn btn-secondary");
  replace(ctx.container, h("div", { class: "page page-today" },
    h("h1", { class: "page-title", tabindex: "-1" }, "Today"), statusLine, notices, h("div", { class: "row" }, refresh), list, h("div", { id: "install-slot" })));
  ctx.mountInstall?.(ctx.container.querySelector("#install-slot"));

  const load = () => loadInto(ctx, list, {
    skeletonView: skeleton(4),
    fetch: () => ctx.api.get("/api/stories?view=today", { signal: ctx.signal }),
    copy: { error: "Couldn't load today's stories. Try again.", offline: "You're offline. Today needs a connection." },
    render: (data) => {
      const stories = Array.isArray(data) ? data : data?.stories ?? [];
      const delayed = !Array.isArray(data) && data?.feedDelayed;
      const n = stories.filter((s) => !s.sensitive).length;
      statusLine.textContent = `Loaded at ${apTime(new Date())} · ${n} ${n === 1 ? "angle" : "angles"}`;
      if (delayed && !notices.querySelector(".banner")) notices.append(banner("info", `News feed delayed. Retrying at ${endSentence(apTime(nextScan()))}`));
      if (!stories.length) { list.append(stateBlock("Quiet so far", `No strong angles yet. The next scan runs at ${endSentence(apTime(nextScan()))}`, button("Refresh", () => load(), "btn btn-secondary"))); return; }
      for (const s of stories) list.append(storyCard(s, ctx));
    },
  });
  loadStatus(ctx).then((st) => { if (ctx.signal.aborted) return; replace(notices, statusBanners(st, apTime, nextScan).map((b) => banner(b.kind, b.text))); });
  await load();
}
