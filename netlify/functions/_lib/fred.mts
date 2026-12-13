// FRED release dates (doc 02 §5b). One call per week (Sunday job). Key from the caller (env FRED_API_KEY); never logged.
export const FRED_ORIGIN = "https://api.stlouisfed.org";
// release_id -> beat. [U] confirm IDs against /fred/releases before launch.
export const WATCHED: Record<number, string> = { 10: "inflation", 50: "economy", 27: "housing", 53: "economy" };

export function releaseDatesUrl(origin: string, apiKey: string, start: string, end?: string): string {
  if (!/^[a-z0-9]{32}$|^test[-_a-z0-9]*$/i.test(apiKey)) throw new Error("FRED key looks wrong");
  const u = new URL("/fred/releases/dates", origin);
  const p: Record<string, string> = {
    api_key: apiKey, file_type: "json", realtime_start: start, include_release_dates_with_no_data: "true",
    order_by: "release_date", sort_order: "asc", limit: "1000",
  };
  if (end) p.realtime_end = end;
  u.search = new URLSearchParams(p).toString();
  return u.toString();
}

export function upcomingHooks(json: any, today: string, days = 14, watched: Record<number, string> = WATCHED) {
  const end = new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10);
  const list = Array.isArray(json?.release_dates) ? json.release_dates : [];
  return list
    .filter((r: any) => Number(r?.release_id) in watched && typeof r.date === "string" && r.date >= today && r.date <= end)
    .map((r: any) => ({ date: r.date as string, name: String(r.release_name).slice(0, 120), beat: watched[Number(r.release_id)], source: "FRED" as const, releaseId: Number(r.release_id) }));
}

export async function fetchUpcoming({ origin = FRED_ORIGIN, apiKey, today, days = 14, fetchImpl = fetch }: { origin?: string; apiKey: string; today: string; days?: number; fetchImpl?: typeof fetch }) {
  const end = new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10);
  try {
    const res = await fetchImpl(releaseDatesUrl(origin, apiKey, today, end), { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
    if (!res.ok) return { ok: false as const, error: `FRED ${res.status}`, hooks: [] };
    if (!/json/i.test(res.headers.get("content-type") ?? "")) return { ok: false as const, error: "FRED returned non-JSON", hooks: [] };
    return { ok: true as const, hooks: upcomingHooks(await res.json(), today, days) };
  } catch {
    return { ok: false as const, error: "FRED unreachable", hooks: [] }; // never include the URL: it carries the key
  }
}
