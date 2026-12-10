# Playwright: writing tests, locators, assertions

Source (retrieved 2026-12-10): https://playwright.dev/docs/writing-tests (also links to /docs/locators and /docs/test-assertions)

- A test **performs actions** and **asserts state**. Playwright auto-waits for elements to be actionable, so **don't add manual sleeps**.
- Locate the way users do: `page.getByRole('button', { name: 'Approve' })`, `getByLabel`, `getByText`. Role and name locators double as an accessibility check.
- Actions: `click`, `fill`, `check`, `selectOption`, `press`, `setInputFiles` (for the faculty CSV upload), `hover`, `focus`.
- **Web-first async assertions retry until they pass or time out:**
  - `await expect(locator).toBeVisible()` (also `toHaveText`, `toContainText`, `toHaveCount`, `toHaveAttribute`, `toBeEnabled`)
  - `await expect(page).toHaveURL()` and `toHaveTitle()`
  - Generic `expect(x).toEqual(...)` is immediate (no await).
- **Isolation:** each test gets a fresh BrowserContext, like a new browser profile.
- Hooks: `test.describe`, `beforeEach`/`afterEach` (per test), `beforeAll`/`afterAll` (per worker).

## Our conventions
- Name tests after the owner's goal: "owner approves a proposal and sees the commit link".
- Device projects: iPhone 15 (WebKit) and Pixel 8 (Chromium). Desktop Chrome is a smoke run only.
- Always run with `--trace off` (turn it `on` only to debug one failure). In this container use the preinstalled browser and never run `playwright install`.
