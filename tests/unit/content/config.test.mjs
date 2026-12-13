import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../../", import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), "utf8"));

const beats = read("config/beats.json");
const outlets = read("config/outlets.json");
const calendar = read("config/calendar.json");
const schemas = {
  beats: read("config/schemas/beats.schema.json"),
  outlets: read("config/schemas/outlets.schema.json"),
  calendar: read("config/schemas/calendar.schema.json"),
};
const scoreSchema = read("knowledge/media-relations-strategist/examples/score-schema.json");

// Mini validator for the subset Topaz's json-schema-lite supports:
// type, required, properties, items, enum, maxLength, pattern, additionalProperties:false.
const ALLOWED_KEYS = new Set(["type", "required", "properties", "items", "enum", "maxLength", "pattern", "additionalProperties"]);

function schemaKeys(schema, found = new Set()) {
  for (const k of Object.keys(schema)) {
    if (k === "properties") {
      for (const sub of Object.values(schema.properties)) schemaKeys(sub, found);
    } else if (k === "items") {
      schemaKeys(schema.items, found);
    } else found.add(k);
  }
  return found;
}

function validate(schema, v, path = "$", errs = []) {
  switch (schema.type) {
    case "array":
      if (!Array.isArray(v)) return errs.push(`${path} not array`), errs;
      v.forEach((x, i) => validate(schema.items, x, `${path}[${i}]`, errs));
      break;
    case "object":
      if (v === null || typeof v !== "object" || Array.isArray(v)) return errs.push(`${path} not object`), errs;
      for (const r of schema.required ?? []) if (!(r in v)) errs.push(`${path}.${r} missing`);
      if (schema.additionalProperties === false) {
        for (const k of Object.keys(v)) if (!(k in (schema.properties ?? {}))) errs.push(`${path}.${k} unexpected`);
      }
      for (const [k, sub] of Object.entries(schema.properties ?? {})) if (k in v) validate(sub, v[k], `${path}.${k}`, errs);
      break;
    case "string":
      if (typeof v !== "string") return errs.push(`${path} not string`), errs;
      if (schema.enum && !schema.enum.includes(v)) errs.push(`${path} not in enum`);
      if (schema.maxLength && v.length > schema.maxLength) errs.push(`${path} too long`);
      if (schema.pattern && !new RegExp(schema.pattern).test(v)) errs.push(`${path} pattern`);
      break;
    case "integer":
      if (!Number.isInteger(v)) errs.push(`${path} not integer`);
      break;
    case "boolean":
      if (typeof v !== "boolean") errs.push(`${path} not boolean`);
      break;
    default:
      errs.push(`${path} unsupported type ${schema.type}`);
  }
  return errs;
}

test("schemas use only the supported keyword subset", () => {
  for (const [name, s] of Object.entries(schemas)) {
    for (const k of schemaKeys(s)) assert.ok(ALLOWED_KEYS.has(k), `${name} schema uses unsupported keyword ${k}`);
  }
});

test("every config validates against its schema", () => {
  assert.deepEqual(validate(schemas.beats, beats), []);
  assert.deepEqual(validate(schemas.outlets, outlets), []);
  assert.deepEqual(validate(schemas.calendar, calendar), []);
});

test("a bad config is caught by the schema", () => {
  assert.ok(validate(schemas.beats, [{ ...beats[0], id: "weather" }]).some((e) => e.includes("enum")));
  assert.ok(validate(schemas.beats, [{ ...beats[0], extra: 1 }]).some((e) => e.includes("unexpected")));
  assert.ok(validate(schemas.calendar, [{ ...calendar[0], start: "Nov 1" }]).some((e) => e.includes("pattern")));
});

test("12 beats, ids match the scoring schema, at most 5 query groups", () => {
  assert.equal(beats.length, 12);
  assert.deepEqual([...beats.map((b) => b.id)].sort(), [...scoreSchema.properties.beat.enum].sort());
  assert.deepEqual([...schemas.beats.items.properties.id.enum].sort(), [...scoreSchema.properties.beat.enum].sort());
  assert.ok(new Set(beats.map((b) => b.group)).size <= 5);
});

test("beat terms are quoted phrases or long single words; every beat has terms and a Florida hook", () => {
  for (const b of beats) {
    assert.ok(b.terms.length > 0, `${b.id} has terms`);
    assert.ok(b.floridaHooks.length > 0, `${b.id} has a Florida hook`);
    for (const t of b.terms) {
      const quoted = /^".+"$/.test(t);
      assert.ok(quoted || /^[A-Za-z]{7,}$/.test(t) || t === "PortMiami" || t === "JAXPORT", `${b.id}: bare short term ${t}`);
    }
  }
});

test("outlets: WSJ is tier 0 and priority, first in national, all owner outlets present", () => {
  assert.deepEqual(outlets.priority, ["wsj.com"]);
  assert.equal(outlets.national[0], "wsj.com");
  assert.equal(outlets.national.length, 12);
  assert.equal(outlets.trade.length, 9);
  assert.deepEqual(outlets.florida, ["sun-sentinel.com", "miamiherald.com"]);
  const wsj = outlets.outlets.find((o) => o.domain === "wsj.com");
  assert.equal(wsj.tierRank, 0);
  assert.equal(wsj.priority, true);
  for (const o of outlets.outlets) if (o.domain !== "wsj.com") assert.ok(o.tierRank >= 1 && o.priority === false);
  const low = Math.min(...outlets.outlets.map((o) => o.tierRank));
  assert.equal(low, 0);
  assert.equal(outlets.outlets.filter((o) => o.tierRank === 0).length, 1);
});

test("outlets: the detail list and the domain lists agree", () => {
  for (const tier of ["national", "trade", "florida"]) {
    const fromDetail = outlets.outlets.filter((o) => o.tier === tier).map((o) => o.domain);
    assert.deepEqual(fromDetail, outlets[tier]);
  }
});

test("trade outlets named in beats exist in outlets.json", () => {
  const domains = new Set(outlets.outlets.map((o) => o.domain));
  for (const b of beats) for (const d of b.tradeOutlets) assert.ok(domains.has(d), `${b.id}: ${d}`);
});

test("calendar: holiday shopping only, key dates inside the season", () => {
  assert.ok(calendar.length >= 1);
  for (const c of calendar) {
    assert.equal(c.title, "Holiday shopping season");
    assert.ok(c.start < c.end);
    for (const k of c.keyDates) assert.ok(k.date >= c.start && k.date <= c.end, `${k.name} inside season`);
  }
  const bf = calendar[0].keyDates.find((k) => k.name === "Black Friday");
  assert.equal(new Date(`${bf.date}T12:00:00Z`).getUTCDay(), 5, "Black Friday is a Friday");
  const cm = calendar[0].keyDates.find((k) => k.name === "Cyber Monday");
  assert.equal(new Date(`${cm.date}T12:00:00Z`).getUTCDay(), 1, "Cyber Monday is a Monday");
});

test("outlet domain pattern accepts hostnames and rejects IPs, uppercase and paths", () => {
  const rx = new RegExp(schemas.outlets.properties.outlets.items.properties.domain.pattern);
  for (const ok of ["wsj.com", "abcnews.go.com", "sun-sentinel.com"]) assert.ok(rx.test(ok), ok);
  for (const bad of ["127.0.0.1", "10.0.0.1", "WSJ.com", "localhost", "wsj.com/path", "a b.com", "evil.com:8080"]) {
    assert.ok(!rx.test(bad), bad);
  }
});

test("no config holds a secret, email address or phone number", () => {
  const all = JSON.stringify([beats, outlets, calendar]);
  assert.ok(!/@[a-z0-9.-]+\.[a-z]{2,}/i.test(all));
  assert.ok(!/\d{3}[-. ]\d{3}[-. ]\d{4}/.test(all));
  assert.ok(!/sk-ant-|ghp_|github_pat_|service_role/.test(all));
});
