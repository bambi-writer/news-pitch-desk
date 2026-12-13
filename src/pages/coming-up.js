import { h, replace } from "../components/dom.js";
import { skeleton, stateBlock, loadInto } from "../components/states.js";
import { dateLabel, apTime, nextScan } from "../lib/time.js";
import { loadStatus, statusBanners } from "../lib/status.js";
import { banner } from "../components/states.js";
import { humanBeat } from "./today.js";

export function groupByDate(items) {
  const groups = new Map();
  for (const it of [...items].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    const k = String(it.date ?? "").slice(0, 10);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return groups;
}
const expertName = (e) => (typeof e === "string" ? e : e?.name ?? "");

export async function renderComingUp(ctx) {
  const host = h("div", { class: "stack" });
  const notices = h("div", { class: "stack" });
  replace(ctx.container, h("div", { class: "page page-coming-up" },
    h("h1", { class: "page-title", tabindex: "-1" }, "Coming up"), h("p", { class: "page-lede" }, "Releases and dates worth planning around."), notices, host));
  loadStatus(ctx).then((st) => { if (!ctx.signal.aborted) replace(notices, statusBanners(st, apTime, nextScan).filter((b) => b.kind === "info").map((b) => banner(b.kind, b.text.replace("News feed delayed", "Release dates may be delayed")))); });
  await loadInto(ctx, host, {
    skeletonView: skeleton(3),
    fetch: () => ctx.api.get("/api/coming-up", { signal: ctx.signal }),
    copy: { error: "Couldn't load what's coming up. Try again.", offline: "You're offline. Coming up needs a connection." },
    render: (data) => {
      const items = Array.isArray(data) ? data : data?.items ?? [];
      if (!items.length) { host.append(stateBlock("Nothing scheduled", "No releases or dates in the next 30 days.")); return; }
      for (const [date, list] of groupByDate(items)) {
        host.append(h("section", { class: "story-section" }, h("h2", null, dateLabel(date)),
          h("div", { class: "coming-list" }, list.map((it) => {
            const fred = /fred/i.test(it.source ?? "");
            const hooks = it.hooks ?? [], experts = (it.suggestedExperts ?? []).map(expertName).filter(Boolean);
            return h("article", { class: "coming-item" },
              h("h3", null, `${it.title ?? ""}${it.beat ? " · " + humanBeat(it.beat) : ""}`),
              h("p", { class: "card-meta" }, h("span", null, `Source: ${fred ? "FRED" : "Calendar"}`), h("span", { class: "badge badge-info" }, fred ? "Scheduled release" : "Seasonal")),
              hooks.length ? h("div", null, h("p", null, "Hooks:"), h("ul", null, hooks.map((x) => h("li", null, String(x))))) : null,
              experts.length ? h("p", null, `Experts to ask: ${experts.join(", ")}`) : null);
          }))));
      }
    },
  });
}
