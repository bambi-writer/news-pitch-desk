# Playwright: Accessibility testing with axe

Source (retrieved 2026-12-10): https://playwright.dev/docs/accessibility-testing

- Use `@axe-core/playwright`: `const results = await new AxeBuilder({ page }).analyze(); expect(results.violations).toEqual([]);`
- Scope a scan with `.include('#approve-sheet')`. Open the UI state first and `waitFor()` it, because axe scans the page *as it is now*.
- WCAG only: `.withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa'])`. We also add `wcag22aa`.
- Known issues:
  - `.exclude(selector)` skips an element and its descendants for all rules.
  - `.disableRules(['rule-id'])` turns off one rule.
  - Prefer snapshotting a **fingerprint** (rule id + targets) over the whole violations array.
- Attach full results with `testInfo.attach('accessibility-scan-results', { body, contentType: 'application/json' })`.
- **Disclaimer from the docs:** automated tests catch only some problems. Pair them with manual checks: VoiceOver on iPhone, keyboard only, 200% zoom, Reduce Motion and Reduce Transparency.
