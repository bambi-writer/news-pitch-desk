// FRED release calendar -> upcoming push-ahead hooks for the next N days.
export const WATCHED = { 10: "inflation", 50: "economy", 27: "housing", 53: "economy" }; // [U] confirm IDs

export function releaseDatesUrl(apiKey, start, end) {
  const u = new URL("https://api.stlouisfed.org/fred/releases/dates");
  u.search = new URLSearchParams({
    api_key: apiKey, file_type: "json", realtime_start: start, realtime_end: end,
    include_release_dates_with_no_data: "true", order_by: "release_date", sort_order: "asc", limit: "1000",
  }).toString();
  return u.toString();
}

export function upcomingHooks(json, today, days = 14) {
  const end = new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10);
  return json.release_dates
    .filter((r) => r.release_id in WATCHED && r.date >= today && r.date <= end)
    .map((r) => ({ date: r.date, name: r.release_name, beat: WATCHED[r.release_id] }));
}
