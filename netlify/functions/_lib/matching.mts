// Deterministic expert matching (no AI calls). Only people on the owner's uploaded list are ever suggested.
// FAU policy (owner 2026-12-12): assistant, associate and full professors who are media trained.
// Instructors case by case (flag); not media trained -> "Needs coaching first".
const STOP = new Set("the a an and or of in on to for with as at by from is are be new says say will more than after over into its this that it how why what".split(" "));
const words = (s: string) => (String(s ?? "").toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|es|s)$/, ""));

export interface Expert { id: string; name?: string; title?: string; department?: string; expertise?: string[]; beats?: string[]; mediaReady?: boolean }
export interface Story { title: string; beat?: string; angle?: string; sensitive?: boolean }

export function eligibility(title = "") {
  const t = title.toLowerCase();
  if (/instructor|lecturer/.test(t)) return { eligible: false, caseByCase: true, note: "Instructor: owner decides case by case" };
  if (/assistant professor|associate professor|professor|chair|dean/.test(t)) return { eligible: true, caseByCase: false, note: "" };
  return { eligible: false, caseByCase: true, note: "Rank unknown [confirm]" };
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
    const el = eligibility(e.title);
    const score = hits.length * 3 + (beatHit ? 2 : 0) + (e.mediaReady ? 2 : 0) + (el.eligible ? 1 : 0);
    const reason = [hits.length ? `Expertise: ${[...new Set(hits)].slice(0, 3).join(", ")}` : "", beatHit ? `Covers the ${story.beat} beat` : ""].filter(Boolean).join("; ");
    scored.push({ id: e.id, matchReason: reason, needsCoaching: !e.mediaReady, caseByCase: el.caseByCase, note: !e.mediaReady ? "Needs coaching first" : el.note, score });
  }
  // media-ready and eligible first, then by score, then id for a stable order
  scored.sort((a, b) => Number(a.needsCoaching) - Number(b.needsCoaching) || Number(a.caseByCase) - Number(b.caseByCase) || b.score - a.score || a.id.localeCompare(b.id));
  return scored.slice(0, n).map(({ score, ...rest }) => rest);
}
