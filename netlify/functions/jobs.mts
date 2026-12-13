// GET /api/jobs/:id   (super_admin, aal2). The UI polls this for pitch drafts (doc 08 §3). Strong read; owner-only.
import { guarded, type BaseDeps } from "./_lib/api-common.mts";
import { errorResponse, json, methodNotAllowed } from "./_lib/http.mts";
import { liveStores } from "./_lib/news-runtime.mts";
import { getJob, publicJob } from "./_lib/jobs.mts";

export const config = { path: "/api/jobs/*" };

export function makeJobs(deps: BaseDeps) {
  return guarded("jobs", deps, async (req, _ctx, auth, rid) => {
    if (req.method !== "GET") return methodNotAllowed(["GET"], rid);
    const m = /^\/api\/jobs\/([A-Za-z0-9_-]{1,80})$/.exec(new URL(req.url).pathname.replace(/\/+$/, ""));
    if (!m) return errorResponse(404, "not_found", { requestId: rid });
    const job = await getJob(deps.stores.jobs, m[1]);
    if (!job || (job.owner && job.owner !== auth.userId) || !["pitch", "ingest", "digest"].includes(job.type)) return errorResponse(404, "not_found", { requestId: rid });
    return json(200, publicJob(job));
  });
}

export default (req: Request, context: any) => makeJobs({ stores: liveStores() })(req, context);
