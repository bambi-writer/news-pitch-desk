# Netlify credits on the Free plan (for Flint, shared with Onyx)

Source (retrieved 2026-12-12): https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/

- The **Free plan gives 300 credits a month, as a hard limit.** When credits run out, **every project on the team is paused** and visitors see "Site not available" until the next cycle. Free can't buy more credits; Personal and Pro can.
- Monthly credits don't roll over on Free.
- Credit costs:

  | Usage | Credits |
  |---|---|
  | Production deploy | **15 each** |
  | Deploy Previews and branch deploys | 0 |
  | Compute (functions) | 10 per GB-hour |
  | Bandwidth | 20 per GB |
  | Web requests | 2 per 10,000 |
  | Netlify AI inference | 180 per USD (we call Claude directly, so none) |
  | Forms | free |

## For News Pitch Desk (rough budget, [U] until measured)
- **Deploys are the big cost.** 300 credits pays for 20 production deploys a month *if nothing else were used*. Every console **Approve** triggers a production deploy, so batch small changes. Aim for **≤8 Approves a month**, which uses 120 credits.
- **Compute:** a half-hourly tick (1,440 runs a month) plus ingest and scoring background runs. At 1 GB memory and an average of ~3 s, that is about 1.2 GB-hours, or about **12 credits** [U: confirm memory size and durations in the usage page].
- Bandwidth and requests for one user are tiny: well under 10 credits.
- Check **Team → Usage** weekly. If the forecast passes ~250 credits, pause non-urgent Approves.
