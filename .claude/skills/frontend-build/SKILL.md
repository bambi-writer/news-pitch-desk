---
name: frontend-build
description: "Front-end implementation conventions: HTML/CSS/TypeScript, responsive layout, data fetching, streaming chat UI. Use when writing or reviewing front-end code."
user-invocable: false
---

# Front-end build

- **Stack [R]:** Vite + TypeScript, minimal dependencies; no framework lock-in that blocks a later Capacitor wrap. Relative asset paths; standard `fetch`.
- Structure: `src/pages/*`, `src/components/*`, `src/styles/tokens.css`, `src/lib/api.ts` (one fetch wrapper adding `Authorization: Bearer <access token>` taken from the supabase-js session (no cookies, no CSRF token; the session lives in supabase-js localStorage under the strict CSP, so render model/news text with `textContent` only), handling 401 → login (403 → "no access yet"), 409 → "already in progress"/stale, 429 → retry message, and the AI-cap error → "AI paused: monthly limit reached" with no retry).
- **No secrets, no third-party API calls from the browser**: the browser only talks to `/api/*`.
- Mobile-first responsive layout; safe-area insets; works in a normal browser tab without install.
- Streaming chat: read SSE from `/api/console/chat`, append text incrementally, handle abort and error events.
- Background jobs: POST returns a job id → poll `/api/jobs/:id` with backoff.
- Render untrusted text (headlines, bylines, model output) as text, never as HTML; render markdown with a sanitiser if needed.
- Keep bundles small; lazy-load the Agent Console.
- Follow `apple-hig-ux`, `liquid-glass-visual-design` and `accessibility-wcag`.
