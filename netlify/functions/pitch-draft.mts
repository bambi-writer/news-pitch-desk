// POST /api/pitch-drafts  ->  202 {jobId}   (super_admin, aal2). Starts ONE draft job; the background function does the work.
// There is no send endpoint anywhere: the app drafts, the owner sends from her own email.
import { randomUUID } from "node:crypto";
import { guarded, STORY_ID, type BaseDeps } from "./_lib/api-common.mts";
import { errorResponse, json, methodNotAllowed, readJsonBody } from "./_lib/http.mts";
import { liveStores, triggerBackground } from "./_lib/news-runtime.mts";
import { createJob, failJob, getJob } from "./_lib/jobs.mts";
import { isSensitive } from "./_lib/sensitivity.mts";
import { PITCH_DRAFT_DAILY_CAP, PITCH_CAP_MESSAGE, pitchKey, aiPausedGate, AI_PAUSED_MESSAGE } from "./_lib/budget.mts";

export const config = { path: "/api/pitch-drafts" };
const ACTIVE_MS = 5 * 60_000;
const VARIANTS = ["full", "quick", "push_ahead"];

export interface PitchStartDeps extends BaseDeps { trigger?: (fn: string, id: string) => Promise<boolean> }

export function makePitchStart(deps: PitchStartDeps) {
  const now = () => (deps.now ?? (() => new Date()))();
  return guarded("pitch-draft", deps, async (req, _ctx, auth, rid) => {
    if (req.method !== "POST") return methodNotAllowed(["POST"], rid);
    const body = await readJsonBody(req, 4096);
    if (!body.ok) return errorResponse(body.status, "bad_body", { requestId: rid });
    const b: any = body.value ?? {};
    const storyId = typeof b.storyId === "string" ? b.storyId : "";
    const expertId = typeof b.expertId === "string" && /^[a-z0-9-]{1,80}$/.test(b.expertId) ? b.expertId : "";
    const variant = VARIANTS.includes(b.variant) ? b.variant : "full";
    if (!STORY_ID.test(storyId)) return errorResponse(400, "bad_story", { requestId: rid });
    const story = (await deps.stores.stories.getWithMetadata(storyId, { type: "json" }))?.data;
    if (!story) return errorResponse(404, "not_found", { requestId: rid });
    // sensitivity is re-checked in code before any draft (stored flag OR the keyword rules)
    if (story.sensitive || isSensitive({ title: story.title }).sensitive) return errorResponse(409, "not_for_pitching", { requestId: rid, message: "Flagged: not for pitching." });

    const runs = deps.stores.runs;
    if (!(await aiPausedGate(runs, now().getTime())).allowed) return errorResponse(503, "ai_paused", { requestId: rid, message: AI_PAUSED_MESSAGE });
    const used = ((await runs.getWithMetadata(pitchKey(now().getTime()), { type: "json", consistency: "strong" }))?.data?.ids ?? []).length;
    if (used >= PITCH_DRAFT_DAILY_CAP) return errorResponse(429, "draft_cap", { requestId: rid, message: PITCH_CAP_MESSAGE, details: { used, limit: PITCH_DRAFT_DAILY_CAP } }); // the background job re-checks atomically

    // one active pitch job per user (doc 08 §6)
    const activeKey = `active-pitch/${auth.userId}`;
    const cur = await deps.stores.jobs.getWithMetadata(activeKey, { type: "json", consistency: "strong" });
    if (cur?.data?.jobId) {
      const j = await getJob(deps.stores.jobs, cur.data.jobId);
      if (j && ["queued", "running"].includes(j.status) && Date.now() - Date.parse(j.updatedAt) < ACTIVE_MS) return errorResponse(409, "draft_running", { requestId: rid, message: "A draft is already running.", details: { jobId: j.id } });
    }
    const jobId = `pitch-${randomUUID()}`;
    const w = cur ? await deps.stores.jobs.setJSON(activeKey, { jobId }, { onlyIfMatch: cur.etag }) : await deps.stores.jobs.setJSON(activeKey, { jobId }, { onlyIfNew: true });
    if (!w?.modified) return errorResponse(409, "draft_running", { requestId: rid, message: "A draft is already running." });
    await createJob(deps.stores.jobs, { id: jobId, type: "pitch", inputRef: storyId, owner: auth.userId, input: { storyId, expertId, variant, reporter: typeof b.reporter === "string" ? b.reporter.slice(0, 80) : "", allowFlagged: b.allowFlagged === true } });
    const ok = await (deps.trigger ?? ((fn, id) => triggerBackground(fn, id)))("pitch-draft-background", jobId);
    if (!ok) { await failJob(deps.stores.jobs, jobId, "could not start", "failed", { onlyIfQueued: true }); await deps.stores.jobs.setJSON(activeKey, { jobId: null }, {}); return errorResponse(502, "start_failed", { requestId: rid }); }
    return json(202, { jobId });
  });
}

export default (req: Request, context: any) => makePitchStart({ stores: liveStores() })(req, context);
