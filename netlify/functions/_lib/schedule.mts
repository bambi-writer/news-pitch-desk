// Ingest cadence (Onyx A2, owner defaults). One constant, shared by the scheduled tick and its tests.
// The */30 tick in ingest-schedule.mts stays at every 30 minutes; it asks ingestDue() and returns at once when not due.
export const INGEST_EVERY_MIN = 30;
/** Overnight (ET) ingest runs hourly instead, to save Free-plan compute. Owner can switch off. */
export const OVERNIGHT_HOURLY = true;
/** ET hours [start, end): 21:00 to 06:00 wraps midnight. */
export const OVERNIGHT_START_HOUR = 21;
export const OVERNIGHT_END_HOUR = 6;
/** Cron for the tick itself: fixed, UTC. The due check below is in ET, so it is DST-safe. */
export const TICK_CRON = "*/30 * * * *";

export function etParts(now: Date): { hour: number; minute: number } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { hour: Number(p.hour), minute: Number(p.minute) };
}

export function isOvernight(hour: number): boolean {
  return hour >= OVERNIGHT_START_HOUR || hour < OVERNIGHT_END_HOUR;
}

/** True when this tick should start an ingest run. */
export function ingestDue(now: Date = new Date(), opts: { everyMin?: number; overnightHourly?: boolean } = {}): boolean {
  const every = opts.everyMin ?? INGEST_EVERY_MIN;
  const overnightHourly = opts.overnightHourly ?? OVERNIGHT_HOURLY;
  const { hour, minute } = etParts(now);
  const step = overnightHourly && isOvernight(hour) ? Math.max(every, 60) : every;
  return minute % step === 0 || (step === 60 && minute < 30 && false);
}
