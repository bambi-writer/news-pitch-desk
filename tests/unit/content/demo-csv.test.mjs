import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expertStatus } from "../../../netlify/functions/_lib/prompts/pitch.mts";

const root = new URL("../../../", import.meta.url);
const text = (p) => readFileSync(new URL(p, root), "utf8");

// Small CSV reader for these fixtures (quoted fields, no embedded newlines).
function parse(csv) {
  const rows = csv.trim().split(/\r?\n/).map((line) => {
    const out = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
      } else if (c === "," && !q) { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur);
    return out;
  });
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const experts = parse(text("tests/fixtures/demo/experts.csv"));
const reporters = parse(text("tests/fixtures/demo/reporters.csv"));
const beatIds = JSON.parse(text("config/beats.json")).map((b) => b.id);
const outletDomains = new Set(JSON.parse(text("config/outlets.json")).outlets.map((o) => o.domain));

const REAL_NAMES_FROM_NOTES = ["Cutsinger", "Van Tassel", "Dubois", "Philips", "Tindel", "Robertson"];

test("experts.csv keeps the template columns and adds rank and media_trained", () => {
  const template = text("docs/templates/experts-template.csv").split(/\r?\n/)[0].split(",");
  const head = text("tests/fixtures/demo/experts.csv").split(/\r?\n/)[0].split(",");
  for (const c of template) assert.ok(head.includes(c), `missing column ${c}`);
  assert.ok(head.includes("rank") && head.includes("media_trained"));
});

test("demo data is fictional: example.edu only, no phones, labeled, no real names", () => {
  for (const e of experts) {
    assert.ok(e.email.endsWith("@example.edu"), e.name);
    assert.ok(e.profile_url.startsWith("https://example.edu/"), e.name);
    assert.equal(e.phone, "");
    assert.match(e.media_bio, /Fictional demo record/);
  }
  for (const r of reporters) {
    assert.match(r.notes, /Fictional demo record/);
    assert.ok(!/@|\d{3}[-. ]\d{3}/.test(JSON.stringify(r)), "no email or phone for reporters");
  }
  const all = text("tests/fixtures/demo/experts.csv") + text("tests/fixtures/demo/reporters.csv");
  for (const n of REAL_NAMES_FROM_NOTES) assert.ok(!all.includes(n), n);
});

test("expert rows: valid beats, and the policy statuses come out as designed", () => {
  for (const e of experts) {
    for (const b of e.beats.split(";").filter(Boolean)) assert.ok(beatIds.includes(b), `${e.name}: ${b}`);
  }
  const status = Object.fromEntries(experts.map((e) => [e.name, expertStatus({ name: e.name, rank: e.rank, mediaTrained: e.media_trained }).status]));
  assert.equal(status["Marisol Vandergriff"], "ready");
  assert.equal(status["Ignatius Brightwater"], "needs_coaching");
  assert.equal(status["Corinne Valcourt-Mbeki"], "instructor_your_call");
  assert.equal(status["Hamish Ostrander"], "not_offered");
  assert.ok(Object.values(status).filter((s) => s === "ready").length >= 5);
});

test("reporters.csv columns match the importer contract and outlets exist in outlets.json", () => {
  assert.deepEqual(text("tests/fixtures/demo/reporters.csv").split(/\r?\n/)[0].split(","), ["name", "outlet", "domain", "beats", "role", "notes"]);
  for (const r of reporters) {
    assert.ok(outletDomains.has(r.domain), r.domain);
    for (const b of r.beats.split(";")) assert.ok(beatIds.includes(b), `${r.name}: ${b}`);
  }
  assert.ok(reporters.some((r) => r.domain === "wsj.com"), "has a WSJ reporter");
  assert.ok(reporters.some((r) => r.role === "producer"), "has a TV producer");
});
