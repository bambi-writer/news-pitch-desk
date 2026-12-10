---
name: pwa-install-and-push
description: "PWA installability on iPhone and Android, service worker and caching policy, optional web push. Use for manifest, service worker, install UX and push work."
user-invocable: false
---

# PWA install and push

- **Manifest:** `name: "News Pitch Desk"`, `short_name: "Pitch Desk"`, 192 and 512 px icons (plus maskable), `start_url`, `display: standalone`, theme/background colours, `prefer_related_applications: false`. HTTPS required. A service worker is not required for installability [V].
- **iPhone (iOS 16.4+):** install via Share → Add to Home Screen (Safari, Chrome, Edge, Firefox, Orion); no `beforeinstallprompt`, so show an install hint; detect in-app browsers (e.g. opened from email) and suggest opening in Safari.
- **Android:** Chrome (with Google services) and Samsung Internet create WebAPKs; others add shortcuts [V]. Use `beforeinstallprompt` for an install button.
- **Service worker policy:** cache the app shell only; **never cache `/api/*`** or authenticated data; network-first for HTML; versioned cache names; skipWaiting with an update toast. A malicious SW persists on devices, so its file is outside the agent path allow-list.
- **Push is optional and off by default** (email digests are primary). If enabled: permission only after a user gesture; VAPID keys server-side; subscription endpoints are secret (store in Blobs); handle `pushsubscriptionchange` and 410 cleanup; iOS requires Home Screen install **[U]**. Mirror everything in the in-app inbox.
- Capacitor is not needed for v1 (doc 04).
