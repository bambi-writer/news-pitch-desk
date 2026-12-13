# Public demo page (`/demo`)

Added 2026-12-13 at the owner's request, so a visitor (the owner's professor) can click through the app without an account.

**What it is.** `https://news-pitch-desk.netlify.app/demo/` shows the real **Today**, **Story** and **Draft pitch** screens, fed only by made-up data bundled into the page. Every demo screen carries the banner "Demo with made-up data. Nothing here is real or sent." Links: **See a demo** on the Log in screen, the Guide (`/guide/`) and How it works.

**How it stays safe** [V: unit + e2e tests listed below]
- It is a separate static page (`public/demo/index.html`) that loads its own bundle, `public/demo.js` (built from `src/demo/main.js`). It never loads `/app.js`, so it contains **no sign-in code, no Supabase client and no real API client**.
- The screens get an in-memory stand-in for the API (`src/demo/api.js`) that answers from `src/demo/data.js` and refuses every other path. The page also switches off `fetch` and `XMLHttpRequest`. Result: **zero `/api/*` calls, zero Supabase calls, no Blobs, no AI spend**.
- All people, outlets, places and stories are invented and marked "(fictional)"; links go only to `example.com`; drafts are signed by the made-up persona "Maria". No tragedy stories (the app's own sensitivity filter is run over them in a test).
- Nothing is sent. "Open in my email" opens the visitor's own mail app with no recipient, the same as in the real app.
- **CSP unchanged** (same single Supabase host, no new hosts, no inline script). `netlify.toml` gains one redirect, `/demo/*` → `/demo/index.html` (200), above the SPA fallback, so deep links stay in the demo. The service worker is unchanged: `/demo.js` is not cached, the demo page is a normal network-first navigation.
- The app's router hands `/demo` links to the browser (full page load), so the signed-in app never renders the demo route.

**Files.** `src/demo/{main,api,data,paths}.js`, `public/demo/index.html`, `scripts/bundle.mjs` (builds `public/demo.js`, git-ignored like `app.js`), `src/router.js`, `src/auth/screens.js` (one link on Log in, no logic change), `src/content/how-it-works.md`, `public/guide/index.html`, `src/styles/pages.css`, `netlify.toml`, `tests/e2e/helpers/devserver.mjs` (mirrors the new redirect).

**Tests.** `tests/unit/pwa/demo-page.test.mjs` (bundle has no auth/Supabase/API client imports; demo API never uses the network; data is fictional and passes the sensitivity filter; HTML is CSP-clean; redirect order; CSP literal unchanged; links). `tests/e2e/demo.e2e.test.mjs` (signed out on iPhone 15, Pixel 7 dark and desktop: Today → Story → Draft pitch, banner on every screen, zero `/api` and zero Supabase requests, only the demo's own static files, no CSP violations, no console errors, nothing stored, axe WCAG 2.2 AA, no sideways scroll; Log in → See a demo).

**[U]** Netlify's real redirect order for `/demo/*` vs. the SPA fallback is checked locally only (stand-in dev server). After the deploy: open `/demo/stories/demo-ports` directly; it must show the Port of Bayview story with the demo banner, not the Log in screen.
