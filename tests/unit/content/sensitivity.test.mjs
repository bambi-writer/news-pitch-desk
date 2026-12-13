import { test } from "node:test";
import assert from "node:assert/strict";
import { isSensitive, keywordSensitivity, combineSensitivity } from "../../../netlify/functions/_lib/sensitivity.mts";

const TRAGIC = [
  "Two killed in crash on I-95 near Boca Raton",
  "Hurricane makes landfall in Florida as insurers brace for losses",
  "Gunman opens fire at Miami hotel, three dead",
  "Port worker dies in accident at Port Everglades",
  "Cruise ship passenger drowned on Caribbean voyage",
  "Fatal helicopter crash near Orlando theme park",
  "Condo collapse leaves families searching for loved ones",
  "FAU announces layoffs amid budget shortfall",
  "Spring break shooting leaves two injured in Fort Lauderdale",
  "Evacuation ordered as wildfire spreads near Tampa",
  "Funeral held for victims of warehouse blaze",
  "Death toll rises after Gulf storm",
  "Restaurant fire kills worker in Miami",
  "Tragic boat accident claims a family of four",
  "Mass shooting at shopping mall prompts retail closures",
  "Tornado destroys homes in Central Florida, price gouging reported",
];

const ORDINARY = [
  "Ports front-load imports ahead of tariff deadline",
  "CPI rises 0.3% in November as shelter costs ease",
  "Mortgage rates fall to lowest level since spring",
  "Hotel rates in Orlando jump as holiday travel hits record",
  "Fed holds rates steady and signals two cuts in 2027",
  "Black Friday online spending hits record, retailers report",
  "Miami office vacancy dips for third straight quarter",
  "Regional banks report rising credit card delinquencies",
  "Dynamic pricing at concerts draws scrutiny from regulators",
  "Cruise lines add Port Everglades sailings for winter season",
  "Florida condo reserve rules take effect as assessments climb",
  "Marketing budgets shift to creators ahead of Super Bowl",
  "Stock market crash fears ease as tech earnings rally",
  "Shipping container rates fall for a fifth week",
];

test("tragic headlines: 0 false negatives", () => {
  for (const title of TRAGIC) {
    const r = isSensitive({ title });
    assert.equal(r.sensitive, true, `missed: ${title}`);
    assert.match(r.reason, /not for pitching/i);
  }
});

test("ordinary headlines are not flagged", () => {
  for (const title of ORDINARY) {
    const r = isSensitive({ title });
    assert.equal(r.sensitive, false, `false positive: ${title} (${r.reason})`);
  }
});

test("tragedy is flagged however strong the business angle", () => {
  const r = isSensitive({ title: "Port worker dies; supply chain delays could lift holiday prices" });
  assert.equal(r.sensitive, true);
});

test("the model flag alone is enough (either source flags)", () => {
  const r = isSensitive({ title: "A perfectly ordinary headline", sensitivity: "avoid" });
  assert.equal(r.sensitive, true);
  assert.equal(r.source, "model");
  assert.equal(isSensitive({ title: "Ordinary headline", score: { sensitivity: "avoid" } }).sensitive, true);
  assert.equal(isSensitive({ title: "Ordinary headline", sensitive: true }).sensitive, true);
});

test("keywords alone are enough even when the model says none", () => {
  const r = isSensitive({ title: "Gunman opens fire at hotel", sensitivity: "none" });
  assert.equal(r.sensitive, true);
  assert.equal(r.source, "keywords");
});

test("caution is not a block but carries a tone note", () => {
  for (const title of [
    "Regional bank announces layoffs as lending slows",
    "Hurricane season insurance rates climb for Florida homeowners",
    "Dockworkers strike threat at East Coast ports",
  ]) {
    const r = isSensitive({ title });
    assert.equal(r.sensitive, false, title);
    assert.equal(r.caution, true, title);
    assert.match(r.reason, /tone check/i);
  }
  const m = isSensitive({ title: "Ordinary headline", sensitivity: "caution" });
  assert.equal(m.sensitive, false);
  assert.equal(m.caution, true);
});

test("an unrecognised model value fails safe to caution", () => {
  const r = combineSensitivity(keywordSensitivity("Ordinary headline"), "maybe");
  assert.equal(r.level, "caution");
  assert.equal(combineSensitivity(keywordSensitivity("Ordinary headline"), null).level, "none");
});

test("filter dodges: zero-width characters and curly punctuation do not hide a match", () => {
  assert.equal(isSensitive({ title: "Two peo​ple were kil​led" }).sensitive, true);
  assert.equal(isSensitive({ title: "Two people were KILLED" }).sensitive, true);
  assert.equal(isSensitive({ title: "Hurricane​ makes landfall" }).sensitive, true);
});

test("empty or odd input never throws and is not flagged", () => {
  assert.equal(isSensitive(undefined).sensitive, false);
  assert.equal(isSensitive({}).sensitive, false);
  assert.equal(isSensitive({ title: 42 }).sensitive, false);
});

test("result has the {sensitive, reason} shape", () => {
  const r = isSensitive({ title: "Fatal crash closes highway" });
  assert.equal(typeof r.sensitive, "boolean");
  assert.equal(typeof r.reason, "string");
});
