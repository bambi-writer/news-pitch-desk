// Ingest pipeline: GDELT -> dedupe -> sensitivity -> Haiku score -> rank -> Blobs (doc 02, doc 08 §5).
// Everything external is injected so it runs on fixtures: `fetchImpl` (GDELT), `score` (wraps callClaude + Charlene's prompt),
// `isSensitive` (Charlene's sensitivity.mts). Stores headlines, URLs and our own scores only: no article text.
import { createHash } from "node:crypto";
import { scan, buildGroupQueries, buildQuery, domainFilter, nextBackoffMinutes, FEED_DELAYED } from "./gdelt.mts";
import { claimRun } from "./jobs.mts";

export const SCORE_BATCH = 25;      // headlines per Haiku call
export const MAX_SCORE_CALLS = 2;   // per run: <= 50 new headlines scored
export const MAX_STORIES_INDEX = 500;
const TIER_BONUS: Record<string, number> = { priority: 6, national: 4, trade: 2, florida: 1 };

export const storyId = (url: string) => createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 32);
export function canonicalUrl(url: string) { const u = new URL(url); u.search = ""; u.hash = ""; return u.toString(); }

export function outletOf(domain: string, outlets: any): { tier: string; name: string } {
  const d = domain.toLowerCase().replace(/^www\./, "");
  const match = (list: string[] = []) => list.some((x) => d === x || d.endsWith("." + x));
  if ((outlets.priority ?? []).some((x: string) => d === x || d.endsWith("." + x))) return { tier: "priority", name: d };
  for (const t of ["national", "trade", "florida"]) if (match(outlets[t])) return { tier: t, name: d };
  return { tier: "other", name: d };
}

// Title keyword assignment, used when the model gives no valid beat. `beats[].terms` are GDELT phrases (quotes stripped).
export function assignBeat(title: string, beats: { id: string; terms: string[]; exclude?: string[] }[]): string | null {
  const t = title.toLowerCase(); let best: string | null = null; let n = 0;
  for (const b of beats) {
    if ((b.exclude ?? []).some((e) => t.includes(e.replace(/^-/, "").replace(/"/g, "").toLowerCase()))) continue; // per-beat excludes are a post-filter
    const c = b.terms.filter((x) => t.includes(x.replace(/"/g, "").toLowerCase())).length;
    if (c > n) { n = c; best = b.id; }
  }
  return best;
}

export interface IngestDeps {
  store: any;
  now?: () => Date;
  beats: { id: string; group: string; terms: string[]; exclude?: string[] }[];
  outlets: any;
  gdeltOrigin?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  gapMs?: number;
  isSensitive: (s: { title: string; url?: string }) => { sensitive: boolean; reason?: string } | Promise<{ sensitive: boolean; reason?: string }>;
  // Scores up to SCORE_BATCH headlines in ONE model call. Returns [{id, beat, score 0-100, sensitivity?, ...}]; invalid items dropped by the caller's validator.
  score: (items: { id: string; title: string; outlet: string }[]) => Promise<{ id: string; beat?: string; score: number; angle?: string; whyNow?: string; floridaHook?: string; sensitivity?: string }[]>;
  slot?: string;
}

const get = async (store: any, key: string) => (await store.getWithMetadata(key, { type: "json", consistency: "strong" })) ?? null;

export async function runIngest(d: IngestDeps) {
  const now = (d.now ?? (() => new Date()))();
  const slot = d.slot ?? now.toISOString().slice(0, 15) + (now.getUTCMinutes() < 30 ? "0" : "3"); // YYYY-MM-DDTHH:M -> 30-min slot
  // 1. backoff gate (doc 02 §3 rule 3)
  const bo = (await get(d.store, "runs/gdelt-backoff"))?.data;
  if (bo?.until && Date.parse(bo.until) > now.getTime()) return { status: "skipped", reason: "backing off", until: bo.until, delayed: true, banner: FEED_DELAYED };
  // 2. run lock (retries and duplicates do the work once)
  if (!(await claimRun(d.store, `ingest-${slot}`))) return { status: "skipped", reason: "already ran" };

  // 3. scan: 2 group ArtLists + 1 national + 2 rotating TimelineVol = 5 requests
  const groupQueries = buildGroupQueries(d.beats).slice(0, 2);
  const natDomains = [...(d.outlets.priority ?? []), ...(d.outlets.national ?? [])].filter((x: string, i: number, a: string[]) => a.indexOf(x) === i);
  const rot = Math.floor(now.getTime() / (30 * 60_000));
  const g = groupQueries[rot % Math.max(groupQueries.length, 1)];
  const groupBeats = d.beats.filter((b) => b.group === g?.group);
  const nationalQuery = g && natDomains.length ? `${buildQuery(groupBeats.flatMap((b) => b.terms))} ${domainFilter(natDomains)}` : undefined;
  const tl = [0, 1].map((k) => d.beats[(rot * 2 + k) % d.beats.length]).filter(Boolean).map((b) => ({ id: b.id, query: buildQuery(b.terms) }));
  const sc = await scan({ origin: d.gdeltOrigin, groupQueries, nationalQuery, timelineBeats: tl, fetchImpl: d.fetchImpl, sleep: d.sleep, gapMs: d.gapMs });

  if (!sc.ok) {
    const failures = (bo?.failures ?? 0) + 1;
    const until = new Date(now.getTime() + nextBackoffMinutes(failures) * 60_000).toISOString();
    await d.store.setJSON("runs/gdelt-backoff", { failures, until, reason: sc.reason }, {});
    await d.store.setJSON(`runs/ingest-${slot}`, { status: "delayed", reason: sc.reason, requests: sc.requests, at: now.toISOString() }, {});
    return { status: "delayed", delayed: true, banner: FEED_DELAYED, reason: sc.reason, until };
  }
  if (bo) await d.store.setJSON("runs/gdelt-backoff", { failures: 0, until: null }, {}); // reset on success

  // 4. dedupe: within the scan, then against Blobs (never re-score a known story)
  const spiking = new Set(sc.timelines.filter((t) => t.spiking).map((t) => t.beat));
  const uniq = new Map<string, (typeof sc.articles)[number]>();
  for (const a of sc.articles) { const id = storyId(a.url); if (!uniq.has(id)) uniq.set(id, a); }
  const fresh: { id: string; a: (typeof sc.articles)[number] }[] = [];
  for (const [id, a] of uniq) {
    const { modified } = await d.store.setJSON(`articles/${id}`, { url: a.url, title: a.title, domain: a.domain, seenAt: a.seenAt, firstSeen: now.toISOString() }, { onlyIfNew: true });
    if (modified) fresh.push({ id, a });
  }

  // 5. sensitivity BEFORE scoring: flagged stories are stored as flagged, never scored, never alerted, never drafted
  const stories: any[] = []; const toScore: { id: string; title: string; outlet: string }[] = [];
  const meta = new Map<string, { a: any; tier: string }>();
  for (const { id, a } of fresh) {
    const o = outletOf(a.domain, d.outlets); meta.set(id, { a, tier: o.tier });
    const s = await d.isSensitive({ title: a.title, url: a.url });
    if (s.sensitive) stories.push({ id, title: a.title, url: a.url, outlet: o.name, beat: assignBeat(a.title, d.beats), score: 0, sensitive: true, sensitiveReason: s.reason ?? "Flagged", firstSeen: now.toISOString(), spiking: false, tier: o.tier });
    else toScore.push({ id, title: a.title, outlet: o.name });
  }

  // 6. Haiku score, <= MAX_SCORE_CALLS calls of SCORE_BATCH. A story whose call failed is stored with scored:false and score 0 (never re-scored: its article blob exists).
  let calls = 0; const scored = new Map<string, any>(); let aiPaused = false;
  for (let i = 0; i < toScore.length && calls < MAX_SCORE_CALLS; i += SCORE_BATCH) {
    calls++;
    try { for (const r of await d.score(toScore.slice(i, i + SCORE_BATCH))) if (r && typeof r.id === "string" && Number.isFinite(r.score) && r.score >= 0 && r.score <= 100) scored.set(r.id, r); }
    catch (e: any) { if (e?.name === "AiPausedError") { aiPaused = true; break; } /* other errors: carry on unscored */ }
  }
  const beatIds = new Set(d.beats.map((b) => b.id));
  for (const t of toScore) {
    const m = meta.get(t.id)!; const r = scored.get(t.id);
    const avoid = r?.sensitivity === "avoid"; // model flag also fails safe
    const beat = r?.beat && beatIds.has(r.beat) ? r.beat : assignBeat(t.title, d.beats);
    if (!r && !beat) continue; // unscored and off-beat: drop (not stored as a story)
    stories.push({
      id: t.id, title: t.title, url: m.a.url, outlet: t.outlet, beat, score: r ? Math.round(r.score) : 0, scored: !!r,
      sensitive: avoid, sensitiveReason: avoid ? "Flagged by the scoring step" : r?.sensitivity === "caution" ? "Caution: check tone" : "",
      angle: r?.angle ?? "", whyNow: r?.whyNow ?? "", floridaHook: r?.floridaHook ?? "",
      firstSeen: now.toISOString(), spiking: !!beat && spiking.has(beat), tier: m.tier,
    });
  }

  // 7. rank and store
  const bonus = (s: any) => (s.sensitive ? -1000 : s.score + (TIER_BONUS[s.tier] ?? 0) + (s.spiking ? 5 : 0));
  stories.sort((x, y) => bonus(y) - bonus(x));
  stories.forEach((s, i) => { s.rank = i + 1; });
  for (const s of stories) await d.store.setJSON(`stories/${s.id}`, s, {});
  await updateIndex(d.store, stories.map((s) => s.id));
  const result = { status: "done", requests: sc.requests, newArticles: fresh.length, stored: stories.length, scoreCalls: calls, aiPaused, spikingBeats: [...spiking] };
  await d.store.setJSON(`runs/ingest-${slot}`, { ...result, at: now.toISOString() }, {});
  return result;
}

async function updateIndex(store: any, newIds: string[]) {
  if (!newIds.length) return;
  for (let i = 0; i < 8; i++) {
    const cur = await store.getWithMetadata("stories/_index", { type: "json", consistency: "strong" });
    const ids = [...newIds, ...(cur?.data?.ids ?? []).filter((x: string) => !newIds.includes(x))].slice(0, MAX_STORIES_INDEX);
    const w = await store.setJSON("stories/_index", { ids }, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (w.modified) return;
  }
  throw new Error("index contention");
}
