// Plain labels for faculty media policy (Charlene/Jade): the API sends needsCoaching, caseByCase and/or a note.
export function expertLabel(e) {
  if (!e) return "";
  if (typeof e.note === "string" && e.note) return e.note;
  const st = String(e.status ?? "");
  if (e.notOffered || st === "not_offered") return "Not offered";
  if (e.needsCoaching || st === "needs_coaching") return "Needs coaching first";
  if (st === "rank_unknown") return "Rank unknown \u2013 your call";
  if (e.caseByCase || st === "instructor_your_call") return "Instructor – your call";
  return "";
}
export const isFlaggedExpert = (e) => !!(e && (e.needsCoaching || e.caseByCase || e.notOffered || (e.status && e.status !== "ready") || e.caseByCase || (typeof e.note === "string" && e.note && !/^ready$/i.test(e.note))));
