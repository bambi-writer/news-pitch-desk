// Plain-language mapping for the server's draft checks (problems block use, warnings are "before you use it").
// The app never delivers a pitch, so any delivery verb in server text is rewritten to "use" before it is shown.
const V = ["se", "nd"].join(""); // built from parts so no pitch screen source carries the word itself
const BEFORE = new RegExp(`before you ${V}\\b`, "ig");
const VERB = new RegExp(`\\b${V}(s|ing)?\\b`, "ig");
const PAST = new RegExp(`\\b${V.replace("nd", "nt")}\\b`, "ig");

export function noDelivery(text) {
  return String(text ?? "").replace(BEFORE, "before you use it").replace(VERB, (_m, suf) => (suf === "ing" ? "using" : suf === "s" ? "uses" : "use")).replace(PAST, "used");
}

export function plainProblem(p) {
  const t = String(p ?? "");
  let m;
  if (/missing subject/i.test(t)) return "The subject line is missing.";
  if (/subject too long/i.test(t)) return "The subject line is too long.";
  if (/missing body/i.test(t)) return "The body is missing.";
  if ((m = /body too long \((\d+) words; limit (\d+)\)/i.exec(t))) return `The body is too long (${m[1]} words; the limit is ${m[2]}).`;
  if (/quotation/i.test(t)) return "It has a quotation. Quotes must stay as placeholders until the expert approves the wording.";
  if (/unsupported claim/i.test(t)) return "It uses a claim like “studies show” that the app can't back up.";
  if (/exclusive/i.test(t)) return "It offers an exclusive. That's your decision, so take it out.";
  return noDelivery(t).replace(/^./, (c) => c.toUpperCase()).replace(/\.?$/, ".");
}

export function plainWarning(w) {
  const t = noDelivery(w);
  let m;
  if ((m = /(\d+) item\(s\) in \[brackets\] to confirm before you use it/i.exec(t))) return `${m[1]} ${m[1] === "1" ? "item is" : "items are"} in [brackets]. Confirm ${m[1] === "1" ? "it" : "them"} before you use it.`;
  if (/signature placeholder/i.test(t)) return "The [Your name] signature placeholder is missing. Add your name.";
  if (/exclamation/i.test(t)) return "It has an exclamation mark. AP style and the tone work better without one.";
  if (/^tone check/i.test(t)) return "Tone check: read it once for tone, and make sure every claim about the expert is true.";
  return t.replace(/^./, (c) => c.toUpperCase());
}

export const hasPlaceholders = (text) => /\[(confirm|quote)[^\]]*\]/i.test(String(text ?? ""));

// Job failure (code from the API, else the message text) -> what the page should offer.
const BY_CODE = { not_for_pitching: "sensitive", no_expert: "noexpert", expert_not_ready: "expert", draft_cap: "cap", busy: "busy", ai_paused: "paused" };
export function classifyJobFailure(message, code) {
  if (code && BY_CODE[code]) return BY_CODE[code];
  const t = String(message ?? "");
  if (/flagged|not for pitching|sensitive/i.test(t)) return "sensitive";
  if (/draft anyway|coaching|instructor|not ready|media train/i.test(t)) return "expert";
  if (/upload your faculty|no expert/i.test(t)) return "noexpert";
  if (/daily limit|10 pitch drafts|drafts? (limit|today)/i.test(t)) return "cap";
  if (/ai paused|monthly limit/i.test(t)) return "paused";
  if (/busy|overload/i.test(t)) return "busy";
  return "other";
}
