---
name: cost-control
description: "Keeping AI and hosting costs near zero: model choice, token caps, spend caps, free-tier limits. Use when choosing models, adding API calls or reviewing usage."
user-invocable: false
---

# Cost control

- **Owner has no AI budget.** Target: a few dollars per month.
- Haiku 5.5 for high-volume scoring (≈ 1,500 short prompts/day ≈ well under $0.10/day); Sonnet 5.5 only for on-demand pitch drafts (~$0.02-0.04 each), the weekly Wrap-up (~$0.05) and console chat; Opus only with owner approval.
- Always set `max_tokens`; trim history; cache stable prompt prefixes; batch scoring; consider the Batch API (50% off) for non-urgent work.
- One **shared daily AI budget** (~$0.35 per ET day, across all sessions, not per login) + **pitch-draft cap** (default 10/day), counters in Blobs, limits as constants in `netlify/functions/_lib`, never `config/*.json` (owner, 2026-12-13); console chats default to `sonnet`; Anthropic **hard spend cap $10/month** (owner, 2026-12-13), set in Claude Console → Spending → Spend limits **[V]** (docs/how-to-set-anthropic-spend-cap.md). At the cap the API returns **HTTP 400 `invalid_request_error`** "You have reached your specified API usage limits" (not 429, no `retry-after`): never retry; show "AI paused: monthly limit reached".
- **Free tiers:** Netlify Free (usage credits, 2 rate-limit rules); GDELT free; FRED free key; Resend 3,000/month; OpenAlex $1/day.
- Building the app with these agents in Claude Code does not spend the app's API budget; console chats in the deployed app do.
- Report estimated monthly cost whenever a change adds API calls.
