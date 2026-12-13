// Background digest builder + sender. Needs X-Job-Auth and the queued job record (M1). Sends ONLY to ALERT_EMAIL_TO (finding L4).
// Content: headlines, outlet, angle, why now, expert NAME, reporter NAMES, in-app link. No faculty contacts, no reporter notes.
// AI is used only by the Sunday Wrap-up (one Sonnet call); morning and afternoon digests are built from stored fields.
import { liveStores, envGet, siteConfig, triggerBackground } from "./_lib/news-runtime.mts";
import { claimJob, finishJob, failJob, requeueJob } from "./_lib/jobs.mts";
import { renderDigest, sendDigest, subjectFor, EmailConfigError } from "./_lib/email.mts";
import { allowedOrigin, upstreamBase } from "./_lib/site.mts";
import { matchExperts } from "./_lib/matching.mts";
import { isSensitive } from "./_lib/sensitivity.mts";
import { planWrapup, buildWrapupRequest, parseWrapupResponse, NOT_FOR_PITCHING_HEADING, NOT_FOR_PITCHING_INTRO, NOT_FOR_PITCHING_REASON } from "./_lib/prompts/wrapup.mts";
import { rankStory, outletOf, CAUTION_TEXT } from "./_lib/ingest.mts";
import { callClaude, replyText } from "./_lib/claude.mts";
import { writeAudit } from "./_lib/audit.mts";
import { roster } from "./_lib/api-common.mts";
import { SLOT_CODE } from "./digest-tick.mts";

export interface DigestBgDeps { stores: any; env?: Record<string, string | undefined>; secret?: string; fetchImpl?: typeof fetch; resendOrigin?: string; call?: typeof callClaude; claudeDeps?: Record<string, unknown>; now?: () => Date; sleep?: (ms: number) => Promise<void>; beats?: any[]; calendar?: any[] }

const MAX_ITEMS = 10;
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export function makeDigestBackground(deps: DigestBgDeps) {
  const env = deps.env ?? { ALERT_EMAIL_TO: envGet("ALERT_EMAIL_TO"), ALERT_EMAIL_FROM: envGet("ALERT_EMAIL_FROM"), RESEND_API_KEY: envGet("RESEND_API_KEY") };
  const beats = deps.beats ?? siteConfig.beats; const calendar = deps.calendar ?? siteConfig.calendar;
  const S = deps.stores;
  const appUrl = () => allowedOrigin();

  async function loadDay(day: string, limit: number) {
    const idx = (await S.stories.getWithMetadata(`index/${day}`, { type: "json" }))?.data;
    const out: any[] = [];
    for (const e of (idx?.entries ?? []).slice(0, limit)) { const s = (await S.stories.getWithMetadata(e.id, { type: "json" }))?.data; if (s) out.push(s); }
    return out;
  }
  async function upcoming(today: string, days: number) {
    const fred = (await S.runs.getWithMetadata("fred-upcoming", { type: "json" }))?.data;
    const end = addDays(today, days);
    const items: { date: string; title: string; beat?: string; source: string }[] = [];
    for (const h of fred?.hooks ?? []) if (h.date >= today && h.date <= end) items.push({ date: h.date, title: h.name, beat: h.beat, source: "FRED" });
    for (const c of calendar) for (const k of c.keyDates ?? []) if (k.date >= today && k.date <= end) items.push({ date: k.date, title: `${k.name} (${c.title})`, beat: c.beat, source: "calendar" });
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }

  async function buildRegular(slot: string, date: string) {
    const experts = await roster(S.experts);
    const wsjReporters: any[] = ((await S.reporters.getWithMetadata("imported", { type: "json" }))?.data?.records ?? []).filter((r: any) => outletOf(r.domain || "", siteConfig.outlets).tier === "priority");
    const nowMs = (deps.now ?? (() => new Date()))().getTime();
    const stories = (await loadDay(date, 40)).filter((s) => !s.sensitive && s.scored && s.score >= 50 && !isSensitive({ title: s.title }).sensitive)
      .sort((a, b) => rankStory(b, nowMs) - rankStory(a, nowMs)).slice(0, MAX_ITEMS);
    const label = (id: string) => beats.find((b) => b.id === id)?.label ?? id;
    const items = stories.map((s) => {
      const m = matchExperts({ title: s.title, beat: s.beat, angle: s.angle }, experts, 1)[0];
      const ex = m ? experts.find((e: any) => e.id === m.id) : null;
      const wsjName = (s.bylines ?? []).length > 0 && s.tier === "priority" ? s.bylines[0].name : wsjReporters.find((r) => (r.beats ?? []).includes(s.beat))?.name; // the story's own WSJ byline, else a WSJ reporter on this beat
      const caution = !!s.caution || isSensitive({ title: s.title }).caution;
      return { headline: s.title, outlet: s.outlet, beat: label(s.beat ?? "Other"), angle: s.angle, whyNow: s.whyNowLabel, link: `${appUrl()}/stories/${s.id}`, wsj: !!wsjName, wsjReporter: wsjName, tone: caution ? (s.cautionReason || CAUTION_TEXT) : undefined, expert: ex ? `${ex.name}${m!.note ? ` (${m!.note})` : ""}` : undefined, reporters: (s.bylines ?? []).map((b: any) => b.name).slice(0, 3) };
    });
    const highlight = items.find((i) => i.wsj); // highest-ranked WSJ match is promoted to the top
    const name = slot === "morning" ? "Morning" : "Afternoon";
    const { html, text } = renderDigest({ title: `${name} digest`, items, appUrl: appUrl(), highlight });
    return { subject: subjectFor(slot, date, stories.map((s) => ({ beat: label(s.beat ?? "") })), {}), html, text, count: items.length };
  }

  async function buildWrap(date: string) {
    const days = [addDays(date, -1), date]; // Saturday and Sunday (ET)
    const seen = new Set<string>(); const weekend: any[] = []; const experts = await roster(S.experts);
    const nowMs = Date.parse(date + "T21:00:00Z");
    for (const d of days) for (const s of await loadDay(d, 40)) {
      if (seen.has(s.id)) continue; seen.add(s.id);
      const flagged = s.sensitive || isSensitive({ title: s.title }).sensitive;
      if (!flagged && !(s.scored && s.score >= 50)) continue;
      const pitched = !!(await S.pitches.getWithMetadata(`story/${s.id}`, { type: "json" }))?.data;
      const m = flagged ? null : matchExperts({ title: s.title, beat: s.beat, angle: s.angle }, experts, 1)[0];
      const ex = m ? experts.find((e: any) => e.id === m.id) : null;
      const ageH = (nowMs - Date.parse(s.firstSeen)) / 36e5;
      weekend.push({ id: s.id, title: s.title, outlet: s.outlet, beat: s.beat, score: s.score, status: pitched ? "pitched" : "missed", life: s.spiking ? "rising" : ageH < 36 ? "flat" : "fading", sensitive: flagged, topExpert: ex ? { id: ex.id, name: ex.name, title: ex.title } : undefined, reporters: (s.bylines ?? []).map((b: any) => b.name) });
    }
    const plan = planWrapup(weekend);
    const coming = await upcoming(date, 7);
    let result = { pushAheads: [] as any[], mondayChecklist: [] as string[] }; let aiNote = "";
    const req = buildWrapupRequest(plan, coming);
    if (req) {
      try {
        const res = await (deps.call ?? callClaude)({ model: "sonnet", system: req.system, messages: req.messages, maxTokens: req.maxTokens, purpose: "wrapup", store: S.runs }, (deps.claudeDeps ?? {}) as any);
        result = parseWrapupResponse(replyText(res.content), plan, coming) as any;
        if (plan.alive.length && !result.pushAheads.length) aiNote = "Push-aheads could not be read this week. The missed stories are listed above.";
      } catch (e: any) { aiNote = typeof e?.ownerMessage === "string" ? `Push-aheads were not written: ${e.ownerMessage}` : "Push-aheads were not written this week."; }
    }
    const byId = new Map(weekend.map((s) => [s.id, s]));
    const sections = [
      { heading: "Drafted this weekend", lines: plan.pitched.map((s) => s.title) }, // a draft exists; the app cannot see what the owner sent
      { heading: "Not a fit", lines: plan.notFit.map((s) => s.title) },
      { heading: "Missed, and still alive", lines: plan.alive.map((s) => s.title) },
      { heading: "Push-aheads", lines: result.pushAheads.flatMap((p: any) => p.options.map((o: any) => `${byId.get(p.storyId)?.title ?? "Story"}: ${o.angle}${o.pitchBy ? ` (pitch by ${o.pitchBy})` : ""}${o.tieDate ? ` [ties to ${o.tieDate}]` : ""}`)) },
      { heading: "Let it go", lines: plan.letItGo.map((s) => `${s.title}: ${s.reason}`) },
      { heading: NOT_FOR_PITCHING_HEADING, lines: plan.notForPitching.length ? [NOT_FOR_PITCHING_INTRO, ...plan.notForPitching.map((s) => `${s.title}: ${NOT_FOR_PITCHING_REASON}`)] : [] }, // owner decision: list them, headlines only, marked not for pitching
      { heading: "Coming up this week", lines: coming.map((c) => `${c.date}: ${c.title}`) },
      { heading: "Monday checklist", lines: result.mondayChecklist },
      ...(aiNote ? [{ heading: "Note", lines: [aiNote] }] : []),
    ];
    const { html, text } = renderDigest({ title: "Sunday Wrap-up", items: [], appUrl: appUrl(), sections });
    return { subject: subjectFor("sunday-wrapup", date), html, text, count: weekend.length };
  }

  return async (req: Request): Promise<Response> => {
    const accepted = new Response(null, { status: 202 });
    let jobId = "";
    try { jobId = String((await req.json())?.jobId ?? ""); } catch { return accepted; }
    const jobs = S.jobs;
    if (!/^digest-[A-Za-z0-9:_-]{1,70}$/.test(jobId)) { console.warn(JSON.stringify({ at: "digest-bg", outcome: "wrong job type" })); return accepted; } // type prefix BEFORE the claim: a validly signed job of another type is never claimed
    const claim = await claimJob(jobs, jobId, { secret: deps.secret ?? envGet("SESSION_SECRET") ?? "", header: req.headers.get("x-job-auth") });
    if (!claim.ok) { console.warn(JSON.stringify({ at: "digest-bg", outcome: claim.reason })); return accepted; }
    const { slot, date } = claim.job.input ?? {};
    const code = SLOT_CODE[slot];
    if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { await failJob(jobs, jobId, "bad slot"); return accepted; }
    const runKey = `digest/${date}-${code}`;
    try {
      const built = slot === "sunday-wrapup" ? await buildWrap(date) : await buildRegular(slot, date);
      const sent = await sendDigest({ origin: deps.resendOrigin ?? upstreamBase("resend"), slot, date, subject: built.subject, html: built.html, text: built.text, env, fetchImpl: deps.fetchImpl, sleep: deps.sleep });
      await S.runs.setJSON(runKey, { status: "sent", slot, at: (deps.now ?? (() => new Date()))().toISOString(), count: built.count }, {});
      await writeAudit(S.audit, { event: "digest", outcome: "sent", slot, count: built.count });
      await finishJob(jobs, jobId, { sent: true, count: built.count });
      void sent;
    } catch (e: any) {
      const permanent = e instanceof EmailConfigError;
      console.warn(JSON.stringify({ at: "digest-bg", error: String(e?.name ?? "Error").slice(0, 40), permanent }));
      await writeAudit(S.audit, { event: "digest", outcome: permanent ? "refused" : "failed", slot });
      await S.runs.setJSON(runKey, { status: "failed", slot }, {});
      if (permanent) await failJob(jobs, jobId, "Email is not configured.");
      else { await requeueJob(jobs, jobId); throw e; } // let the platform retry (1 min, then 2 min); the Resend Idempotency-Key prevents a double send
    }
    return accepted;
  };
}
export default (req: Request) => makeDigestBackground({ stores: liveStores() })(req);
