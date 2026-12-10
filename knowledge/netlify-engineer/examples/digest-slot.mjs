// Decide which digest (if any) a half-hourly scheduled run should send, in America/New_York.
// Cron runs in UTC, so we read the ET wall clock instead of hard-coding UTC hours (DST-safe).
// Slots: 07:30 morning daily; 14:30 afternoon Mon–Sat; 17:00 Sunday Wrap-up (replaces Sunday afternoon).
// Schedule: "*/30 * * * *" (48 tiny calls a day; all but 2 return immediately).

export function etParts(date) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hour12: false,
    weekday: "short", hour: "2-digit", minute: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { weekday: p.weekday, hour: Number(p.hour) % 24, minute: Number(p.minute) };
}

export function digestSlot(date) {
  const { weekday, hour, minute } = etParts(date);
  const m = minute < 30 ? 0 : 30; // tolerate a late tick within the half hour
  if (hour === 7 && m === 30) return "morning";
  if (weekday === "Sun" && hour === 17 && m === 0) return "sunday-wrapup";
  if (weekday !== "Sun" && hour === 14 && m === 30) return "afternoon";
  return null;
}

// Shape of the scheduled function that would use it (not executed here):
// export default async (req) => {
//   const { next_run } = await req.json();
//   const slot = digestSlot(new Date());
//   if (!slot) return;                       // 46 of 48 ticks end here in milliseconds
//   await fetch(`${process.env.URL}/.netlify/functions/build-digest`, {  // background fn, 202
//     method: "POST", body: JSON.stringify({ slot, runId: `${slot}:${new Date().toISOString().slice(0,10)}` }) });
// };
// export const config = { schedule: "*/30 * * * *" };
