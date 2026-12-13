// Minimal JSON Schema validator for config/*.json proposals (plan §4 Charlene: schemas use ONLY these keywords).
// Supported: type, required, properties, items, enum, maxLength, pattern, additionalProperties:false.
// Annotations ($schema, $id, $comment, title, description, examples, default) are ignored.
// Any other keyword makes the schema invalid: we fail closed rather than silently skip a rule we don't enforce.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Schema = Record<string, unknown>;

const SUPPORTED = new Set(["type", "required", "properties", "items", "enum", "maxLength", "pattern", "additionalProperties"]);
const ANNOTATIONS = new Set(["$schema", "$id", "$comment", "title", "description", "examples", "default"]);
const TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
const MAX_ERRORS = 20;
const MAX_DEPTH = 32;

export class SchemaError extends Error {}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function typeMatches(want: string, v: unknown): boolean {
  const t = typeOf(v);
  return want === t || (want === "number" && t === "integer");
}

/** Throws SchemaError if the schema uses anything outside the supported subset. */
export function checkSchema(schema: unknown, at = "#", depth = 0): void {
  if (depth > MAX_DEPTH) throw new SchemaError(`${at}: schema too deep`);
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) throw new SchemaError(`${at}: not an object`);
  const s = schema as Schema;
  for (const k of Object.keys(s)) {
    if (!SUPPORTED.has(k) && !ANNOTATIONS.has(k)) throw new SchemaError(`${at}: unsupported keyword ${k}`);
  }
  if ("type" in s) {
    const ts = Array.isArray(s.type) ? s.type : [s.type];
    if (ts.length === 0 || !ts.every((t) => typeof t === "string" && TYPES.has(t))) throw new SchemaError(`${at}: bad type`);
  }
  if ("required" in s && !(Array.isArray(s.required) && s.required.every((x) => typeof x === "string"))) throw new SchemaError(`${at}: bad required`);
  if ("enum" in s && !Array.isArray(s.enum)) throw new SchemaError(`${at}: bad enum`);
  if ("maxLength" in s && !(Number.isInteger(s.maxLength) && (s.maxLength as number) >= 0)) throw new SchemaError(`${at}: bad maxLength`);
  if ("pattern" in s) {
    if (typeof s.pattern !== "string") throw new SchemaError(`${at}: bad pattern`);
    try { new RegExp(s.pattern, "u"); } catch { throw new SchemaError(`${at}: bad pattern`); }
  }
  if ("additionalProperties" in s && s.additionalProperties !== false) throw new SchemaError(`${at}: additionalProperties must be false or absent`);
  if ("properties" in s) {
    const props = s.properties;
    if (typeof props !== "object" || props === null || Array.isArray(props)) throw new SchemaError(`${at}: bad properties`);
    for (const [k, sub] of Object.entries(props)) checkSchema(sub, `${at}/properties/${k}`, depth + 1);
  }
  if ("items" in s) checkSchema(s.items, `${at}/items`, depth + 1);
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function walk(schema: Schema, v: unknown, at: string, errors: string[], depth: number): void {
  if (errors.length >= MAX_ERRORS) return;
  if (depth > MAX_DEPTH) { errors.push(`${at}: too deep`); return; }
  if ("type" in schema) {
    const ts = (Array.isArray(schema.type) ? schema.type : [schema.type]) as string[];
    if (!ts.some((t) => typeMatches(t, v))) { errors.push(`${at}: expected ${ts.join("|")}`); return; }
  }
  if ("enum" in schema && !(schema.enum as unknown[]).some((e) => deepEqual(e, v))) errors.push(`${at}: not one of the allowed values`);
  if (typeof v === "string") {
    if ("maxLength" in schema && [...v].length > (schema.maxLength as number)) errors.push(`${at}: longer than ${schema.maxLength}`);
    if ("pattern" in schema && !new RegExp(schema.pattern as string, "u").test(v)) errors.push(`${at}: does not match pattern`);
  }
  if (typeOf(v) === "object") {
    const obj = v as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const r of (schema.required ?? []) as string[]) if (!Object.hasOwn(obj, r)) errors.push(`${at}: missing ${r}`);
    for (const [k, val] of Object.entries(obj)) {
      if (Object.hasOwn(props, k)) walk(props[k], val, `${at}/${k}`, errors, depth + 1);
      else if (schema.additionalProperties === false) errors.push(`${at}: unexpected property ${k}`);
    }
  }
  if (Array.isArray(v) && schema.items) v.forEach((item, i) => walk(schema.items as Schema, item, `${at}/${i}`, errors, depth + 1));
}

/** Validate a parsed JSON value. Returns {ok, errors}. Throws SchemaError for an unsupported schema. */
export function validate(schema: unknown, value: unknown): { ok: boolean; errors: string[] } {
  checkSchema(schema);
  const errors: string[] = [];
  walk(schema as Schema, value as Json, "#", errors, 0);
  return { ok: errors.length === 0, errors };
}
