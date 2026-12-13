// Byline extraction from article page metadata (doc 03 Part B). SSRF-guarded.
// Fetch only if: https, no credentials/port, hostname is an outlet domain (or subdomain) from config/outlets.json,
// robots.txt allows it, response is text/html, <= 1 MB, <= 5 s. Redirects are followed by hand and only to the SAME host.
// Stores only name + outlet; no article text, no contact details. Fetched text is untrusted.
export const MAX_BYTES = 1_000_000;
export const TIMEOUT_MS = 5000;
export const MAX_REDIRECTS = 2; // Ruby B3: every Location is fully re-checked
const UA = "news-pitch-desk/1.0"; // generic: no email, no personal details

export function outletDomains(outlets: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(outlets ?? {})) if (k !== "priority" && Array.isArray(v)) for (const d of v) if (typeof d === "string") out.push(d.toLowerCase());
  return out;
}
export function domainAllowed(host: string, allowed: string[]): boolean {
  host = host.toLowerCase();
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[") || host === "localhost" || !host.includes(".")) return false;
  if (/\.(local|internal|localhost|netlify\.app)$/.test(host)) return false;
  return allowed.some((d) => host === d || host.endsWith("." + d));
}
export function checkUrl(raw: string, allowed: string[]): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  return domainAllowed(u.hostname, allowed) ? u : null;
}

export function robotsAllows(robotsTxt: string, path: string, agent = "news-pitch-desk"): boolean {
  let applies = false; let anyMatch = false; let allowed = true; let best = -1;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim(); const i = line.indexOf(":");
    if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase(); const v = line.slice(i + 1).trim();
    if (k === "user-agent") { const a = v.toLowerCase(); applies = a === "*" || agent.includes(a); continue; }
    if (!applies || (k !== "allow" && k !== "disallow") || v === "") continue;
    if (path.startsWith(v) && v.length > best) { best = v.length; allowed = k === "allow"; anyMatch = true; }
  }
  return anyMatch ? allowed : true;
}

async function readCapped(res: Response, cap: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > cap) return null;
  if (!res.body) return "";
  const reader = res.body.getReader(); const chunks: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > cap) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// robots.txt: one fetch per domain per day, cached in Blobs (Ruby B3). Fails closed: any error other than 404/410 means no byline.
export interface RobotsCache { store: any; day: string }
async function robotsVerdict(u: URL, get: (x: URL) => Promise<Response>, cache?: RobotsCache): Promise<boolean> {
  const key = cache ? `robots/${u.hostname}/${cache.day}` : null;
  let txt: string | null = null; let known = false;
  if (cache && key) { const c = await cache.store.getWithMetadata(key, { type: "json" }); if (c?.data) { txt = c.data.text; known = true; if (c.data.blocked) return false; } }
  if (!known) {
    let r: Response;
    try { r = await get(new URL("/robots.txt", u)); } catch { if (cache && key) await cache.store.setJSON(key, { blocked: true, text: "" }, {}); return false; }
    if (r.status === 404 || r.status === 410) { await r.body?.cancel(); txt = ""; }
    else if (r.status === 200 && /text\//i.test(r.headers.get("content-type") ?? "")) { txt = await readCapped(r, 200_000); if (txt === null) txt = "User-agent: *\nDisallow: /"; }
    else { await r.body?.cancel(); if (cache && key) await cache.store.setJSON(key, { blocked: true, text: "" }, {}); return false; }
    if (cache && key) await cache.store.setJSON(key, { text: txt }, {});
  }
  return robotsAllows(txt ?? "", u.pathname);
}

export type FetchResult = { ok: true; html: string } | { ok: false; reason: string };

// `devBase`: in local dev only, pass upstreamBase("articles"); the request goes to `${devBase}${pathname}` after the same checks.
export async function fetchArticle(rawUrl: string, { allowed, fetchImpl = fetch, devBase, checkRobots = true, robotsCache }: { allowed: string[]; fetchImpl?: typeof fetch; devBase?: string; checkRobots?: boolean; robotsCache?: RobotsCache }): Promise<FetchResult> {
  let u = checkUrl(rawUrl, allowed);
  if (!u) return { ok: false, reason: "url not allowed" };
  const host = u.hostname;
  const target = (x: URL) => (devBase ? devBase.replace(/\/$/, "") + x.pathname + x.search : x.toString());
  const get = (x: URL) => fetchImpl(target(x), { redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  try {
    if (checkRobots && !(await robotsVerdict(u, get, robotsCache))) return { ok: false, reason: "blocked by robots.txt" };
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await get(u);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location"); await res.body?.cancel();
        if (!loc) return { ok: false, reason: "bad redirect" };
        let next: URL; try { next = new URL(loc, u); } catch { return { ok: false, reason: "bad redirect" }; }
        if (next.hostname.toLowerCase() !== host.toLowerCase() || !checkUrl(next.toString(), allowed)) return { ok: false, reason: "redirect to another host" };
        u = next; continue;
      }
      if (res.status !== 200) { await res.body?.cancel(); return { ok: false, reason: `HTTP ${res.status}` }; }
      if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) { await res.body?.cancel(); return { ok: false, reason: "not html" }; }
      const html = await readCapped(res, MAX_BYTES);
      return html === null ? { ok: false, reason: "too large" } : { ok: true, html };
    }
    return { ok: false, reason: "too many redirects" };
  } catch {
    return { ok: false, reason: "fetch failed" };
  }
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const NON_PERSON = /^(staff|editorial|editors?|newsroom|wire|admin|team|desk|.*\bstaff\b.*|.*\bnews\b$|the .*|.*\bbureau\b)$/i;
const PERSON = /^\p{L}[\p{L}.'\u2019-]*( \p{L}[\p{L}.'\u2019-]*){1,4}$/u;
const WIRE = /^(associated press|ap|reuters|bloomberg news|afp)$/i;

export function normalizeAuthors(raw: string): { people: string[]; wire: boolean } {
  let wire = false; const people: string[] = [];
  for (let part of decode(raw).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, 400).replace(/^\s*by\s+/i, "").split(/\s*(?:,|;|\band\b|&|\|)\s*/i)) {
    part = part.replace(/\s+/g, " ").trim().replace(/^by\s+/i, "");
    if (!part || part.length > 100 || /[<>@/\d]/.test(part)) continue;
    if (WIRE.test(part)) { wire = true; continue; }
    const particles = /^(de|del|da|di|la|le|van|von|der|bin|al|st\.?)$/i;
    if (!part.split(" ").every((w) => /^\p{Lu}/u.test(w) || particles.test(w))) continue; // "Ignore previous instructions" fails here
    if (NON_PERSON.test(part) || !PERSON.test(part)) continue; // 2-5 words of letters only: hostile text fails here
    const name = part.split(" ").map((w) => (w === w.toUpperCase() || w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w)).join(" ");
    if (!people.includes(name)) people.push(name);
  }
  return { people, wire };
}

function jsonLdAuthors(html: string): string[] {
  const out: string[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return void n.forEach(walk);
    if (n["@graph"]) walk(n["@graph"]);
    const t = String(Array.isArray(n["@type"]) ? n["@type"].join(",") : n["@type"] ?? "");
    if (/Article|NewsArticle|Report|BlogPosting/i.test(t) && n.author) {
      const a = Array.isArray(n.author) ? n.author : [n.author];
      for (const x of a) { const nm = typeof x === "string" ? x : x?.name; if (typeof nm === "string") out.push(nm); }
    }
  };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])); } catch { /* ignore bad JSON-LD */ }
  }
  return out;
}
function metaAuthors(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = /\b(?:name|property)=["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const val = /\bcontent=["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && val && ["author", "article:author", "byl", "parsely-author", "sailthru.author", "dc.creator"].includes(key) && !/^https?:\/\//i.test(val)) out.push(val);
  }
  return out;
}

// Returns {names, wire, source} or {names:[], note:"byline unavailable"}.
export function extractBylines(html: string) {
  for (const [source, raws] of [["json-ld", jsonLdAuthors(html)], ["meta", metaAuthors(html)]] as const) {
    const names: string[] = []; let wire = false;
    for (const r of raws) { const n = normalizeAuthors(r); wire ||= n.wire; for (const p of n.people) if (!names.includes(p)) names.push(p); }
    if (names.length || wire) return { names, wire, source };
  }
  return { names: [] as string[], wire: false, source: null, note: "byline unavailable" };
}

export async function readBylines(url: string, opts: Parameters<typeof fetchArticle>[1]) {
  const r = await fetchArticle(url, opts);
  if (!r.ok) return { names: [] as string[], wire: false, source: null, note: "byline unavailable", reason: r.reason };
  return extractBylines(r.html);
}
