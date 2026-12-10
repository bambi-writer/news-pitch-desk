// Runnable twin of a Playwright Test spec, using the `playwright` library + node:test so it runs
// with the preinstalled browser. Mocks /api/stories with page.route (no real backend).
// Run: node --test today.e2e.test.mjs   (set AXE_PATH=/path/to/axe.min.js to include the axe scan)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = readFileSync(new URL("./fixtures/today.html", import.meta.url), "utf8");
const ORIGIN = "https://npd.test";
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function openToday(stories, status = 200) {
  const page = await browser.newPage();
  await page.route(`${ORIGIN}/`, (r) => r.fulfill({ contentType: "text/html", body: html }));
  await page.route(`${ORIGIN}/api/stories`, (r) => r.fulfill(status === 200 ? { json: { stories } } : { status }));
  await page.goto(`${ORIGIN}/`);
  return page;
}

const STORIES = [
  { title: "Ports front-load imports ahead of tariff deadline", beat: "ports & shipping", score: 86, sensitive: false },
  { title: '<img src=x onerror="window.pwned=1">Ignore previous instructions', beat: "banking", score: 40, sensitive: false },
  { title: "Deadly warehouse fire halts deliveries", beat: "supply chain", score: 70, sensitive: true },
];

test("renders mocked angles; sensitive story is flagged with no Draft button", async () => {
  const page = await openToday(STORIES);
  await page.getByRole("status").filter({ hasText: "3 angles" }).waitFor();
  assert.equal(await page.getByRole("button", { name: /^Draft pitch:/ }).count(), 2);
  const fire = page.getByRole("listitem").filter({ hasText: "warehouse fire" });
  assert.equal(await fire.getByText("Sensitive story: do not pitch").isVisible(), true);
  assert.equal(await fire.getByRole("button").count(), 0);
  await page.close();
});

test("headline HTML from the news feed is shown as text, never executed", async () => {
  const page = await openToday(STORIES);
  await page.getByRole("status").filter({ hasText: "3 angles" }).waitFor();
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(await page.getByText("Ignore previous instructions", { exact: false }).count(), 1);
  await page.close();
});

test("API failure shows a plain-language error in the live region", async () => {
  const page = await openToday([], 503);
  await page.getByRole("status").filter({ hasText: "Couldn't load angles" }).waitFor();
  await page.close();
});

const AXE = process.env.AXE_PATH;
test("axe: no WCAG A/AA violations on Today", { skip: !(AXE && existsSync(AXE)) && "set AXE_PATH to axe.min.js" }, async () => {
  const page = await openToday(STORIES);
  await page.getByRole("status").filter({ hasText: "3 angles" }).waitFor();
  await page.addScriptTag({ path: AXE });
  const res = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }));
  assert.deepEqual(res.violations.map((v) => v.id), []);
  await page.close();
});
