# News Pitch Desk: research docs (context for the agent team)

**What we're building:** a mobile-first, installable web app (PWA) on Netlify for a college of business's Director of Media Relations. It watches breaking business news on the owner's beats (supply chain, ports, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, banking), spots stories worth newsjacking, **matches experts from the uploaded FAU faculty list**, **suggests the reporters actually covering the story, including ones the owner has never loaded**, drafts a pitch on demand, and **emails a morning and afternoon digest** to the owner's university inbox. A sign-in-gated **Agent Console** (Supabase Auth, `super_admin` only, doc 11) lets the owner chat with the project's agents and approve agent-proposed changes that commit to GitHub and redeploy.

> The project began as a podcast booking app (repo `podcast-booking`), pivoted on 2026-12-10, and the repo was renamed **`bambi-writer/news-pitch-desk`**. The original research is in [`archive/`](archive/README.md).

Each claim is tagged **[V]** verified in primary docs, **[V2]** reputable secondary source, **[R]** recommendation, or **[U]** unverified.

## Index

| # | Doc | Answers |
|---|---|---|
| 01 | [Use case: News Pitch Desk](01-use-case-newsjacking.md) | The job, screens, pipeline, scoring, alerts, data model, costs, ethics |
| 02 | [News data: GDELT](02-news-data-gdelt.md) | Why GDELT (free, no key), parameters, **rate limits**, beat config, spike detection |
| 03 | [Experts and reporters](03-experts-and-reporters.md) | FAU faculty upload (+ OpenAlex enrichment); national outlet list; reporter discovery from bylines; relationship tracker; privacy |
| 04 | [PWA installability and push](04-pwa-installability.md) | Install on iPhone/Android, optional web push, service worker policy, when Capacitor is needed |
| 05 | [Netlify architecture](05-netlify-architecture.md) | Functions inventory, limits table, Blobs stores, env vars, Claude API usage |
| 06 | [Agent Console design](06-agent-console.md) | Listing `.claude/agents`, chat, `propose_change`, owner approves the diff → commit to `main` → Netlify redeploy; runtime newsroom prompts |
| 07 | [Security](07-agent-console-security.md) | Supabase sign-in with step-up (fresh code or sign-in) before Approve (doc 11), one-repo token, path allow-list, no browser secrets, rate limits, prompt injection from news |
| 08 | [Long-running jobs](08-long-running-jobs.md) | Scheduled (30 s) → background (15 min) ingest; polling; idempotency |
| 09 | [Testing and accessibility](09-testing-accessibility.md) | ADA Title II / WCAG baseline, fixtures instead of live APIs, a11y checks |
| — | [Expert roster (agent team)](expert-roster.md) | The 13 agents that design, build, test, deploy and run the console; shared skills matrix; architecture decision check |
| — | [Agent brains](agent-brains.md) | Each agent's first name, model (opus / sonnet / haiku) and why, personality, and knowledge folder |
| 11 | [Accounts and sign-in: Supabase Auth](11-supabase-auth.md) | Sign-up, password and Google login, forgot password, `profiles` roles + RLS, every-request token check, step-up before Approve, sessions, env vars, failure modes |
| 10 | [Sources and open questions](10-sources-and-open-questions.md) | URLs, discrepancies, unverified claims, owner decisions, open questions |
| — | [Test plan: Approve security](test-plans/console-approve-security.md) | Tests the build must pass before the Agent Console goes live (stale commits, double clicks, allow-list, kill switch, AI spend cap) |
| — | [Public demo page](demo-page.md) | The no-login `/demo` page with made-up data: what it shows, why it cannot reach real data or spend AI budget, tests |
| — | [Status](status.md) | What's done, in progress, blocked, and waiting on the owner |
| — | [Build notes v1](build-notes-v1.md) | How the v1 build differs from the design, the credit budget, and open owner questions |
| — | [Screens v1](screens-v1.md) | Screen-by-screen spec for the app |
| — | [Security rules and environment variables](security-rules-and-env-vars.md) | How strangers are kept out and credits protected; what each env var is for; incident checklist |
| — | [PWA install checklist](pwa-install-checklist.md) | What makes the app installable on iPhone and Android; the most common mistake |
| — | [Set the Anthropic spend cap](how-to-set-anthropic-spend-cap.md) | Owner steps for the $10/month limit and the API key |

## Headline findings

1. **Keys needed:** Claude (Anthropic API key), Resend (free email key), FRED (free key), GitHub (fine-grained token, this repo only); optional OpenAlex key and VAPID push keys; Supabase project URL + publishable key (not secrets) for sign-in, and never the Supabase secret key (doc 11). **GDELT needs no key.** All secrets live in Netlify env vars and are used only inside Functions.
2. **News source: GDELT DOC 2.0**, which is free and near-real-time with coverage-volume timelines for spike detection. **NewsAPI.org's free plan is unusable** (24 h delay, dev-only terms).
3. **GDELT's rate limit (~1 request/5 s, enforced unpredictably) drives the design:** ≤ 5 requests per 30-minute run (two beat-group queries, one national-outlets query, two volume checks), backoff on 429, and a "feed delayed" UI state.
4. **Reporters are discovered, not just loaded:** GDELT has no bylines, so the app reads bylines from the pages of high-scoring stories and builds a reporter file that grows with every story. It stores no emails or phone numbers.
5. **Experts come from the owner's upload** of the FAU college faculty directory (CSV/Excel), stored behind the login, not in the repo. OpenAlex can add research topics. The owner flips **Media-ready** before anyone is pitched.
6. **Costs stay at a few dollars a month:** Haiku 5.5 for scoring, Sonnet 5.5 only when the owner clicks "Draft pitch".
7. **Netlify limits:** scheduled 30 s, sync 60 s, **background 15 min**. Ingest runs as scheduled trigger → background job → Blobs.
8. **Alerts are two email digests a day, every day** (about 7:30 am and 2:30 pm ET) to the owner's university email, plus a **Sunday Wrap-up** (~5 pm ET) that recaps the weekend's angles and gives **push-aheads**: ways to still move forward on the ones that were missed, sent via Resend's free plan (3,000/month), plus an in-app inbox. Instant breaking-news emails and phone push are optional and off by default. Sensitivity filter so tragedies are never newsjacked.
9. **Accessibility is a legal baseline:** ADA Title II → WCAG 2.1 AA, compliance date April 26, 2027 for large entities; build to WCAG 2.2 AA.

## Suggested build order

1. Scaffold + Netlify site + PWA shell + CI (unit + axe).
2. Supabase project + Google client + migration + auth helper (`supabase/migrations/`, `_lib/supabase-auth.mts`, sign-in screens, `/no-access`; owner promotes themself to `super_admin` by SQL; doc 11).
3. Beats config + GDELT ingest job with fixtures, then live; Today list.
4. Haiku scoring + clustering + spike detection.
5. Faculty CSV/Excel upload + Media-ready curation; expert matching; optional OpenAlex enrichment.
6. Byline extraction + reporter file + suggestions (*New* / *Cultivating*).
7. Pitch drafting (Sonnet) + copy-to-clipboard.
8. Morning + afternoon email digests + inbox; Sunday Wrap-up with push-aheads; optional instant email / push.
9. Agent Console → proposals → owner approves → commit to `main` → production deploy. (The 13 agents and 22 skills already exist in `.claude/`; see the root `CLAUDE.md`.)
