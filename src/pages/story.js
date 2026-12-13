import { h, replace, externalLink } from "../components/dom.js";
import { skeleton, banner, button, stateBlock, linkButton, loadInto } from "../components/states.js";
import { relativeAge } from "../lib/time.js";
import { humanBeat } from "./today.js";
import { expertLabel } from "../lib/expert-status.js";

export const TIER_LABEL = { 0: "Top priority", 1: "National", 2: "Trade", 3: "Florida" };
// The API gives tier as a label ("Top priority", "National", ...); older shapes used 0..3.
export const tierText = (r) => (typeof r.tier === "string" && r.tier ? r.tier : TIER_LABEL[r.tier] ?? "");
export const isTopTier = (r) => r.tier === 0 || r.tier === "0" || r.tier === "Top priority" || r.tierKey === "priority" || /wall street journal|(^|\.)wsj\.com$|^wsj$/i.test(r.outlet ?? "");
const angleText = (a) => (typeof a === "string" ? a : a?.text || a?.angle || a?.headline || "");

// WSJ first, always. If the server list has no tier 0 row, add the WSJ row so the owner always sees it.
export function orderReporters(list, sensitive) {
  if (sensitive) return [];
  const rows = Array.isArray(list) ? list.slice() : [];
  const isTop = isTopTier;
  const top = rows.filter(isTop), rest = rows.filter((r) => !isTop(r));
  if (!top.length) top.push({ name: "", outlet: "The Wall Street Journal", tier: "Top priority", known: true, synthetic: true });
  return [...top, ...rest];
}

function reporterRow(r) {
  const top = isTopTier(r);
  const label = tierText(r);
  return h("li", { class: "reporter-item", "data-priority": top ? "true" : "false" },
    h("p", { class: "row" },
      top ? h("span", { class: "badge badge-wsj" }, "Top priority") : null,
      r.known === false ? h("span", { class: "badge badge-new" }, "New to you") : null),
    h("p", null, r.name ? `${r.name} · ${r.outlet ?? ""}` : String(r.outlet ?? "")),
    !top && label ? h("p", { class: "card-meta" }, label) : null,
    r.sourceUrl ? h("p", null, externalLink(r.sourceUrl, "Read their story")) : null);
}

function expertCard(e) {
  return h("article", { class: "expert-item" },
    h("h3", null, String(e.name ?? "")),
    h("p", null, [e.title, e.department].filter(Boolean).join(", ")),
    e.expertise ? h("p", { class: "muted" }, Array.isArray(e.expertise) ? e.expertise.join("; ") : String(e.expertise)) : null,
    expertLabel(e) ? h("p", null, h("span", { class: "badge badge-info" }, expertLabel(e))) : null,
    e.matchReason ? h("p", null, `Why: ${e.matchReason}`) : null);
}

export async function renderStory(ctx) {
  const host = h("div", { class: "stack" });
  const title = h("h1", { class: "page-title", tabindex: "-1" }, "Story");
  replace(ctx.container, h("div", { class: "page page-story" },
    h("p", null, h("a", { href: "/", "aria-label": "Back to Today" }, "\u2039 Today")), title, host));
  const id = ctx.params.id;
  await loadInto(ctx, host, {
    skeletonView: skeleton(3),
    fetch: () => ctx.api.get(`/api/stories/${encodeURIComponent(id)}`, { signal: ctx.signal }),
    copy: { error: "Couldn't load this story. Try again.", offline: "You're offline. This needs a connection." },
    notFound: () => { title.textContent = "Story not found"; return h("div", { class: "page" }, stateBlock("Story not found", "It may have aged out. Go back to Today.", linkButton("/", "Open Today", "btn btn-primary"))); },
    render: (data) => {
      const s = data.story || {};
      const sensitive = s.sensitive === true;
      const ex = data.experts || [], an = data.angles || [];
      const meta = [humanBeat(s.beatLabel || s.beat), s.score != null ? `Score ${Math.round(s.score)}` : "", s.spiking ? "Spiking now" : ""].filter(Boolean).join(" · ");
      title.textContent = String(s.title ?? "");
      const head = h("div", { class: "stack" },
        h("p", { class: "card-meta" }, `${s.outlet ?? ""}${s.firstSeen ? " · " + relativeAge(s.firstSeen) : ""}`, " · ", externalLink(s.url, "Read story", { "aria-label": `Read story at ${s.outlet ?? "the publisher"}` })),
        meta ? h("p", { class: "card-meta" }, meta) : null);
      const cols = h("div", { class: "stack" });
      if (sensitive) {
        cols.append(banner("warning", `Flagged: not for pitching.${s.sensitiveReason ? " " + s.sensitiveReason : ""}`));
        replace(host, head, cols);
        return;
      }
      if (s.caution === true) cols.append(banner("info", s.cautionReason ? `Tone check: ${s.cautionReason}` : "Tone check: data or policy angle only. Don't lead with the human distress."));
      cols.append(button("Draft pitch", () => ctx.navigate(`/stories/${encodeURIComponent(s.id ?? id)}/draft?start=1`), "btn btn-primary btn-block"));
      cols.append(h("section", { class: "story-section" }, h("h2", null, "Angle"),
        an.length ? h("ul", { class: "stack" }, an.map((a) => h("li", null, angleText(a)))) : h("p", { class: "muted" }, "No angle yet.")));
      cols.append(h("section", { class: "story-section" }, h("h2", null, "Faculty expert"),
        ex.length ? h("div", { class: "expert-list" }, ex.slice(0, 3).map(expertCard))
          : h("p", { class: "muted" }, "No faculty match yet. Upload faculty in More. ", h("a", { href: "/more/experts" }, "Upload experts"))));
      const reps = orderReporters(data.reporters, false);
      cols.append(h("section", { class: "story-section" }, h("h2", null, "Reporters"),
        h("ul", { class: "reporter-list" }, reps.map(reporterRow)),
        h("p", { class: "muted" }, "Names and outlets only. Find contact details in your own sources.")));
      replace(host, head, cols);
    },
  });
}
