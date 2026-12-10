# 04 · PWA installability (iPhone and Android) and when you need Capacitor

Evidence legend: **[V]** verified (MDN / Capacitor docs, 2026-12-10), **[R]** recommendation, **[U]** unverified.

## 1. What makes a PWA installable

Per MDN "Making PWAs installable" **[V]**:

**Required by Chromium browsers (Chrome, Samsung Internet, Edge):** a web app manifest linked from **every page** (`<link rel="manifest" href="/manifest.webmanifest">`) with:
- `name` or `short_name`
- `icons` including a **192 px and a 512 px** icon
- `start_url`
- `display` and/or `display_override`
- `prefer_related_applications` absent or `false`

**Plus:** served over **HTTPS** (or `localhost`/`127.0.0.1`).

**A service worker is *not* required for installability** per MDN (it is "not a requirement… many PWAs use service workers to provide an offline experience"). We still ship one for the offline shell **[R]**. Older guidance said Chrome required one; follow MDN but test in current Chrome.

### Minimal manifest **[R]**

```json
{
  "name": "News Pitch Desk",
  "short_name": "Pitch Desk",
  "description": "Breaking business news matched to faculty experts, reporters and draft pitches.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#0b2e5f",
  "icons": [
    { "src": "/icons/192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": []
}
```

`description` and `screenshots` enrich the Android install prompt (Android only) **[V]**.

## 2. Platform differences

| | Android | iPhone / iPad |
|---|---|---|
| Install trigger | Browser promotes install when criteria are met; app can capture `beforeinstallprompt` and show its own button | **No `beforeinstallprompt`** **[V]**; user must use Share → Add to Home Screen (steps are standard iOS behavior **[U]**: confirm wording on current iOS) |
| Real "app" install (WebAPK) | Only **Chrome with Google Mobile Services** and **Samsung Internet** create WebAPKs **[V]**. Firefox, Edge, Opera, and Chrome without GMS add a browser-badged shortcut. | n/a |
| Which browsers can install | Above | iOS **16.4+**: Safari, Chrome, Edge, Firefox, Orion via Share menu. **iOS ≤16.3: Safari only.** **[V]** |
| Manifest honored | Fully | Partially; also supply an `apple-touch-icon` and `apple-mobile-web-app-*` meta tags **[U]** (common practice; verify on device) |
| Push notifications | Yes (Push API; service worker required) | Push API is supported from **iOS 16.4** **[V]** (MDN compat table); MDN's footnote (not read) and common documentation say it works for **installed home-screen apps** **[U]** |

Practical consequences **[R]**:
- Build an **install help sheet** that detects iOS (no install event) and shows manual steps; on Android use `beforeinstallprompt`.
- The owner will likely open the app from an iPhone. Show an "Open in Safari to install" hint if it is opened inside an email app's in-app browser. Everything except push must work in a normal browser tab.
- **Alerts arrive mainly as email digests** (doc 01 §6), which work on any device without installing. Web push is an **optional** extra, off by default (§2a).

## 2a. Optional push alerts (web push) for breaking-news opportunities

- The Push API needs an **active service worker**; the page subscribes with `PushManager.subscribe()`, and the resulting `PushSubscription` holds an endpoint and encryption keys. Incoming messages fire the worker's `push` event, which shows a notification with `showNotification()`. **[V]** (MDN Push API)
- **The subscription endpoint is a capability URL and must be kept secret**; anyone with it can push to the device. MDN also warns to protect subscription endpoints against **CSRF**. **[V]** Store subscriptions server-side in Blobs (`push` store), never in the repo or logs.
- Support: Chrome/Edge/Firefox/Samsung on Android; **Safari on iOS from 16.4** (MDN compat table) **[V]**. iOS web push is commonly documented as working only for **Home-Screen-installed** web apps **[U]** (MDN footnote not read). The app therefore shows an "Install to get alerts" step on iPhone.
- Sending from Netlify: servers sign pushes with **VAPID** keys, typically via the `web-push` npm library **[U]**: not researched here. Keys go in env vars `VAPID_PUBLIC_KEY` (may be exposed to the client), `VAPID_PRIVATE_KEY` (Functions scope, secret), `VAPID_SUBJECT`.
- Ask for notification permission **only after a user gesture** on an explicit "Turn on alerts" button, with a sentence explaining what will be sent and how often **[R]**. Handle `pushsubscriptionchange` to resubscribe **[V event exists]**.
- Always mirror alerts in an **in-app inbox**, so nothing is lost if push fails or is denied **[R]**.

## 3. Service worker policy **[R]**

- **Precache the app shell only** (HTML shell, JS, CSS, icons, an offline page).
- **Never cache** `/api/*` responses, reporter notes, pitches or the agent console.
- Network-first for navigations with an offline fallback page; stale-while-revalidate for static assets.
- Netlify headers: `sw.js` and `manifest.webmanifest` with `Cache-Control: no-cache`, so redeploys (including those triggered by approved agent commits) reach users quickly.
- Show an in-app **"Update available, reload"** prompt rather than silently `skipWaiting()` mid-form, to avoid wiping a half-filled intake.
- Exclude `/console` (the agent console) from the service worker entirely.

```toml
# netlify.toml (excerpt) [R]
[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
[[headers]]
  for = "/manifest.webmanifest"
  [headers.values]
    Cache-Control = "no-cache"
    Content-Type = "application/manifest+json"
```

## 4. When Capacitor (native wrapper) becomes necessary

Capacitor is "a cross-platform native runtime" that wraps a web app in a native iOS/Android shell, with a plugin API in Swift/Java and JavaScript. It keeps the app web-first while allowing native SDK access. **[V]** (capacitorjs.com/docs)

You would need it, or another packaging route, if **[R]**:

| Trigger | Why a PWA isn't enough |
|---|---|
| Must be **listed in the Apple App Store / Google Play** | A home-screen PWA isn't a store listing. (MDN notes PWABuilder can package a PWA for Google Play, Microsoft Store, Meta Quest and the iOS App Store, an alternative to Capacitor for store presence. **[V]**) |
| Need **native device APIs** the browser lacks or restricts (deeper calendar write access, contacts, biometrics, background tasks) | Capacitor plugins expose them |
| Need **guaranteed, rich push** on iOS beyond what installed-PWA web push allows | Secondary sources claim native push is more reliable; the evidence is vendor blogs **[U]** |
| University mandates MDM distribution via an app store | Native package required |

Cautions **[U]**: Apple may reject apps that are merely a wrapped website; its review guideline text was **not fetched** here, and a forum thread suggests it's a real risk. Wrapping adds Xcode/Android Studio toolchains, store accounts, review cycles, and a separate release process that bypasses our Netlify redeploy flow.

**Decision for v1 [R]: PWA only.** Nothing in the use case (news feed, expert/reporter lists, pitch drafts, email digests, optional push, an admin console) needs native APIs or a store listing. Because Capacitor "can be dropped into any existing modern JavaScript project", the PWA keeps that door open if requirements change. Keep the code free of assumptions that block it (no reliance on service-worker-only routing for core data, relative asset paths, standard `fetch`).

## 5. Checklist for the build team

- [ ] Manifest valid; 192 + 512 + maskable icons; linked on every page
- [ ] HTTPS on Netlify (automatic on `*.netlify.app` and custom domains)
- [ ] Service worker registered; offline page; `/api` and `/console` excluded
- [ ] Install button (Android) and iOS instruction sheet; in-app-browser hint
- [ ] `theme-color`, `viewport-fit=cover` + safe-area insets for standalone iOS
- [ ] In-app **back** control (standalone mode has no browser back button)
- [ ] Tested on: iPhone Safari (iOS ≥16.4), iPhone Chrome, Android Chrome (installs WebAPK), Samsung Internet
