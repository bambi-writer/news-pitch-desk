# What makes News Pitch Desk installable (iPhone and Android)

**Question (class assignment):** What exactly makes the app installable on an iPhone and on an Android phone? Give the checklist and the one mistake people make most often.

**Answered by:** Pearl (mobile-pwa-expert), 2026-12-13. Sources: [doc 04](04-pwa-installability.md), the `pwa-install-and-push` skill, and `knowledge/mobile-pwa-expert/`. Not yet tested on a device; items marked **[U]** need a real-phone check.

**Owner context (2026-12-13):** the owner's main phone is an **iPhone**, so the iPhone path is polished first. **No borrowed test phones are available.** Testing uses the owner's own iPhone for a one-time manual check, plus automated browser emulation (WebKit for iPhone, Chromium for Android). Real-Android behaviour stays **[U]** until someone tests it on a device.

---

## 1. Android (Chrome)

- [ ] Served over HTTPS (Netlify does this automatically) **[V]**
- [ ] Every page links the manifest: `<link rel="manifest" href="/manifest.webmanifest">` **[V]**
- [ ] Manifest has `name` "News Pitch Desk" and `short_name` "Pitch Desk" **[V]**
- [ ] Icons: 192×192 and 512×512 PNG, plus a 512 maskable icon (the maskable one is our choice) **[V]**
- [ ] `start_url` `/?source=pwa`, `scope` `/`, and a stable `id` `/` **[V]**
- [ ] `display: standalone` (`minimal-ui` also qualifies) **[V]**
- [ ] `prefer_related_applications` is false or absent **[V]**
- [ ] Optional: `description` and `screenshots`, for the richer install dialog **[V]**
- A service worker is not required for installability according to MDN. Older Chrome guidance said otherwise, so confirm on current Chrome **[U]**. We ship one anyway, for the offline page.

**How the owner installs:**
- Chrome (with Google services) or Samsung Internet shows an Install prompt, or the menu offers "Install app".
- The app also shows its own **Install News Pitch Desk** button once Chrome fires `beforeinstallprompt`.
- Firefox, Edge and Opera add a shortcut rather than a full app install.

## 2. iPhone (Safari)

- [ ] **No install prompt on iOS.** The owner taps **Share → Add to Home Screen**, and the app shows a how-to hint. The current menu wording is **[U]**.
- [ ] On iOS 16.4 and later, Safari, Chrome, Edge, Firefox and Orion can all add to the Home Screen. On 16.3 and earlier, only Safari can. **[V]**
- [ ] A 180×180 `apple-touch-icon`. Without it the iPhone shows a plain letter, and if both are present it wins over the manifest icons. **[V]**
- [ ] `theme-color`, `viewport-fit=cover` and safe-area padding, so content clears the notch **[R]**
- [ ] `apple-mobile-web-app-*` meta tags as a precaution **[U]**
- [ ] `display: standalone` is honoured, so the app needs its own Back control **[V]**/**[R]**

**Limits on iPhone:**
- There is no `beforeinstallprompt` event.
- Web push works only after Home Screen install on iOS 16.4 and later, and only from a tap. Push is off by default.
- iOS may evict stored data. This matters little, because only the app shell is cached and no data is stored on the phone.

**In-app browsers:** Gmail, Outlook, LinkedIn and other email apps open links in their own built-in browser, which can't install. The app shows "Open this page in Safari to install it." Whether Gmail, Outlook and Apple Mail can be detected is **[U]**.

## 3. Checklist for both, tied to our files

- [ ] `public/manifest.webmanifest`: the fields above
- [ ] `public/icons/`: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` and a 180×180 `apple-touch-icon`, using one naming scheme across the manifest, the service worker and doc 04
- [ ] `index.html` head: the manifest link, `apple-touch-icon`, `theme-color`, `viewport-fit=cover`, and the iOS meta tags
- [ ] `public/sw.js` (on the agent deny list):
  - registered at the root, and caches only the app shell in a versioned cache
  - never caches `/api/*`, `/.netlify/*`, pitches, notes or `/console`
  - handles GET requests only, network-first for pages with `offline.html` as the fallback
  - deletes old caches, and shows an "Update available, reload" prompt
- [ ] `public/offline.html`: a plain page with no data in it
- [ ] `netlify.toml` headers:
  - `/sw.js`: `Cache-Control: no-cache`
  - `/manifest.webmanifest`: `Cache-Control: no-cache` and `Content-Type: application/manifest+json`
- [ ] **Login wall gates data, not the app shell.** The manifest, icons, `sw.js` and `offline.html` load without login. The login is enforced on `/api/*` and on data screens. Don't put Netlify-level password protection on the whole site.
- [ ] The install hint is hidden when already installed, detected with `display-mode: standalone` or `navigator.standalone`.

## 4. The most common mistake

**Install files hidden behind the login, or a missing or incomplete manifest, such as no 512px icon.** The browser silently never offers Install, and nothing says why.

**How we avoid it:**
- The install files are public static files with no secrets in them.
- Unit tests check the manifest fields.
- The app is tested on a real iPhone.
- iPhone users get a hint, not a button.

**Runner-up mistakes:**
- Expecting an install button on iPhone.
- Installing from an email app's built-in browser.
- Caching `/api/*` or old HTML in the service worker. Our cache policy blocks this.

## 5. How it gets verified

- **Automated:** the manifest, install-hint and cache-policy unit tests; Chrome DevTools → Application → Manifest with no errors; Lighthouse's installable check; Playwright on the WebKit iPhone and Chromium Pixel profiles.
- **Owner's iPhone, a one-time manual check:**
  - Add to Home Screen, and confirm the right name and icon.
  - Confirm it opens full-screen with no notch overlap.
  - In airplane mode, the offline page appears.
  - A digest-email link shows the "Open in Safari" hint.
- **Logged out:** the manifest, `sw.js`, icons and `offline.html` return 200, and `/api/*` returns 401.
- **After using the app:** Cache Storage holds no `/api/*` or console entries.
- **Android device test:** none available, so it stays **[U]**.
