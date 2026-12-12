# Playwright emulation for device checks (for Quartz)

Source (retrieved 2026-12-12): https://playwright.dev/docs/emulation

- `devices['iPhone 13']`, `devices['Pixel 7']` and others set user agent, viewport, `deviceScaleFactor`, `isMobile` and `hasTouch`. Spread a device into a project or `browser.newContext({...devices['iPhone 13']})`.
- Override `viewport` and `isMobile` **after** the spread, or the device values win.
- Per-test `test.use({...})` and `page.setViewportSize()` work too.
- Other emulation options:
  - `locale` and `timezoneId`. These affect the browser only; set `TZ` for the test runner.
  - `permissions: ['notifications']` / `context.grantPermissions`.
  - `colorScheme: 'dark' | 'light'`.
  - **`reducedMotion: 'reduce'`, `forcedColors: 'active'`, `contrast: 'more'`**, or `page.emulateMedia({...})`.
  - `offline: true`, which affects fetch, XHR and navigation but **not reliably WebSockets**.
  - `javaScriptEnabled: false`.
- Emulating an iPhone in Chromium is **not** real Safari. Use the `webkit` browser for closer iOS behaviour, and check on a real device before sign-off.

## For News Pitch Desk test matrix
- **Projects:** `Desktop Chrome`, `iPhone 13` (WebKit), `Pixel 7` (Chromium).
- **Each test runs in:** light and dark; `reducedMotion: 'reduce'`; `timezoneId: 'America/New_York'`, so digest-time labels read in ET.
- **Offline test:** the app shell loads, and the Today screen shows the offline state, not stale faculty data.
- Run with `--trace off` unless debugging.
