// Background job (file name ends in -background: Netlify answers 202 at once, up to 15 min). Not callable by users:
// it needs X-Job-Auth = HMAC(SESSION_SECRET, "job:"+id) AND a queued job record it wins the claim on (finding M1).
// Writes the draft to Blobs `pitches` as <storyId>/<jobId> and the result to the job record. It never emails anyone.
import { liveStores, envGet, siteConfig } from "./_lib/news-runtime.mts";
import { claimJob, finishJob, failJob, setProgress } from "./_lib/jobs.mts";
import { callClaude, replyText } from "./_lib/claude.mts";
import { reservePitchDraft, releasePitchDraft } from "./_lib/budget.mts";
import { isSensitive } from "./_lib/sensitivity.mts";
import { buildPitchRequest, parsePitchResponse, checkPitch, PitchRefusedError } from "./_lib/prompts/pitch.mts";
import { matchExperts } from "./_lib/matching.mts";
import { roster } from "./_lib/api-common.mts";

export interface PitchBgDeps { stores: any; secret?: string; call?: typeof callClaude; claudeDeps?: Record<string, unknown>; now?: () => Date }

export function makePitchBackground(deps: PitchBgDeps) {
  return async (req: Request): Promise<Response> => {
    const accepted = new Response(null, { status: 202 }); // always 202: a refusal reveals nothing to a prober
    let jobId = "";
    try { jobId = String((await req.json())?.jobId ?? ""); } catch { return accepted; }
    const secret = deps.secret ?? envGet("SESSION_SECRET") ?? "";
    const jobs = deps.stores.jobs;
    if (!/^pitch-[A-Za-z0-9:_-]{1,70}$/.test(jobId)) { console.warn(JSON.stringify({ at: "pitch-bg", outcome: "wrong job type" })); return accepted; } // type prefix BEFORE the claim: a validly signed job of another type is never claimed
    const claim = await claimJob(jobs, jobId, { secret, header: req.headers.get("x-job-auth") });
    if (!claim.ok) { console.warn(JSON.stringify({ at: "pitch-bg", outcome: claim.reason })); return accepted; }
    const job = claim.job; const input = job.input ?? {};
    const activeKey = `active-pitch/${job.owner}`;
    const release = () => jobs.setJSON(activeKey, { jobId: null }, {}).catch(() => {});
    let slot: { key: string } | null = null;
    try {
      const story = (await deps.stores.stories.getWithMetadata(String(input.storyId), { type: "json" }))?.data;
      if (!story) { await failJob(jobs, jobId, "Story not found.", "not_found"); return accepted; }
      if (story.sensitive || isSensitive({ title: story.title }).sensitive) { await failJob(jobs, jobId, "Flagged: not for pitching.", "not_for_pitching"); return accepted; }
      const experts = await roster(deps.stores.experts);
      const pick = experts.find((e: any) => e.id === input.expertId) ?? (() => { const m = matchExperts({ title: story.title, beat: story.beat, angle: story.angle }, experts, 1)[0]; return m ? experts.find((e: any) => e.id === m.id) : null; })();
      if (!pick) { await failJob(jobs, jobId, "Upload your faculty list first, or no expert matches this story.", "no_expert"); return accepted; }
      // Only name, title, rank, department, expertise, media bio and training go to the model. Never email, phone or notes.
      const expert = { id: pick.id, name: pick.name, title: pick.title, rank: pick.rank, department: pick.department, expertise: pick.expertise, mediaBio: pick.mediaBio, mediaTrained: pick.mediaTrained };
      let reqBody;
      try {
        reqBody = buildPitchRequest({
          story: { title: story.title, outlet: story.outlet, url: story.url, sensitive: story.sensitive },
          angle: story.angle || "[confirm angle]", expert, variant: input.variant ?? "full", floridaHook: story.floridaHook || undefined,
          reporter: input.reporter ? { name: String(input.reporter) } : undefined, allowFlagged: input.allowFlagged === true,
        });
      } catch (e: any) {
        if (e instanceof PitchRefusedError) { await failJob(jobs, jobId, e.code === "sensitive_story" ? "Flagged: not for pitching." : e.message, e.code === "sensitive_story" ? "not_for_pitching" : "expert_not_ready"); return accepted; }
        throw e;
      }
      const runs = deps.stores.runs;
      const now = (deps.now ?? (() => new Date()))().getTime();
      const r = await reservePitchDraft(runs, jobId, { now });
      if (!r.ok) { await failJob(jobs, jobId, r.reason === "pitch-cap" ? "Daily limit reached (10 pitch drafts). It resets at midnight Eastern time." : "Busy. Try again in a moment.", r.reason === "pitch-cap" ? "draft_cap" : "busy"); return accepted; }
      slot = r;
      await setProgress(jobs, jobId, { step: 1, of: 2, text: "Drafting" });
      let res;
      try { res = await (deps.call ?? callClaude)({ model: "sonnet", system: reqBody.system, messages: reqBody.messages, maxTokens: reqBody.maxTokens, purpose: "pitch", store: runs }, (deps.claudeDeps ?? {}) as any); }
      catch (e: any) {
        if (slot) await releasePitchDraft(runs, slot.key, jobId); // nothing was spent: give the slot back
        await failJob(jobs, jobId, typeof e?.ownerMessage === "string" ? e.ownerMessage : "The draft could not be written. Try again.", e?.name === "AiPausedError" ? "ai_paused" : "failed");
        return accepted;
      }
      const draft = parsePitchResponse(replyText(res.content));
      if (!draft) { await failJob(jobs, jobId, "The draft came back in the wrong shape. Try again.", "bad_shape"); return accepted; }
      const check = checkPitch(draft, input.variant ?? "full");
      const record = { ...draft, storyId: story.id, jobId, variant: input.variant ?? "full", expertId: pick.id, warnings: [...reqBody.warnings, ...check.warnings], problems: check.problems, createdAt: new Date().toISOString() };
      await deps.stores.pitches.setJSON(`${story.id}/${jobId}`, record, { onlyIfNew: true });
      await deps.stores.pitches.setJSON(`story/${story.id}`, { lastJobId: jobId, lastAt: record.createdAt }, {}); // lets the Sunday Wrap-up tell Pitched from Missed
      const needsEdit = check.problems.length > 0; // CR-3: the UI holds back "Open in my email" until the owner has seen the problems
      await finishJob(jobs, jobId, { ok: !needsEdit, needsEdit, subject: draft.subject, body: draft.body, followUp: draft.followUp, warnings: record.warnings, problems: check.problems, pitchKey: `${story.id}/${jobId}` });
    } catch (e: any) {
      console.warn(JSON.stringify({ at: "pitch-bg", error: String(e?.name ?? "Error").slice(0, 40) }));
      await failJob(jobs, jobId, "The draft could not be written. Try again.");
    } finally { await release(); }
    return accepted;
  };
}

export default (req: Request) => makePitchBackground({ stores: liveStores() })(req);
