# MDN: Making PWAs installable

Source (retrieved 2026-12-10): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

- **Every page must link the manifest:** `<link rel="manifest" href="/manifest.webmanifest">`.
- **Required manifest members (Chromium browsers: Chrome, Samsung Internet, Edge):**
  - `name` or `short_name`
  - `icons` with **a 192px and a 512px** icon
  - `start_url`
  - `display` and/or `display_override`
  - `prefer_related_applications` must be `false` or absent
- **HTTPS is required** (or `localhost`/`127.0.0.1` for development). This is stricter than "secure context": `file://` does not count.
- A service worker is **not** an installability requirement. Many PWAs use one for offline support, and we do (a small shell cache).
- Once installed, the PWA gets an app icon and launches standalone, outside the browser UI.

## Our manifest decisions
- `name`: "News Pitch Desk"; `short_name`: "Pitch Desk"
- `start_url`: "/?source=pwa"; `scope`: "/"; `display`: "standalone"
- Icons:
  - 192 and 512 PNGs
  - a 512 `maskable` PNG for Android
  - an `apple-touch-icon` link at 180×180 for iOS
- `description` and `screenshots` enable Chrome on Android's richer install dialog (see the web.dev note).
