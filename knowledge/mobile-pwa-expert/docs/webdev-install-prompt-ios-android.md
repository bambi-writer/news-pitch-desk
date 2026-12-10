# web.dev: Installation prompt (Android, desktop) and the iOS path

Source (retrieved 2026-12-10): https://web.dev/learn/pwa/installation-prompt

## Android and desktop Chromium
- The browser builds the default prompt from the manifest `name` and `icons`.
- With `description` and `screenshots`, Chrome on Android shows a bigger, app-store-like dialog instead of a small "Add to home screen" info bar.
- **`beforeinstallprompt`** fires when the app is installable:
  1. Call `e.preventDefault()`.
  2. Save the event.
  3. Show our own Install button.
  4. On click, call `deferredPrompt.prompt()`. The user still confirms in the browser's own UI.
- `userChoice` resolves to the user's decision (accepted or dismissed). The saved event is single-use, so drop it after `prompt()`.
- The event does **not** fire if:
  - the app is already installed
  - the install criteria fail
  - the device can't install (e.g. kiosk mode)
- Prompt at an engaged moment, e.g. after the owner's first saved pitch, not on first load.

## iOS and iPadOS
- There is no `beforeinstallprompt` on iOS (this is the page's "Fallback" section). Show **instructions**: Share button → **Add to Home Screen**.
- [U: verify on a current device] Since iOS 16.4, Add to Home Screen works from Safari and other iOS browsers' share menus. In-app browsers (Mail, LinkedIn, Gmail) can't install, so tell the owner to "Open in Safari" first.
- Detect "already installed" with `matchMedia('(display-mode: standalone)')` or `navigator.standalone` (iOS) and hide the hint.
- Web push on iOS works **only for a Home-Screen-installed** web app (iOS 16.4+) [U]. That is one reason the owner's alerts use email digests.
