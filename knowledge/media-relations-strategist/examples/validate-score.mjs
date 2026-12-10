// Validate Haiku's scoring JSON (doc 01 §5) and compute the combined rank (doc 01 §5/§6).
// Ranges are checked here because structured outputs don't enforce minimum/maximum on the wire.
import { readFileSync } from "node:fs";
const schema = JSON.parse(readFileSync(new URL("./score-schema.json", import.meta.url), "utf8"));

export function validateScore(obj) {
  const errors = [];
  for (const k of schema.required) if (!(k in obj)) errors.push(`missing ${k}`);
  for (const k of Object.keys(obj)) if (!(k in schema.properties)) errors.push(`unexpected ${k}`);
  for (const [k, def] of Object.entries(schema.properties)) {
    if (!(k in obj)) continue;
    if (def.enum && !def.enum.includes(obj[k])) errors.push(`${k} not in enum`);
    if (def.type === "integer" && !Number.isInteger(obj[k])) errors.push(`${k} not integer`);
    if (def.type === "string" && typeof obj[k] !== "string") errors.push(`${k} not string`);
  }
  if (Number.isInteger(obj.newsjack_score) && (obj.newsjack_score < 0 || obj.newsjack_score > 100)) errors.push("newsjack_score out of 0-100");
  if (typeof obj.angle === "string" && (obj.angle.split(/(?<=[.!?])\s+/).filter(Boolean).length > 1)) errors.push("angle must be one sentence");
  return errors;
}

// [U] decay/boost values are proposals pending owner tuning (see docs/newsjacking-scoring-rubric.md)
export function freshness(hoursOld) { return hoursOld < 6 ? 1 : hoursOld < 24 ? 0.8 : hoursOld < 48 ? 0.5 : 0.2; }

export function combinedRank(score, { hoursOld, spiking, nationalCoverage }) {
  if (score.sensitivity === "avoid") return 0; // never alerted
  return Math.round(score.newsjack_score * freshness(hoursOld) * (spiking ? 1.15 : 1) * (nationalCoverage ? 1.2 : 1));
}
