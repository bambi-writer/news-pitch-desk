// Scheduled tick (every 30 min, UTC cron; <= 30 s). It only decides whether a scan is due and hands off to the background job.
// Cadence lives in _lib/schedule.mts (INGEST_EVERY_MIN, overnight hourly 21:00-06:00 ET). The slot job record is the lock (onlyIfNew) and the M1 queued record.
import { liveStores, triggerBackground } from "./_lib/news-runtime.mts";
import { ingestDue } from "./_lib/schedule.mts";
import { createJob, failJob } from "./_lib/jobs.mts";
import { ingestSlotId } from "./_lib/ingest.mts";

// Netlify reads the cron from a string LITERAL at build time (F1): do not replace with a constant.
export const config = { schedule: "*/30 * * * *" };

export interface TickDeps { stores: any; now?: () => Date; trigger?: (fn: string, id: string) => Promise<boolean> }
export function makeIngestTick(deps: TickDeps) {
  return async () => {
    const now = (deps.now ?? (() => new Date()))();
    if (!ingestDue(now)) return { started: false, reason: "not due" };
    const id = ingestSlotId(now);
    const job = await createJob(deps.stores.jobs, { id, type: "ingest" });
    if (!job) return { started: false, reason: "already queued" };
    const ok = await (deps.trigger ?? ((fn, jid) => triggerBackground(fn, jid)))("ingest-background", id);
    if (!ok) { await failJob(deps.stores.jobs, id, "could not start", "failed", { onlyIfQueued: true }); return { started: false, reason: "trigger failed" }; }
    return { started: true, id };
  };
}
export default async () => { await makeIngestTick({ stores: liveStores() })(); };
