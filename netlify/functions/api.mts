// GET /api/stories?view=today · GET /api/stories/:id · GET /api/coming-up · GET /api/status   (all super_admin at aal2)
// No per-view AI (Onyx A8): angles are the scoring angle plus deterministic playbook templates; experts come from deterministic matching.
import { guarded, STORY_ID, roster, type BaseDeps } from "./_lib/api-common.mts";
import { errorResponse, json, methodNotAllowed } from "./_lib/http.mts";
import { liveStores, siteConfig } from "./_lib/news-runtime.mts";
import { upstreamBase } from "./_lib/site.mts";
import { matchExperts } from "./_lib/matching.mts";
import { outletOf, etDate, rankStory, CAUTION_TEXT } from "./_lib/ingest.mts";
import { fetchUpcoming } from "./_lib/fred.mts";
import { isSensitive } from "./_lib/sensitivity.mts";
import { PITCH_STYLES } from "./_lib/prompts/pitch.mts";
import { PITCH_DRAFT_DAILY_CAP, PITCH_CAP_MESSAGE, pitchKey, etDay } from "./_lib/budget.mts";

export const config = { path: ["/api/stories", "/api/stories/*", "/api/coming-up", "/api/status"] };

export interface ApiDeps extends BaseDeps {
  beats: any[]; outlets: any; calendar: any[];
  fetchFred?: typeof fetchUpcoming;
}
const TIER_LABEL: Record<string, string> = { priority: "Top priority", national: "National", trade: "Trade", florida: "Florida", other: "Other" };
const TIER_ORDER = ["priority", "national", "trade", "florida", "other"];
const STALE_FRED_MS = 8 * 864e5;

// status: ready | needs_coaching | instructor_your_call | rank_unknown | not_offered. note: the plain label ("" when ready).
const publicExpert = (e: any, m: any) => ({ id: e.id, name: e.name, title: e.title ?? "", rank: e.rank ?? "", department: e.department ?? "", expertise: e.expertise ?? [], matchReason: m.matchReason, status: m.status, needsCoaching: m.needsCoaching, caseByCase: m.caseByCase, notOffered: m.notOffered, note: m.note });
const cautionOf = (s: any, flagged: boolean) => { if (flagged) return { caution: false, cautionReason: "" }; const c = !!s.caution || isSensitive({ title: s.title }).caution; return { caution: c, cautionReason: c ? (s.cautionReason || CAUTION_TEXT) : "" }; };

export function playbookAngles(story: any, deps: Pick<ApiDeps, "beats" | "calendar" | "outlets">, today: string) {
  const out: { type: string; text: string }[] = [];
  if (story.angle) out.push({ type: "scoring", text: story.angle });
  const beat = deps.beats.find((b) => b.id === story.beat);
  if (story.floridaHook || beat?.floridaHooks?.[0]) out.push({ type: "florida_localization", text: `Florida angle: ${story.floridaHook || beat.floridaHooks[0]}` });
  out.push({ type: "next_day", text: "Next-day follow: what happens next, and who is affected locally?" });
  out.push({ type: "data_explainer", text: "Data explainer: what the numbers mean and what to watch next." });
  if (beat?.tradeOutlets?.length) out.push({ type: "trade_deep_dive", text: `Trade deep-dive for ${beat.tradeOutlets.slice(0, 2).join(" or ")}` });
  out.push({ type: "op_ed", text: "Op-ed or LinkedIn piece by the expert or the Dean." });
  for (const c of deps.calendar ?? []) if (c.start <= today && today <= c.end && (c.beat === story.beat || (c.alsoBeats ?? []).includes(story.beat))) for (const a of (c.angles ?? []).slice(0, 2)) out.push({ type: "seasonal", text: `${c.title}: ${a}` });
  return out.slice(0, 8);
}

export function makeApi(deps: ApiDeps) {
  const now = () => (deps.now ?? (() => new Date()))();
  const S = deps.stores;

  async function todayView(rid: string) {
    const idx = (await S.stories.getWithMetadata("index/today", { type: "json" }))?.data;
    const day = etDate(now());
    const entries = idx?.day === day ? idx.entries.slice(0, 60) : [];
    const experts = await roster(S.experts);
    const loaded: any[] = [];
    for (const e of entries) { const s = (await S.stories.getWithMetadata(e.id, { type: "json" }))?.data; if (s) loaded.push(s); }
    const nowMs = now().getTime();
    loaded.sort((a, b) => rankStory(b, nowMs) - rankStory(a, nowMs)); // ranked at read time from the raw score (freshness, spike, national coverage)
    const rows: any[] = [];
    let rank = 0;
    for (const s of loaded) {
      const flagged = !!s.sensitive || isSensitive({ title: s.title }).sensitive; // re-check in code every time
      const top = flagged ? null : matchExperts({ title: s.title, beat: s.beat, angle: s.angle }, experts, 1)[0];
      const ex = top ? experts.find((x: any) => x.id === top.id) : null;
      const o = outletOf(s.outlet ?? "", deps.outlets);
      rows.push({
        id: s.id, title: s.title, url: s.url, outlet: s.outlet, beat: s.beat, score: s.score, rank: ++rank, scored: !!s.scored,
        sensitive: flagged, sensitiveReason: flagged ? (s.sensitiveReason || "Flagged") : "", ...cautionOf(s, flagged),
        firstSeen: s.firstSeen, spiking: !!s.spiking, tier: o.tier, tierLabel: TIER_LABEL[o.tier],
        angle: flagged ? "" : s.angle ?? "", whyNow: flagged ? "" : s.whyNowLabel ?? "",
        topExpert: ex ? { id: ex.id, name: ex.name, status: top!.status, note: top!.note } : null,
      });
    }
    return rows;
  }

  async function storyDetail(id: string) {
    const s = (await S.stories.getWithMetadata(id, { type: "json" }))?.data;
    if (!s) return null;
    const flagged = !!s.sensitive || isSensitive({ title: s.title }).sensitive;
    const story = { id: s.id, title: s.title, url: s.url, outlet: s.outlet, beat: s.beat, score: s.score, scored: !!s.scored, sensitive: flagged, sensitiveReason: flagged ? (s.sensitiveReason || "Flagged") : "", ...cautionOf(s, flagged), firstSeen: s.firstSeen, spiking: !!s.spiking, whyNow: s.whyNowLabel ?? "" };
    if (flagged) return { story, angles: [], experts: [], reporters: [], wsj: { priority: true, label: "Top priority", reporters: [] } };
    const today = etDate(now());
    const allExperts = await roster(S.experts);
    const experts = matchExperts({ title: s.title, beat: s.beat, angle: s.angle }, allExperts, 3).map((m) => publicExpert(allExperts.find((e: any) => e.id === m.id), m));
    const imported: any[] = (await S.reporters.getWithMetadata("imported", { type: "json" }))?.data?.records ?? [];
    const byId = new Map(imported.map((r) => [r.id, r]));
    const rows: any[] = [];
    const seen = new Set<string>();
    const push = (r: any) => { const k = `${String(r.name).toLowerCase()}@${r.domain}`; if (seen.has(k)) return; seen.add(k); rows.push(r); };
    for (const b of s.bylines ?? []) {
      const domain = String(s.outlet);
      const o = outletOf(domain, deps.outlets);
      const known = [...byId.values()].some((r) => r.name.toLowerCase() === b.name.toLowerCase() && r.domain === domain);
      push({ name: b.name, outlet: domain, domain, tier: TIER_LABEL[o.tier], tierKey: o.tier, known, sourceUrl: s.url });
    }
    for (const r of imported) {
      if (s.beat && !(r.beats ?? []).includes(s.beat)) continue;
      const o = outletOf(r.domain || "", deps.outlets);
      push({ name: r.name, outlet: r.outlet || r.domain, domain: r.domain, tier: TIER_LABEL[o.tier], tierKey: o.tier, known: true, sourceUrl: "" });
    }
    rows.sort((a, b) => TIER_ORDER.indexOf(a.tierKey) - TIER_ORDER.indexOf(b.tierKey)); // stable: bylined first within a tier; WSJ (priority) always first
    const reporters = rows.slice(0, 8).map(({ tierKey, domain, ...r }) => r);
    const wsj = { priority: true, label: "Top priority", reporters: rows.filter((r) => r.tierKey === "priority").map((r) => r.name) };
    return { story, angles: playbookAngles(s, deps, today), experts, reporters, wsj };
  }

  async function comingUp() {
    const today = etDate(now()); const nowMs = now().getTime();
    let fred = (await S.runs.getWithMetadata("fred-upcoming", { type: "json", consistency: "strong" }))?.data;
    if (!fred || nowMs - Date.parse(fred.fetchedAt) > STALE_FRED_MS) {
      const key = deps.env ? deps.env.FRED_API_KEY : process.env.FRED_API_KEY;
      if (key) {
        const r = await (deps.fetchFred ?? fetchUpcoming)({ origin: upstreamBase("fred"), apiKey: key, today, days: 14 });
        if (r.ok) { fred = { fetchedAt: now().toISOString(), hooks: r.hooks }; await S.runs.setJSON("fred-upcoming", fred, {}); }
      }
    }
    const experts = await roster(S.experts);
    const items: any[] = [];
    const hookOf = (beat: string) => (deps.beats.find((b) => b.id === beat)?.floridaHooks ?? []).slice(0, 2);
    for (const h of fred?.hooks ?? []) if (h.date >= today) items.push({ date: h.date, title: h.name, beat: h.beat, source: "FRED", hooks: hookOf(h.beat), suggestedExperts: matchExperts({ title: h.name, beat: h.beat }, experts, 2).map((m) => ({ id: m.id, name: experts.find((e: any) => e.id === m.id)?.name })) });
    const horizon = new Date(nowMs + 30 * 864e5).toISOString().slice(0, 10);
    for (const c of deps.calendar ?? []) for (const k of c.keyDates ?? []) if (k.date >= today && k.date <= horizon) items.push({ date: k.date, title: `${k.name} (${c.title})`, beat: c.beat, source: "calendar", hooks: (c.angles ?? []).slice(0, 2), suggestedExperts: matchExperts({ title: `${c.title} ${k.name}`, beat: c.beat }, experts, 2).map((m) => ({ id: m.id, name: experts.find((e: any) => e.id === m.id)?.name })) });
    return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  async function status() {
    const bo = (await S.runs.getWithMetadata("gdelt-backoff", { type: "json", consistency: "strong" }))?.data;
    const delayed = !!(bo?.until && Date.parse(bo.until) > now().getTime());
    const used = ((await S.runs.getWithMetadata(pitchKey(now().getTime()), { type: "json", consistency: "strong" }))?.data?.ids ?? []).length;
    const paused = (await S.runs.getWithMetadata("ai/paused", { type: "json", consistency: "strong" }))?.data?.paused === true;
    return { newsFeedDelayed: delayed, newsFeedMessage: delayed ? "News feed delayed" : "", delayedUntil: delayed ? bo.until : null,
      aiPaused: paused, aiMessage: paused ? "AI paused: monthly limit reached" : "",
      draftCap: { used, limit: PITCH_DRAFT_DAILY_CAP, left: Math.max(0, PITCH_DRAFT_DAILY_CAP - used), message: used >= PITCH_DRAFT_DAILY_CAP ? PITCH_CAP_MESSAGE : "" },
      pitchStyles: PITCH_STYLES, day: etDay(now().getTime()), attribution: { text: "News signals: GDELT Project", url: "https://www.gdeltproject.org/" } };
  }

  return guarded("api", deps, async (req, _ctx, _auth, rid) => {
    if (req.method !== "GET") return methodNotAllowed(["GET"], rid);
    const p = new URL(req.url).pathname.replace(/\/+$/, "");
    if (p === "/api/stories") {
      const view = new URL(req.url).searchParams.get("view") ?? "today";
      if (view !== "today") return errorResponse(400, "bad_view", { requestId: rid });
      return json(200, await todayView(rid));
    }
    const m = /^\/api\/stories\/([^/]+)$/.exec(p);
    if (m) {
      if (!STORY_ID.test(m[1])) return errorResponse(404, "not_found", { requestId: rid });
      const d = await storyDetail(m[1]);
      return d ? json(200, d) : errorResponse(404, "not_found", { requestId: rid });
    }
    if (p === "/api/coming-up") return json(200, await comingUp());
    if (p === "/api/status") return json(200, await status());
    return errorResponse(404, "not_found", { requestId: rid });
  });
}

export default (req: Request, context: any) => makeApi({ stores: liveStores(), beats: siteConfig.beats, outlets: siteConfig.outlets, calendar: siteConfig.calendar })(req, context);
