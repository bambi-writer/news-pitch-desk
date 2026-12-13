// Sensitivity pre-filter and combiner. Owner: Charlene (media-relations-strategist).
//
// Rule: never newsjack tragedy. A story is "sensitive" (flagged, never pitched, never drafted)
// when EITHER the keyword rules below OR the scoring model says "avoid". Either source flags,
// so the result fails safe. "caution" is not a block: it adds a visible tone-check note.
//
// Pure functions, Node built-ins only, erasable TypeScript only (runs unbuilt under node --test).
// Over-flagging is accepted on purpose: a missed tragedy costs more than a skipped story.
// The owner can always read the flagged story; nothing is hidden, only not pitched.

export type SensitivityLevel = "none" | "caution" | "avoid";

export interface SensitivityResult {
  sensitive: boolean; // true = flagged, not for pitching
  caution: boolean; // true = pitchable only after a tone check
  level: SensitivityLevel;
  reason: string; // plain words for the owner; never contains model or article text
  matched: string[]; // names of the rules that fired
  source: "none" | "keywords" | "model" | "both";
}

const AVOID_RULES: Array<[string, RegExp]> = [
  [
    "death, violence or crime",
    /\b(dead|death|deaths|died|dies|deadly|fatal|fatally|fatality|fatalities|killed|kills|killing|killings|slain|murder|murders|murdered|homicide|manslaughter|massacre|suicide|overdose|overdoses|drowned|drowning|drownings|stabbed|stabbing|stabbings|shot dead|shooting|shootings|shooter|gunman|gunfire|hostage|hostages|kidnapped|kidnapping|terror|terrorist|terrorism|bombing|bombings|airstrike|airstrikes)\b/,
  ],
  [
    "disaster or emergency",
    /\b(hurricane|hurricanes|tropical storm|tornado|tornadoes|wildfire|wildfires|earthquake|earthquakes|tsunami|flooding|floods|storm surge|state of emergency|evacuation|evacuations|evacuated|death toll|disaster|disasters|catastrophe|catastrophic|rip current|rip currents|sinkhole|landfall)\b/,
  ],
  [
    "accident or attack",
    /\b(plane crash|helicopter crash|fatal crash|deadly crash|car crash|bus crash|train crash|boat crash|crash victims|crash kills|building collapse|condo collapse|bridge collapse|roof collapse|derailment|capsized|shipwreck|oil spill|hotel fire|restaurant fire|fire kills|house fire|apartment fire|terror attack|terrorist attack|armed attack|shark attack|ship attack|vessel attack|missile strike|drone strike|worker death|worker deaths)\b/,
  ],
  [
    "personal tragedy or hardship",
    /\b(victim|victims|funeral|funerals|obituary|obituaries|mourn|mourns|mourning|passed away|tragedy|tragedies|tragic|tragically|vigil|grief|bereaved|memorial service|moment of silence|rest in peace|missing child|missing person|abuse|assault|sexual assault|rape|trafficking)\b/,
  ],
  [
    "trouble at the university",
    /\b(fau|florida atlantic)\b[^.]{0,80}\b(layoff|layoffs|laid off|furlough|furloughs|job cuts|lawsuit|investigation|scandal|arrest|arrested|misconduct|title ix)\b/,
  ],
  [
    "spring break harm",
    /spring break[^.]{0,60}(arrest|death|dead|shoot|drown|stabb|riot|assault)/,
  ],
];

const CAUTION_RULES: Array<[string, RegExp]> = [
  ["layoffs or job cuts", /\b(layoff|layoffs|laid off|job cuts|furlough|furloughs|mass firing)\b/],
  ["bank failure or collapse", /\b(bank failure|bank failures|bank run|bank collapse|collapse|collapsed)\b/],
  ["evictions, foreclosures or homelessness", /\b(evict|evicted|eviction|evictions|foreclosure|foreclosures|homeless|homelessness)\b/],
  ["boycott or backlash tied to politics or war", /\b(boycott|boycotts)\b/],
  ["bankruptcy", /\b(bankrupt|bankruptcy|bankruptcies|chapter 11)\b/],
  ["storm season or insurance losses", /\b(hurricane season|insurance losses|price gouging)\b/],
  ["conflict or unrest", /\b(ukraine|gaza|war zone|unrest|riot|riots|protest|protests|sanctions)\b/],
  ["attack, blast or arrest", /\b(attack|attacks|attacked|explosion|blast|arrest|arrested|arrests)\b/],
  ["fraud or scam", /\b(fraud|scam|scams|ponzi)\b/],
  ["strike or lockout", /\b(strike|strikes|lockout|walkout)\b/],
];

function normalize(text: string): string {
  return text
    .replace(/[​-‏⁠﻿]/g, "") // zero-width characters used to dodge filters
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** Keyword and rule pre-filter on text only (no model involved). */
export function keywordSensitivity(text: string): SensitivityResult {
  const norm = normalize(String(text ?? ""));
  // "hurricane season" is a business topic (insurance, tourism): handle it as caution, not as a storm.
  const forAvoid = norm.replace(/hurricane season/g, " ");

  const avoidHits: string[] = [];
  for (const [name, rx] of AVOID_RULES) if (rx.test(forAvoid)) avoidHits.push(name);
  const cautionHits: string[] = [];
  for (const [name, rx] of CAUTION_RULES) if (rx.test(norm)) cautionHits.push(name);

  if (avoidHits.length) {
    return {
      sensitive: true,
      caution: false,
      level: "avoid",
      reason: `Flagged: not for pitching (${avoidHits.join("; ")}).`,
      matched: avoidHits,
      source: "keywords",
    };
  }
  if (cautionHits.length) {
    return {
      sensitive: false,
      caution: true,
      level: "caution",
      reason: `Tone check before pitching (${cautionHits.join("; ")}). Data or policy angle only, never the human distress.`,
      matched: cautionHits,
      source: "keywords",
    };
  }
  return { sensitive: false, caution: false, level: "none", reason: "", matched: [], source: "none" };
}

const LEVELS: SensitivityLevel[] = ["none", "caution", "avoid"];

/**
 * Combine the keyword result with the model's flag. The higher level wins, so either source can flag.
 * A model value that is present but not none/caution/avoid is treated as "caution" (fail safe).
 * `modelLevel` of undefined or null means the model has not scored the story yet.
 */
export function combineSensitivity(keyword: SensitivityResult, modelLevel?: unknown): SensitivityResult {
  let model: SensitivityLevel = "none";
  if (modelLevel !== undefined && modelLevel !== null) {
    model = LEVELS.includes(modelLevel as SensitivityLevel) ? (modelLevel as SensitivityLevel) : "caution";
  }
  const rank = (l: SensitivityLevel) => LEVELS.indexOf(l);
  const level: SensitivityLevel = rank(model) > rank(keyword.level) ? model : keyword.level;
  const modelFlagged = model !== "none";
  const keywordFlagged = keyword.level !== "none";
  const source = modelFlagged && keywordFlagged ? "both" : modelFlagged ? "model" : keywordFlagged ? "keywords" : "none";

  let reason = keyword.reason;
  if (modelFlagged && !keywordFlagged) {
    reason =
      level === "avoid"
        ? "Flagged: not for pitching (the scoring model marked it sensitive)."
        : "Tone check before pitching (the scoring model asked for caution).";
  } else if (level === "avoid" && keyword.level !== "avoid") {
    reason = "Flagged: not for pitching (the scoring model marked it sensitive).";
  }
  return {
    sensitive: level === "avoid",
    caution: level === "caution",
    level,
    reason,
    matched: keyword.matched,
    source,
  };
}

/**
 * Story-level check used by ingest, digests, pitch drafting and the Wrap-up.
 * Reads title, summary-like text, and any model flag already stored on the story
 * (`sensitivity`, `score.sensitivity`, or `sensitive === true`).
 * A sensitive story is never pitched and never drafted.
 */
export function isSensitive(story: any): SensitivityResult {
  const s = story ?? {};
  const text = [s.title, s.headline, s.summary, s.snippet, s.description, s.url]
    .filter((x) => typeof x === "string")
    .join(" . ");
  const keyword = keywordSensitivity(text);
  const modelLevel = s.sensitivity ?? s.score?.sensitivity;
  const combined = combineSensitivity(keyword, modelLevel);
  if (s.sensitive === true && !combined.sensitive) {
    return {
      ...combined,
      sensitive: true,
      caution: false,
      level: "avoid",
      reason: "Flagged: not for pitching (already marked sensitive).",
      source: combined.source === "none" ? "model" : combined.source,
    };
  }
  return combined;
}
