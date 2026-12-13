// Deterministic expert matching (no AI calls). Only people on the owner's uploaded list are ever suggested.
// Eligibility is NOT decided here: it comes from expertStatus() in prompts/pitch.mts (FAU policy, owner 2026-12-12), so the
// pitch prompt, the Today card, the story page and the digest all say the same thing.
import { expertStatus } from "./prompts/pitch.mts";
const STOP = new Set("the a an and or of in on to for with as at by from is are be new says say will more than after over into its this that it how why what".split(" "));
const words = (s: string) => (String(s ?? "").toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|es|s)$/, ""));

export interface Expert { id: string; name?: string; title?: string; rank?: string; department?: string; expertise?: string[]; beats?: string[]; mediaReady?: boolean; mediaTrained?: boolean | string }
export interface Story { title: string; beat?: string; angle?: string; sensitive?: boolean }

const ORDER = ["ready", "needs_coaching", "instructor_your_call", "rank_unknown", "not_offered"];

/** status: ready | needs_coaching | instructor_your_call | rank_unknown | not_offered. note = the plain label ("" when ready). */
export function eligibility(e: Pick<Expert, "title" | "rank" | "mediaTrained">) {
  const s = expertStatus({ name: "x", title: e.title, rank: e.rank, mediaTrained: e.mediaTrained });
  return { status: s.status, note: s.label, ready: s.status === "ready", needsCoaching: s.status === "needs_coaching", caseByCase: s.status === "instructor_your_call" || s.status === "rank_unknown", notOffered: s.status === "not_offered" };
}

export function matchExperts(story: Story, experts: Expert[], n = 3) {
  if (story.sensitive) return [];
  const sw = new Set([...words(story.title), ...words(story.angle ?? "")]);
  const scored = [];
  for (const e of experts ?? []) {
    const hits: string[] = [];
    for (const k of e.expertise ?? []) { const kw = words(k); if (kw.length && kw.every((w) => sw.has(w))) hits.push(k); else if (kw.some((w) => sw.has(w) && w.length > 4)) hits.push(k); }
    const beatHit = !!story.beat && (e.beats ?? []).includes(story.beat);
    if (!hits.length && !beatHit) continue;
    const el = eligibility(e);
    const score = hits.length * 3 + (beatHit ? 2 : 0);
    const reason = [hits.length ? `Expertise: ${[...new Set(hits)].slice(0, 3).join(", ")}` : "", beatHit ? `Covers the ${story.beat} beat` : ""].filter(Boolean).join("; ");
    scored.push({ id: e.id, matchReason: reason, status: el.status, note: el.note, needsCoaching: el.needsCoaching, caseByCase: el.caseByCase, notOffered: el.notOffered, score });
  }
  // ready first, then needs coaching, then "your call", then not offered; best match within each; stable by id
  scored.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.score - a.score || a.id.localeCompare(b.id));
  return scored.slice(0, n).map(({ score, ...rest }) => rest);
}
