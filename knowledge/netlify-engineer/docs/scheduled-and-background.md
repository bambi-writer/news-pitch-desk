# Scheduled and background functions

Sources (retrieved 2026-12-10):
- Scheduled Functions: https://docs.netlify.com/build/functions/scheduled-functions/
- Background Functions overview: https://docs.netlify.com/build/functions/background-functions/

## Scheduled functions
- They are available on all plans.
- Cron expressions are evaluated in **UTC**. RFC extensions such as `@hourly` and `@daily` are supported, except `@reboot` and `@annually`.
- There are two ways to set the schedule:
  - inline: `export const config = { schedule: "@hourly" }`
  - in `netlify.toml`: `[functions."name"] schedule = "..."`
- The request body is JSON with `next_run`, an ISO-8601 timestamp of the next run. Scheduled functions take no POST payload.
- **30 second execution limit.** Hand longer work to a background function.
- They run on their schedule **only for published (production) deploys**. Deploy Previews and branch deploys never fire them automatically. Use "Run now" in the UI, or `netlify functions:invoke <name>` locally.
- You can't call them by URL, and they can't stream.

## Background functions
- They are available on credit-based plans, including **Free**.
- Enable with `config.background = true` (preferred) or the legacy `-background` filename suffix.
- The caller gets an empty **202** at once. The work runs for up to **15 minutes**.
- On error, Netlify retries after 1 minute, then after 2 more minutes. **The code must be idempotent.** Use the Blobs `onlyIfNew` lock (see the software-architect example) keyed by run ID.
- There is no response body, so results go to Blobs (or an email).

## Our schedule (ET → UTC; DST matters)
Cron is UTC-only, so the owner's ET times move by an hour twice a year. Two ways to handle it:
1. **Recommended:** run every 30 minutes (`*/30 * * * *`). The function checks the ET clock and returns at once unless it is a digest slot (see the `digest-slot.mjs` example). This costs 48 tiny calls a day and stays correct all year.
2. Schedule both UTC hours (e.g. 11:30 and 12:30 UTC for 7:30 ET) and skip the wrong one.

Slots:
- 07:30 ET morning digest, daily.
- 14:30 ET afternoon digest, Monday to Saturday.
- **17:00 ET Sunday Wrap-up**, which replaces the Sunday afternoon digest.
