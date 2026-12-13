// Time helpers. The desk works in Eastern time (digests, scans, ET budget day). AP style: "7:31 a.m."
const TZ = "America/New_York";

export function etParts(date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return { year: +o.year, month: +o.month, day: +o.day, hour: +o.hour % 24, minute: +o.minute, weekday: o.weekday, key: `${o.year}-${o.month}-${o.day}` };
}

export function apTime(date) {
  const p = etParts(date);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${String(p.minute).padStart(2, "0")} ${p.hour < 12 ? "a.m." : "p.m."}`;
}

// Next scan: every 30 minutes by day, hourly overnight (21:00-06:00 ET), the owner defaults (docs: Wave 1 handoffs).
export function nextScan(now = new Date()) {
  const p = etParts(now);
  const overnight = (h) => h >= 21 || h < 6;
  let mins = p.hour * 60 + p.minute;
  const step = overnight(p.hour) ? 60 : 30;
  let next = (Math.floor(mins / step) + 1) * step;
  // crossing into the daytime/overnight boundary: re-snap to that boundary's grid
  const nextHour = Math.floor(next / 60) % 24;
  if (!overnight(p.hour) && overnight(nextHour) && next % 60 !== 0) next = Math.ceil(next / 60) * 60;
  return new Date(now.getTime() + (next - mins) * 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
}

export function relativeAge(then, now = Date.now()) {
  const t = typeof then === "number" ? then : Date.parse(then);
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const d = Math.round(hrs / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

export function dateLabel(dateStr, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
  if (!m) return String(dateStr);
  const key = `${m[1]}-${m[2]}-${m[3]}`;
  const today = etParts(now);
  const k = (p) => `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  if (key === k(today)) return "Today";
  if (key === k(etParts(new Date(now.getTime() + 86400000)))) return "Tomorrow";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(d);
}

// "2:30 p.m." already ends with a period: add one only when the time does not.
export const endSentence = (t) => (String(t).endsWith(".") ? String(t) : `${t}.`);
