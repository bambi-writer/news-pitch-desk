// json-schema-lite: the subset Charlene's config schemas use (C9-6 depends on it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { validate, checkSchema, SchemaError } from "../../../netlify/functions/_lib/json-schema-lite.mts";

const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema", title: "t", type: "object", additionalProperties: false, required: ["beats"],
  properties: { beats: { type: "array", items: { type: "object", required: ["id"], additionalProperties: false,
    properties: { id: { type: "string", pattern: "^[a-z_]+$", maxLength: 10 }, tier: { type: "integer", enum: [0, 1, 2] }, terms: { type: ["array", "null"], items: { type: "string" } } } } } },
};

test("valid document passes", () => {
  assert.deepEqual(validate(schema, { beats: [{ id: "ports", tier: 0, terms: ["port"] }, { id: "x", terms: null }] }), { ok: true, errors: [] });
});
test("each keyword rejects what it should", () => {
  const bad = (v) => validate(schema, v).ok;
  assert.equal(bad({}), false, "required");
  assert.equal(bad({ beats: {} }), false, "type array");
  assert.equal(bad({ beats: [{ id: "Ports" }] }), false, "pattern");
  assert.equal(bad({ beats: [{ id: "abcdefghijk" }] }), false, "maxLength");
  assert.equal(bad({ beats: [{ id: "a", tier: 5 }] }), false, "enum");
  assert.equal(bad({ beats: [{ id: "a", tier: 1.5 }] }), false, "integer");
  assert.equal(bad({ beats: [{ id: "a", evil: "<script>" }] }), false, "additionalProperties");
  assert.equal(bad({ beats: [], extra: 1 }), false, "top-level additionalProperties");
});
test("unsupported keywords fail closed (we never silently skip a rule)", () => {
  for (const s of [{ type: "string", minLength: 1 }, { type: "object", additionalProperties: { type: "string" } }, { $ref: "#/x" }, { type: "nope" }, { pattern: "(" }])
    assert.throws(() => checkSchema(s), SchemaError, JSON.stringify(s));
});
test("Charlene's config files validate against their schemas with this validator (if present)", () => {
  for (const n of ["beats", "outlets", "calendar"]) {
    const cfg = new URL(`../../../config/${n}.json`, import.meta.url), sch = new URL(`../../../config/schemas/${n}.schema.json`, import.meta.url);
    if (!existsSync(cfg) || !existsSync(sch)) continue;
    const r = validate(JSON.parse(readFileSync(sch, "utf8")), JSON.parse(readFileSync(cfg, "utf8")));
    assert.equal(r.ok, true, `${n}: ${r.errors.join("; ")}`);
  }
});
