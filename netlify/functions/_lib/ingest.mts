// Ingest pipeline: GDELT -> dedupe -> sensitivity -> Haiku score -> bylines -> rank -> Blobs (doc 02, doc 08 §5).
// The caller (ingest-background) has already claimed the job record `ingest-<slot>` (jobs.mts), so this runs once per slot.
// Everything external is injected so it runs on fixtures. Stores headlines, URLs, our own scores and byline NAMES only.
// Stores (Netlify Blobs, keys without a store prefix): articles <id> | stories <id>, index/<ET date>, index/today |
// runs gdelt-backoff | reporters seen/<slug@domain>.
import { createHash } from "node:crypto";
import { scan, buildGroupQueries, buildQuery, domainFilter, nextBackoffMinutes, FEED_DELAYED } from "./gdelt.mts";
import { readBylines, outletDomains } from "./bylines.mts";
import { slug } from "./csv.mts";
import { combinedRank } from "./prompts/score.mts";

// Scoring makes ONE Haiku call PER HEADLINE (buildScoreRequest is per story), at most MAX_SCORED_PER_RUN per run, and at most
// MAX_OTHER_TIER of those for outlets outside the owner's list. Worst case 12 x 48 runs = 576 calls/day, about $0.10 to $0.12/day
// (about 30% of a $0.35 daily budget (now $1.50)); typical days are well below that because most runs find fewer new headlines.
// The score prompt is under 2,048 tokens, so prompt caching may not apply [U: verify on first live run].
export const MAX_SCORED_PER_RUN = 12;
export const MAX_OTHER_TIER = 3;
export const MAX_SCORE_ATTEMPTS = 3;    // a headline whose reply could not be read is retried on later runs, then stored unscored
export const MAX_BYLINE_FETCHES = 5;    // Onyx A1
export const BYLINE_MIN_SCORE = 70;
export const MAX_INDEX = 300;
const TIER_TIEBREAK: Record<string, number> = { priority: 0.4, national: 0.3, trade: 0.2, florida: 0.1 };
export const CAUTION_TEXT = "Tone check: data or policy angle only.";
export const WHY_NOW_LABEL: Record<string, string> = { spike: "Spiking now", breaking: "Breaking", scheduled: "Scheduled release", evergreen: "Evergreen" };

export const storyId = (url: string) => createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 32);
export function canonicalUrl(url: string) { const u = new URL(url); u.search = ""; u.hash = ""; return u.toString(); }
export const etDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
/** Job id for a slot: ingest-<UTC YYYYMMDDTHHMM> floored to 30 minutes (Onyx A6). */
export const ingestSlotId = (d: Date) => {
  const t = new Date(Math.floor(d.getTime() / 1_800_000) * 1_800_000).toISOString();
  return `ingest-${t.slice(0, 4)}${t.slice(5, 7)}${t.slice(8, 10)}T${t.slice(11, 13)}${t.slice(14, 16)}`;
};

/** Ranking, computed at READ time from the raw score (CR-5): combinedRank (freshness, spike, national coverage) plus a tiny tier tiebreak. Sensitive stories sort last. */
export function rankStory(s: any, nowMs: number): number {
  if (s.sensitive) return -1;
  const hoursOld = Math.max(0, (nowMs - Date.parse(s.firstSeen)) / 36e5);
  const r = combinedRank({ newsjack_score: s.score ?? 0, sensitivity: "none" }, { hoursOld: Number.isFinite(hoursOld) ? hoursOld : 0, spiking: !!s.spiking, nationalCoverage: s.tier === "priority" || s.tier === "national" });
  return r + (TIER_TIEBREAK[s.tier] ?? 0);
}

export function outletOf(domain: string, outlets: any): { tier: string; name: string } {
  const d = domain.toLowerCase().replace(/^www\./, "");
  const match = (list: string[] = []) => list.some((x) => d === x || d.endsWith("." + x));
  if (match(outlets.priority)) return { tier: "priority", name: d };
  for (const t of ["national", "trade", "florida"]) if (match(outlets[t])) return { tier: t, name: d };
  return { tier: "other", name: d };
}

// Title keyword assignment, used when the model gives no valid beat. Per-beat excludes act as a post-filter.
export function assignBeat(title: string, beats: { id: string; terms: string[]; exclude?: string[] }[]): string | null {
  const t = title.toLowerCase(); let best: string | null = null; let n = 0;
  for (const b of beats) {
    if ((b.exclude ?? []).some((e) => t.includes(e.replace(/^-/, "").replace(/"/g, "").toLowerCase()))) continue;
    const c = b.terms.filter((x) => t.includes(x.replace(/"/g, "").toLowerCase())).length;
    if (c > n) { n = c; best = b.id; }
  }
  return best;
}

export interface IngestDeps {
  stores: { articles: any; stories: any; runs: any; reporters?: any };
  now?: () => Date;
  beats: { id: string; group: string; terms: string[]; exclude?: string[] }[];
  outlets: any;
  gdeltOrigin?: string;
  fetchImpl?: typeof fetch;          // GDELT
  articleFetch?: typeof fetch;       // article pages (bylines)
  devArticlesBase?: string;          // upstreamBase("articles") in local dev only
  sleep?: (ms: number) => Promise<void>;
  gapMs?: number;
  isSensitive: (s: { title: string; url?: string }) => { sensitive: boolean; reason?: string; caution?: boolean } | Promise<{ sensitive: boolean; reason?: string; caution?: boolean }>;
  score: (items: { id: string; title: string; outlet: string }[]) => Promise<{ id: string; beat?: string; score: number; angle?: string; whyNow?: string; floridaHook?: string; sensitivity?: string }[]>;
}

const get = async (store: any, key: string) => (await store.getWithMetadata(key, { type: "json", consistency: "strong" })) ?? null;

export async function runIngest(d: IngestDeps) {
  const started = Date.now();
  const now = (d.now ?? (() => new Date()))();
  const { articles, stories: storeS, runs } = d.stores;
  // 1. backoff gate (doc 02 §3 rule 3). Backoff state is a strong read in `runs`.
  const bo = (await get(runs, "gdelt-backoff"))?.data;
  if (bo?.until && Date.parse(bo.until) > now.getTime()) return { status: "skipped", reason: "backing off", until: bo.until, delayed: true, banner: FEED_DELAYED, durationMs: Date.now() - started };

  // 2. scan: 2 group ArtLists + 1 rotating step (national ArtList on even ticks, one beat's TimelineVol on odd ticks) = 3 requests
  const groupQueries = buildGroupQueries(d.beats).slice(0, 2);
  const natDomains = [...(d.outlets.priority ?? []), ...(d.outlets.national ?? [])].filter((x: string, i: number, a: string[]) => a.indexOf(x) === i);
  const rot = Math.floor(now.getTime() / 1_800_000);
  let nationalQuery: string | undefined; let timelineBeats: { id: string; query: string }[] = [];
  if (rot % 2 === 0 && natDomains.length && groupQueries.length) {
    const g = groupQueries[(rot / 2) % groupQueries.length];
    nationalQuery = `${buildQuery(d.beats.filter((b) => b.group === g.group).flatMap((b) => b.terms))} ${domainFilter(natDomains)}`;
  } else {
    const b = d.beats[Math.floor(rot / 2) % d.beats.length];
    if (b) timelineBeats = [{ id: b.id, query: buildQuery(b.terms) }];
  }
  const sc = await scan({ origin: d.gdeltOrigin, groupQueries, nationalQuery, timelineBeats, fetchImpl: d.fetchImpl, sleep: d.sleep, gapMs: d.gapMs });

  if (!sc.ok) {
    const failures = (bo?.failures ?? 0) + 1;
    const until = new Date(now.getTime() + nextBackoffMinutes(failures) * 60_000).toISOString();
    await runs.setJSON("gdelt-backoff", { failures, until, reason: sc.reason }, {});
    return { status: "delayed", delayed: true, banner: FEED_DELAYED, reason: sc.reason, until, requests: sc.requests, durationMs: Date.now() - started };
  }
  if (bo?.failures) await runs.setJSON("gdelt-backoff", { failures: 0, until: null }, {}); // reset on success

  // 3. dedupe within the scan, then against Blobs (never re-score a known story). Article blobs are written AFTER the story
  //    record, so a crashed attempt that is retried does not lose stories.
  const spiking = new Set(sc.timelines.filter((t) => t.spiking).map((t) => t.beat));
  const uniq = new Map<string, (typeof sc.articles)[number]>();
  for (const a of sc.articles) { const id = storyId(a.url); if (!uniq.has(id)) uniq.set(id, a); }
  const fresh: { id: string; a: (typeof sc.articles)[number] }[] = [];
  for (const [id, a] of uniq) if (!(await articles.getWithMetadata(id, { type: "json", consistency: "strong" }))) fresh.push({ id, a });

  // 4. sensitivity BEFORE scoring: flagged stories are stored as flagged, never scored, never alerted, never drafted
  const out: any[] = []; const candidates: { id: string; title: string; outlet: string; tier: string; caution?: string }[] = [];
  const meta = new Map<string, { a: any; tier: string }>();
  for (const { id, a } of fresh) {
    const o = outletOf(a.domain, d.outlets); meta.set(id, { a, tier: o.tier });
    const s = await d.isSensitive({ title: a.title, url: a.url });
    if (s.sensitive) out.push({ id, title: a.title, url: a.url, outlet: o.name, beat: assignBeat(a.title, d.beats), score: 0, scored: false, sensitive: true, sensitiveReason: s.reason ?? "Flagged", firstSeen: now.toISOString(), spiking: false, tier: o.tier });
    else candidates.push({ id, title: a.title, outlet: o.name, tier: o.tier, caution: s.caution ? (s.reason || CAUTION_TEXT) : undefined });
  }

  // 5. Haiku score: one batch of <= MAX_SCORED_PER_RUN, national outlets first. The rest are NOT marked seen, so the next run takes them.
  const order = ["priority", "national", "trade", "florida", "other"];
  candidates.sort((x, y) => order.indexOf(x.tier) - order.indexOf(y.tier));
  let others = 0;
  const toScore = candidates.filter((c) => c.tier !== "other" || ++others <= MAX_OTHER_TIER).slice(0, MAX_SCORED_PER_RUN);
  let calls = 0; const scored = new Map<string, any>(); let aiPaused = false;
  if (toScore.length) {
    calls = 1;
    const take = (list: any[]) => { for (const r of list ?? []) if (r && typeof r.id === "string" && Number.isFinite(r.score) && r.score >= 0 && r.score <= 100) scored.set(r.id, r); };
    try { take(await d.score(toScore.map(({ id, title, outlet }) => ({ id, title, outlet })))); }
    catch (e: any) { take(e?.partial); if (e?.name === "AiPausedError" || e?.name === "BudgetBusyError") aiPaused = true; /* other errors: stories stay unscored */ }
  }
  const beatIds = new Set(d.beats.map((b) => b.id));
  const retry: string[] = []; // ids whose reply could not be read: left unseen so a later run tries again
  for (const t of toScore) {
    const m = meta.get(t.id)!; const r = scored.get(t.id);
    const avoid = r?.sensitivity === "avoid"; // the model flag also fails safe
    const beat = r?.beat && beatIds.has(r.beat) ? r.beat : assignBeat(t.title, d.beats);
    if (!r && !aiPaused) { // parse failure or model error: retry up to MAX_SCORE_ATTEMPTS, then keep it unscored (if a beat is known)
      const k = `retry/${t.id}`; const cur = await get(articles, k); const n = (cur?.data?.n ?? 0) + 1;
      await articles.setJSON(k, { n }, {});
      if (n < MAX_SCORE_ATTEMPTS) { retry.push(t.id); continue; }
    }
    if (r && !beat) continue; // a valid score but no beat: off-beat, dropped for good (marker below)
    if (!r && !beat) { if (aiPaused) retry.push(t.id); continue; } // unscored and no beat: nothing useful to show
    const caution = !avoid && (r?.sensitivity === "caution" || !!t.caution);
    out.push({
      id: t.id, title: t.title, url: m.a.url, outlet: t.outlet, beat, score: r ? Math.round(r.score) : 0, scored: !!r,
      sensitive: avoid, sensitiveReason: avoid ? "Flagged by the scoring step" : "",
      caution, cautionReason: caution ? (t.caution || CAUTION_TEXT) : "",
      angle: r?.angle ?? "", whyNow: r?.whyNow ?? "", whyNowLabel: WHY_NOW_LABEL[r?.whyNow ?? ""] ?? "", floridaHook: r?.floridaHook ?? "",
      firstSeen: now.toISOString(), spiking: !!beat && spiking.has(beat), tier: m.tier, bylines: [],
    });
  }
  const bonus = (s: any) => rankStory(s, now.getTime());
  out.sort((x, y) => bonus(y) - bonus(x));

  // 6. bylines for the best stories only (<= 5 fetches, 5 s each; robots cached per domain per day)
  let bylineFetches = 0;
  if (d.articleFetch || d.devArticlesBase) {
    const allowed = outletDomains(d.outlets);
    for (const s of out) {
      if (bylineFetches >= MAX_BYLINE_FETCHES) break;
      if (s.sensitive || !s.scored || s.score < BYLINE_MIN_SCORE) continue;
      bylineFetches++;
      const r: any = await readBylines(s.url, { allowed, fetchImpl: d.articleFetch, devBase: d.devArticlesBase, robotsCache: { store: runs, day: etDate(now) } });
      s.bylines = (r.names ?? []).slice(0, 4).map((n: string) => ({ name: n }));
      if (d.stores.reporters) for (const n of r.names ?? []) {
        const id = `${slug(n)}@${s.outlet}`; const key = `seen/${id}`;
        const cur = await d.stores.reporters.getWithMetadata(key, { type: "json", consistency: "strong" });
        const rec = cur?.data ?? { id, name: n, outlet: s.outlet, beats: {}, firstSeen: now.toISOString() };
        rec.beats[s.beat ?? "other"] = (rec.beats[s.beat ?? "other"] ?? 0) + 1; rec.lastSeen = now.toISOString();
        await d.stores.reporters.setJSON(key, rec, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
      }
    }
  }

  // 7. store: story records first, then article markers, then the day index (single writer: this job holds the slot claim)
  const entries: { id: string; rankScore: number }[] = [];
  for (const s of out) {
    await storeS.setJSON(s.id, s, {});
    await articles.setJSON(s.id, { url: s.url, firstSeen: now.toISOString() }, {});
    entries.push({ id: s.id, rankScore: bonus(s) });
  }
  // sensitive-but-unscored candidates that were beyond the cap are untouched; non-candidates dropped (off-beat) get a marker so they are not re-checked
  for (const { id, a } of fresh) if (!out.some((s) => s.id === id) && toScore.some((t) => t.id === id) && !retry.includes(id)) await articles.setJSON(id, { url: a.url, dropped: true }, {});
  await writeIndexes(storeS, etDate(now), entries);
  const result = { status: "done", requests: sc.requests, newArticles: fresh.length, stored: out.length, scoreCalls: calls, aiPaused, bylineFetches, spikingBeats: [...spiking], durationMs: Date.now() - started };
  return result;
}

async function writeIndexes(store: any, day: string, newEntries: { id: string; rankScore: number }[]) {
  const cur = await get(store, `index/${day}`);
  const merged = new Map<string, number>();
  for (const e of cur?.data?.entries ?? []) merged.set(e.id, e.rankScore);
  for (const e of newEntries) merged.set(e.id, e.rankScore);
  const entries = [...merged].map(([id, rankScore]) => ({ id, rankScore })).sort((a, b) => b.rankScore - a.rankScore).slice(0, MAX_INDEX);
  const body = { day, entries, updatedAt: new Date().toISOString() };
  await store.setJSON(`index/${day}`, body, {});
  await store.setJSON("index/today", body, {});
}
