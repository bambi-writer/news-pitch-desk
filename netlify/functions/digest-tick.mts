// Scheduled every 30 min (UTC cron, <= 30 s). Reads the ET wall clock, so it is DST-safe, and starts at most one digest per slot.
// Slots (owner defaults): 07:30 ET daily; 14:30 ET Mon-Sat; Sunday 17:00 ET is the Wrap-up and REPLACES the Sunday afternoon digest.
// Lock: runs `digest/<ET date>-am|pm|sun` (onlyIfNew) plus the queued job record `digest-<ET date>-<code>` (M1).
import { liveStores, triggerBackground } from "./_lib/news-runtime.mts";
import { claimRun, createJob, failJob } from "./_lib/jobs.mts";
import { etDate } from "./_lib/ingest.mts";

export const config = { schedule: "*/30 * * * *" };
export const SLOT_CODE: Record<string, string> = { morning: "am", afternoon: "pm", "sunday-wrapup": "sun" };

export function etParts(date: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, weekday: "short", hour: "2-digit", minute: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { weekday: p.weekday, hour: Number(p.hour) % 24, minute: Number(p.minute) };
}
export function digestSlot(date: Date): "morning" | "afternoon" | "sunday-wrapup" | null {
  const { weekday, hour, minute } = etParts(date);
  const m = minute < 30 ? 0 : 30; // tolerate a late tick within the half hour
  if (hour === 7 && m === 30) return "morning";
  if (weekday === "Sun" && hour === 17 && m === 0) return "sunday-wrapup";
  if (weekday !== "Sun" && hour === 14 && m === 30) return "afternoon";
  return null;
}

export interface DigestTickDeps { stores: any; now?: () => Date; trigger?: (fn: string, id: string) => Promise<boolean> }
export function makeDigestTick(deps: DigestTickDeps) {
  return async () => {
    const now = (deps.now ?? (() => new Date()))();
    const slot = digestSlot(now);
    if (!slot) return { started: false, reason: "no slot" };
    const date = etDate(now); const code = SLOT_CODE[slot];
    if (!(await claimRun(deps.stores.runs, `digest/${date}-${code}`, { slot }))) return { started: false, reason: "already claimed" };
    const id = `digest-${date}-${code}`;
    await createJob(deps.stores.jobs, { id, type: "digest", input: { slot, date } });
    const ok = await (deps.trigger ?? ((fn, jid) => triggerBackground(fn, jid)))("digest-background", id);
    if (!ok) { await failJob(deps.stores.jobs, id, "could not start", "failed", { onlyIfQueued: true }); return { started: false, reason: "trigger failed", id }; }
    return { started: true, id, slot };
  };
}
export default async () => { await makeDigestTick({ stores: liveStores() })(); };
