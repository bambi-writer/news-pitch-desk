// The same checks written for the Playwright Test runner (what the app repo will use once
// @playwright/test and @axe-core/playwright are devDependencies). Run: npx playwright test --trace off
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const stories = [
  { title: "Ports front-load imports ahead of tariff deadline", beat: "ports & shipping", score: 86, sensitive: false },
  { title: "Deadly warehouse fire halts deliveries", beat: "supply chain", score: 70, sensitive: true },
];

test.beforeEach(async ({ page }) => {
  await page.route("*/**/api/stories", (route) => route.fulfill({ json: { stories } })); // before goto
  await page.goto("/");
});

test("owner sees today's angles and the sensitive one is not pitchable", async ({ page }) => {
  await expect(page.getByRole("status")).toHaveText("2 angles");
  await expect(page.getByRole("button", { name: /^Draft pitch:/ })).toHaveCount(1);
  const fire = page.getByRole("listitem").filter({ hasText: "warehouse fire" });
  await expect(fire.getByText("Sensitive story: do not pitch")).toBeVisible();
});

test("Today has no automatically detectable WCAG A/AA issues", async ({ page }) => {
  await expect(page.getByRole("status")).toHaveText("2 angles");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
});
