// Background ingest (15 min budget). Needs X-Job-Auth + a queued job record `ingest-<slot>` it wins (M1). Result and durationMs go to that record.
import { liveStores, envGet, siteConfig, makeScorer, articlesDevBase } from "./_lib/news-runtime.mts";
import { claimJob, finishJob, failJob } from "./_lib/jobs.mts";
import { runIngest } from "./_lib/ingest.mts";
import { isSensitive } from "./_lib/sensitivity.mts";
import { upstreamBase } from "./_lib/site.mts";

export interface IngestBgDeps { stores: any; secret?: string; ingestDeps?: Record<string, unknown> }

export function makeIngestBackground(deps: IngestBgDeps) {
  return async (req: Request): Promise<Response> => {
    const accepted = new Response(null, { status: 202 });
    let jobId = "";
    try { jobId = String((await req.json())?.jobId ?? ""); } catch { return accepted; }
    const jobs = deps.stores.jobs;
    if (!/^ingest-[A-Za-z0-9:_-]{1,70}$/.test(jobId)) { console.warn(JSON.stringify({ at: "ingest-bg", outcome: "wrong job type" })); return accepted; } // type prefix BEFORE the claim: a validly signed job of another type is never claimed
    const claim = await claimJob(jobs, jobId, { secret: deps.secret ?? envGet("SESSION_SECRET") ?? "", header: req.headers.get("x-job-auth") });
    if (!claim.ok) { console.warn(JSON.stringify({ at: "ingest-bg", outcome: claim.reason })); return accepted; }
    try {
      const r = await runIngest({
        stores: { articles: deps.stores.articles, stories: deps.stores.stories, runs: deps.stores.runs, reporters: deps.stores.reporters },
        beats: siteConfig.beats, outlets: siteConfig.outlets, gdeltOrigin: upstreamBase("gdelt"), devArticlesBase: articlesDevBase(),
        articleFetch: fetch, isSensitive, score: makeScorer(deps.stores.runs), ...(deps.ingestDeps ?? {}),
      } as any);
      console.log(JSON.stringify({ at: "ingest-bg", status: r.status, durationMs: (r as any).durationMs }));
      await finishJob(jobs, jobId, r);
    } catch (e: any) {
      console.warn(JSON.stringify({ at: "ingest-bg", error: String(e?.name ?? "Error").slice(0, 40) }));
      await failJob(jobs, jobId, "ingest failed");
    }
    return accepted;
  };
}
export default (req: Request) => makeIngestBackground({ stores: liveStores() })(req);
