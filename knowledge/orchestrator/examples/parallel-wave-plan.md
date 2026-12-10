# Example 3: Wave plan for "build the Today screen" (parallel where independent)

| Wave | Runs in parallel | Depends on | Output |
|---|---|---|---|
| 1 | **ux-designer-apple-hig** (flows, states, microcopy) · **media-relations-strategist** (card fields, score display, sensitivity wording) · **software-architect** (`/api/stories` contract) | — | Wireframe, states table, API contract |
| 2 | **ui-designer-apple-liquid-glass** (tokens, card + tab bar styles) · **api-integration-expert** (stories pipeline to Blobs) | Wave 1 | CSS tokens, function code |
| 3 | **mobile-pwa-expert** (front end, service worker cache rules) · **netlify-engineer** (routes, headers) | Wave 2 | Working screen on a deploy preview |
| 4 | **security-expert** (CSP, `textContent` rendering, cache rules) · **qa-engineer** (Playwright + axe on iPhone/Pixel profiles) | Wave 3 | Pass/fail reports |
| 5 | **owner** | Wave 4 passes | Approve → `main` |

Rules applied:
- Only true dependencies wait.
- Every brief is self-contained.
- Experts return handoff notes to the orchestrator, never to each other.
- The orchestrator updates `docs/status.md` after each wave in plain language.
