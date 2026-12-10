// GDELT DOC 2.0 client for one beat. Pure functions + an injectable fetch so it runs on fixtures.
const BASE = "https://api.gdeltproject.org/api/v2/doc/doc";

export function buildQuery(phrases, { exclude = [] } = {}) {
  const q = (p) => (/\s/.test(p) ? `"${p}"` : p);
  const any = phrases.length > 1 ? `(${phrases.map(q).join(" OR ")})` : q(phrases[0]);
  return [any, "sourcelang:english", ...exclude.map((e) => `-${q(e)}`)].join(" ");
}

export function buildUrl(query, { timespan = "12h", maxrecords = 75 } = {}) {
  if (maxrecords > 250) throw new RangeError("GDELT maxrecords max is 250");
  const u = new URL(BASE);
  u.search = new URLSearchParams({ query, mode: "artlist", format: "json", sort: "datedesc", timespan, maxrecords: String(maxrecords) }).toString();
  return u.toString();
}

// "20261210T131500Z" -> ISO string
export function parseSeenDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null;
}

function canonical(url) {
  const u = new URL(url); u.search = ""; u.hash = ""; return u.toString();
}

// GDELT reports errors as HTTP 200 with a text/HTML body, so parse defensively.
export function parseArtlist(bodyText) {
  let data;
  try { data = JSON.parse(bodyText); } catch { return { ok: false, error: bodyText.trim().slice(0, 200) }; }
  const seen = new Set(); const articles = [];
  for (const a of data.articles ?? []) {
    const key = canonical(a.url);
    if (seen.has(key)) continue; seen.add(key);
    articles.push({ url: a.url, title: a.title, domain: a.domain, seenAt: parseSeenDate(a.seendate) });
  }
  return { ok: true, articles };
}

export async function fetchBeat(phrases, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const url = buildUrl(buildQuery(phrases));
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetchImpl(url);
    if (res.status === 429 || res.status >= 500) { await sleep(6000); continue; } // one polite retry
    return parseArtlist(await res.text());
  }
  return { ok: false, error: "stale: GDELT unavailable" };
}
