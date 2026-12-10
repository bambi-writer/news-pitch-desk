# Podcast Booking: research docs (context for the agent team)

**What we're building:** a mobile-first, installable web app (PWA) on Netlify where faculty, staff, alumni and external partners request a recording slot for **Office Hours with Dean Gropper** or **Matters of Business**, propose times, suggest topics and questions, and receive a **draft script preview** once the theme is set. A password-gated **Agent Console** lets the team chat with the project's agents and approve agent-proposed changes that commit to GitHub and redeploy.

Research date 2026-12-10. Each claim is tagged **[V]** verified in official docs, **[R]** our recommendation, or **[U]** unverified. Read the tags before building on a claim.

## Index

| # | Doc | Answers |
|---|---|---|
| 01 | [Use case and booking workflow](01-use-case-booking-workflow.md) | The back-and-forth problem, target flow and states, API field mapping, data model, room problem, script pipeline |
| 02 | [Calendly API](02-calendly-api.md) | Do we need a key, PAT vs OAuth, booking endpoint, **rate limits by plan**, webhooks, gotchas |
| 03 | [Google Forms API](03-google-forms-api.md) | Auth, scopes, quotas, watches, why we likely skip it |
| 04 | [PWA installability](04-pwa-installability.md) | What makes it installable on iPhone/Android; service worker policy; when Capacitor is needed |
| 05 | [Netlify architecture](05-netlify-architecture.md) | Static site + Functions, limits table, Blobs, env vars, Claude API usage |
| 06 | [Agent Console design](06-agent-console.md) | Listing `.claude/agents`, chat, `propose_change` tool, approve → GitHub commit → redeploy |
| 07 | [Agent Console security](07-agent-console-security.md) | Password gate, one-repo fine-grained token, path allow-list, no browser secrets, rate limits, injection |
| 08 | [Long-running jobs](08-long-running-jobs.md) | 60 s / 15 min limits, background-job + polling pattern, streaming |
| 09 | [Testing and accessibility](09-testing-accessibility.md) | ADA Title II / WCAG baseline, test pyramid, device matrix, a11y checks |
| 10 | [Sources and open questions](10-sources-and-open-questions.md) | URLs read, discrepancies, unverified claims, questions for the owner |

## Headline findings

1. **API keys.** Calendly's REST API needs a **personal access token** (server-side only); its embed needs none. Google Forms uses **OAuth, not an API key**. Claude needs an **Anthropic API key**; GitHub commits need a **fine-grained PAT** limited to this repo. All live in Netlify env vars, used only inside Functions.
2. **Calendly can book directly.** `POST /invitees` creates the booking and Calendly sends the usual emails/invites. It returns cancel and reschedule URLs. But there's **no reschedule endpoint** and no multi-candidate-time feature found, so candidate times live in our own store.
3. **Plan matters.** Booking via API is capped at **5/day on Free** and **100/day on paid non-Enterprise** (10/min, 50/hr). Confirm the college's plan first.
4. **Skip Google Forms for v1.** Build intake into the PWA; Forms' API creates/reads forms but we found no way to submit responses, and iframes hurt accessibility.
5. **PWA is enough; no Capacitor for v1.** Installability needs a manifest (name, 192+512 icons, start_url, display), HTTPS; iOS ≥16.4 installs from the Share menu and has **no install prompt event**. Capacitor only if a store listing or native APIs are required.
6. **Netlify limits shape everything:** sync 60 s, streaming 60 s/20 MB, scheduled 30 s, **background 15 min** (202, no response, retried). Script generation and agent tasks run as **background jobs + Blobs + polling**; chat streams.
7. **Agent Console safety rests on a human click**, a one-repo Contents-write token, a **server-side path allow-list** that excludes functions/workflows/config/agent prompts/service worker, and committing the *stored* proposal, not browser-sent content.
8. **Accessibility is a legal baseline**: ADA Title II requires **WCAG 2.1 AA**; DOJ moved the compliance date for large entities to **April 26, 2027**. Build to WCAG 2.2 AA from day one.

## Suggested build order

1. Repo scaffold, Netlify site, PWA shell (manifest, SW, icons), CI with unit + axe.
2. Calendly read path (event types, available times) + intake form + request store.
3. Producer confirm → `POST /invitees` → webhook sync.
4. Script generation background job + review + share link.
5. Agent definitions in `.claude/agents/`, then Agent Console (login → list → chat).
6. Proposals → approve → GitHub commit → redeploy, with the full test suite from doc 09.

Blocking questions are in [doc 10](10-sources-and-open-questions.md#4-open-questions-for-the-owner-media-relations).
