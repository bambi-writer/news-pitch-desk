// Plain labels for faculty media policy (Charlene/Jade): the API sends needsCoaching, caseByCase and/or a note.
export function expertLabel(e) {
  if (!e) return "";
  if (typeof e.note === "string" && e.note) return e.note;
  if (e.needsCoaching) return "Needs coaching first";
  if (e.caseByCase) return "Instructor – your call";
  return "";
}
export const isFlaggedExpert = (e) => !!(e && (e.needsCoaching || e.caseByCase || (typeof e.note === "string" && e.note && !/^ready$/i.test(e.note))));
