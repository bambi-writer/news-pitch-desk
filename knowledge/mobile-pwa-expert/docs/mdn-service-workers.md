# MDN: Using Service Workers

Source (retrieved 2026-12-10): https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers

- Service workers run only over **HTTPS**.
- Register with `navigator.serviceWorker.register("/sw.js", { scope: "/" })`. The scope is limited to the script's folder and below, which is why `sw.js` sits at the site root.
- Lifecycle: **install → (waiting) → activate → controls pages**.
  - The `install` event is where you pre-cache the shell: `event.waitUntil(caches.open(v).then(c => c.addAll([...])))`.
  - The first service worker activates immediately, but **already-open pages stay uncontrolled until reloaded**.
  - A new version installs alongside the old one and **waits** until no page uses the old version. `self.skipWaiting()` and `clients.claim()` change this, so use them with care.
  - The `activate` event is where you delete old caches.
- The `fetch` event, with `event.respondWith(...)`, lets you serve from the cache, the network, or both.

## Our caching policy (security-reviewed: doc 07)
- **Cache-first:** the versioned static shell only (HTML shell, CSS, JS, icons).
- **Network-only, never cached:**
  - `/api/*` (stories, faculty, reporters, the console)
  - any response with `Cache-Control: no-store`
  - anything not GET
- Faculty and reporter data must never sit in Cache Storage on a lost phone.
- Navigation requests: network-first, falling back to the cached shell with an "offline" banner.
- Bump `CACHE_VERSION` on every deploy and delete old caches on `activate`.
- Netlify serves `sw.js` with `Cache-Control: no-cache` so updates are picked up.
