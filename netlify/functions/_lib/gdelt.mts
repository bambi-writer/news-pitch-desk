// GDELT DOC 2.0 client (doc 02). No key. Pure parsing + paced, injectable fetch.
// Rules: <= 3 requests per scan, >= 6 s apart, content-type checked (errors can be HTTP 200 HTML),
// stop the scan on 429 / non-JSON and report "News feed delayed". Credit: GDELT Project, https://www.gdeltproject.org/
export const GDELT_ORIGIN = "https://api.gdeltproject.org";
export const DOC_PATH = "/api/v2/doc/doc";
export const MAX_REQUESTS_PER_SCAN = 3; // Onyx A1: 2 ArtList groups + 1 rotating (national ArtList or one TimelineVol); 3 x 6 s gaps keeps a scan near 20 s
export const MIN_GAP_MS = 6000;
export const BACKOFF_MINUTES = [30, 60, 120];
export const ATTRIBUTION = { text: "News signals: GDELT Project", url: "https://www.gdeltproject.org/" };
export const FEED_DELAYED = "News feed delayed";

const q = (p: string) => (/\s/.test(p) && !/^".*"$/.test(p) ? `"${p}"` : p);

export function buildQuery(phrases: string[], { exclude = [], extra = [] }: { exclude?: string[]; extra?: string[] } = {}): string {
  if (!phrases.length) throw new RangeError("no phrases");
  const any = phrases.length > 1 ? `(${phrases.map(q).join(" OR ")})` : q(phrases[0]);
  return [any, "sourcelang:english", "sourcecountry:US", ...extra, ...exclude.map((e) => (e.startsWith("-") ? e : `-${q(e)}`))].join(" ");
}

export function domainFilter(domains: string[]): string {
  return `(${domains.map((d) => `domainis:${d}`).join(" OR ")})`;
}

// Group A/B queries: only the excludes every beat in the group shares can be sent (excludes apply to the whole query).
export function buildGroupQueries(beats: { id: string; group: string; terms: string[]; exclude?: string[] }[]) {
  const groups = new Map<string, typeof beats>();
  for (const b of beats) groups.set(b.group, [...(groups.get(b.group) ?? []), b]);
  return [...groups.entries()].map(([group, list]) => {
    const shared = (list[0].exclude ?? []).filter((e) => list.every((b) => (b.exclude ?? []).includes(e)));
    return { group, query: buildQuery(list.flatMap((b) => b.terms), { exclude: shared }) };
  });
}

export type Mode = "artlist" | "timelinevol";
export function buildUrl(origin: string, query: string, { mode = "artlist", timespan = "45min", maxrecords = 250 }: { mode?: Mode; timespan?: string; maxrecords?: number } = {}) {
  if (maxrecords > 250) throw new RangeError("GDELT maxrecords max is 250");
  const u = new URL(DOC_PATH, origin);
  const p: Record<string, string> = { query, mode, format: "json", timespan };
  if (mode === "artlist") { p.maxrecords = String(maxrecords); p.sort = "datedesc"; }
  u.search = new URLSearchParams(p).toString();
  return u.toString();
}

export function parseSeenDate(s: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s ?? "");
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null;
}
function canonical(url: string) { const u = new URL(url); u.search = ""; u.hash = ""; return u.toString(); }

export type Parsed<T> = { ok: true } & T | { ok: false; error: string; rateLimited?: boolean };

// Treat the text as untrusted: only http(s) URLs and plain strings survive; titles are length-capped.
export function parseArtlist(bodyText: string, contentType = "application/json"): Parsed<{ articles: { url: string; title: string; domain: string; seenAt: string | null }[] }> {
  if (!/json/i.test(contentType)) return { ok: false, error: bodyText.trim().slice(0, 200) || "not JSON" };
  let data: any;
  try { data = JSON.parse(bodyText); } catch { return { ok: false, error: bodyText.trim().slice(0, 200) || "not JSON" }; }
  if (data === null || typeof data !== "object") return { ok: false, error: "unexpected shape" };
  const list = data.articles ?? [];
  if (!Array.isArray(list)) return { ok: false, error: "unexpected shape" };
  const seen = new Set<string>(); const articles = [];
  for (const a of list) {
    if (!a || typeof a.url !== "string" || typeof a.title !== "string") continue;
    let key: string;
    try { const u = new URL(a.url); if (!/^https?:$/.test(u.protocol)) continue; key = canonical(a.url); } catch { continue; }
    if (seen.has(key)) continue; seen.add(key);
    articles.push({ url: a.url, title: a.title.replace(/\s+/g, " ").trim().slice(0, 300), domain: String(a.domain ?? new URL(a.url).hostname).toLowerCase(), seenAt: parseSeenDate(a.seendate) });
  }
  return { ok: true, articles };
}

// timelinevol JSON shape: {"timeline":[{"series":"...","data":[{"date":"20261210T130000Z","value":0.01}]}]} [U: confirm live]
export function parseTimelineVol(bodyText: string, contentType = "application/json"): Parsed<{ points: { at: string | null; value: number }[] }> {
  if (!/json/i.test(contentType)) return { ok: false, error: bodyText.trim().slice(0, 200) || "not JSON" };
  let data: any;
  try { data = JSON.parse(bodyText); } catch { return { ok: false, error: "not JSON" }; }
  const raw = data?.timeline?.[0]?.data;
  if (!Array.isArray(raw)) return { ok: false, error: "unexpected shape" };
  return { ok: true, points: raw.filter((p: any) => typeof p?.value === "number").map((p: any) => ({ at: parseSeenDate(p.date), value: p.value })) };
}

// doc 02 §5: latest value > mean + 2.5 sd of the trailing window AND >= 1.5x the window median.
export function detectSpike(values: number[], { sd = 2.5, medianMult = 1.5, minPoints = 12 } = {}): boolean {
  if (values.length < minPoints) return false;
  const latest = values[values.length - 1]; const rest = values.slice(0, -1);
  const mean = rest.reduce((a, b) => a + b, 0) / rest.length;
  const std = Math.sqrt(rest.reduce((a, b) => a + (b - mean) ** 2, 0) / rest.length);
  const sorted = [...rest].sort((a, b) => a - b); const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return latest > mean + sd * std && latest >= medianMult * median && latest > 0;
}

export const nextBackoffMinutes = (failures: number) => BACKOFF_MINUTES[Math.min(Math.max(failures, 1), BACKOFF_MINUTES.length) - 1];

// One paced request. Never retries (a retry would break the 5-per-scan budget); the scan stops instead.
async function request(url: string, fetchImpl: typeof fetch): Promise<{ status: number; type: string; text: string }> {
  const res = await fetchImpl(url, { headers: { "User-Agent": "news-pitch-desk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  return { status: res.status, type: res.headers.get("content-type") ?? "", text: (await res.text()).slice(0, 2_000_000) };
}

export interface ScanPlan {
  origin?: string;                       // upstreamBase("gdelt") from site.mts; mock in local dev
  groupQueries: { group: string; query: string }[];   // two ArtList queries
  nationalQuery?: string;                // one national-outlets ArtList query
  timelineBeats?: { id: string; query: string }[];    // 2 rotating TimelineVol
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  gapMs?: number;
}
export interface ScanResult {
  ok: boolean; delayed: boolean; reason?: string; requests: number;
  articles: { url: string; title: string; domain: string; seenAt: string | null; query: string }[];
  timelines: { beat: string; spiking: boolean }[];
}

export async function scan(plan: ScanPlan): Promise<ScanResult> {
  const { origin = GDELT_ORIGIN, fetchImpl = fetch, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), gapMs = MIN_GAP_MS } = plan;
  const steps: { kind: "art" | "tl"; label: string; url: string }[] = [
    ...plan.groupQueries.map((g) => ({ kind: "art" as const, label: g.group, url: buildUrl(origin, g.query) })),
    ...(plan.nationalQuery ? [{ kind: "art" as const, label: "national", url: buildUrl(origin, plan.nationalQuery) }] : []),
    ...(plan.timelineBeats ?? []).map((t) => ({ kind: "tl" as const, label: t.id, url: buildUrl(origin, t.query, { mode: "timelinevol", timespan: "7d" }) })),
  ].slice(0, MAX_REQUESTS_PER_SCAN);
  const out: ScanResult = { ok: true, delayed: false, requests: 0, articles: [], timelines: [] };
  for (const [i, s] of steps.entries()) {
    if (i > 0) await sleep(gapMs);
    out.requests++;
    let r;
    try { r = await request(s.url, fetchImpl); } catch { return { ...out, ok: false, delayed: true, reason: "network error" }; }
    if (r.status === 429) return { ...out, ok: false, delayed: true, reason: "rate limited (429)" };
    if (r.status >= 500 || r.status >= 400) return { ...out, ok: false, delayed: true, reason: `HTTP ${r.status}` };
    if (s.kind === "art") {
      const p = parseArtlist(r.text, r.type);
      if (!p.ok) return { ...out, ok: false, delayed: true, reason: /5 seconds/i.test(p.error) ? "rate limited (text)" : "non-JSON response" };
      out.articles.push(...p.articles.map((a) => ({ ...a, query: s.label })));
    } else {
      const p = parseTimelineVol(r.text, r.type);
      if (!p.ok) return { ...out, ok: false, delayed: true, reason: "non-JSON response" };
      out.timelines.push({ beat: s.label, spiking: detectSpike(p.points.map((x) => x.value)) });
    }
  }
  return out;
}
