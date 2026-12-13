# News Pitch Desk

A single-user, installable web app (PWA on Netlify) for the Director of Media Relations at FAU's college of business.

- It watches business news on 12 beats (GDELT) and scores newsjacking opportunities.
- It matches angles to faculty experts the owner uploads, and suggests reporters, including ones the owner never loaded ("New to you").
- It drafts pitches on demand. **The app never sends a pitch.** The owner sends every pitch from their own email.
- It emails the owner a digest at about 7:30 am and 2:30 pm ET, and a Sunday 5 pm ET Wrap-up with push-aheads.
- A password-protected **Agent Console** lets the owner chat with the build team and approve agent-proposed changes. Approve commits straight to `main`, which triggers a production deploy.

Sign-in is Supabase Auth (email/password and Google, plus an authenticator code). Only the `super_admin` reaches data, the Agents page, chat and Approve. Never newsjack tragedy: sensitive stories are flagged, not pitched.

Research and decisions: [`docs/README.md`](docs/README.md). Team guide: [`CLAUDE.md`](CLAUDE.md). Plain-language guide on the live site: `/guide/`.

## Local run

You need Node 22 or newer (`.nvmrc`). Local runs use fake keys and mock upstreams only. They never touch the real GDELT, FRED, Resend, Claude, GitHub or Supabase.

```bash
npm ci                 # install the pinned dependencies
npm run build          # agents file, content pages, JS/CSS bundle, secret scan of public/
npm test               # unit tests (builds the agents file first)
npm run dev:mock       # mock upstreams on :9999 + `netlify dev` on :8888 with tests/mocks/dev.env
npm run test:e2e       # browser tests against http://localhost:8888 (start dev:mock first)
```

Notes:
- `npm run dev:mock` loads only `tests/mocks/dev.env`, which holds obviously fake values. It sets `NPD_LOCAL_MOCKS=1`. Mock mode switches on only when that flag, `netlify dev` itself (`NETLIFY_DEV=true`, `CONTEXT=dev`) and a `localhost` mock address are all present. In any deployed context the app uses the real services.
- `netlify dev` downloads its Edge Functions helper on first run. If your network blocks that, `netlify functions:serve` serves the same Functions.
- Local runs use the real Supabase host name only as a label: the Functions talk to the mock server (`upstreamBase("supabase")`), and the e2e tests abort any browser request that would reach the real host. Do not point `dev.env` at a real service.
- The build never prints environment variables. Keep it that way.

## Deploy (one time, then every push to `main`)

Do these in order. Nothing here needs a secret in the repo.

1. **Connect the repo.** Netlify, Add new site, Import from GitHub, `bambi-writer/news-pitch-desk`. Production branch `main`. Netlify reads `netlify.toml` (publish `public`, build `npm run build`, functions `netlify/functions`). Plan: **Free**.
2. **Turn Deploy Previews off** (Site configuration, Build and deploy). Previews would run with real env values.
3. **Set the environment variables** in the Netlify UI (Site configuration, Environment variables), **never in `netlify.toml`**. Table below. Set them **before** the first push to `main`, or sign-in will show an error until you do.
4. **Supabase** (full steps: [`docs/how-to-set-up-supabase-auth.md`](docs/how-to-set-up-supabase-auth.md)):
   - ES256 signing keys on, the old HS256 secret revoked, legacy `anon` and `service_role` keys disabled. Otherwise the key list is empty and nobody can sign in.
   - The `profiles` migration run once from the dashboard SQL Editor; you promoted to `super_admin` by dashboard SQL only, after setting up the authenticator app.
   - Sign-ups switched off afterwards. Redirect URLs exactly `https://news-pitch-desk.netlify.app/auth/callback` (and `http://localhost:8888/auth/callback` for testing), no wildcards.
   - `SUPABASE_URL` in Netlify must be exactly `https://qdthkteregcxyclgqikl.supabase.co`, the host in the `netlify.toml` Content-Security-Policy (`connect-src`). If the project ever moves, change both together. The build fails (and the last good deploy stays live) if they differ, or if `SUPABASE_URL` or `SUPABASE_PUBLISHABLE_KEY` is missing.
5. **Anthropic spend cap $10 per month** and the API key: [`docs/how-to-set-anthropic-spend-cap.md`](docs/how-to-set-anthropic-spend-cap.md).
6. **GitHub token** (for Approve): fine-grained personal access token, resource owner = the repo owner, **only** `bambi-writer/news-pitch-desk`, permission **Contents: read and write** and nothing else (no Workflows). Short expiry; put a reminder to rotate it.
7. **Push to `main`.** One push is one production deploy and costs 15 of the Free plan's 300 monthly credits.

### Environment variables

Set these in Netlify. On the Free plan there are no variable scopes, so **every variable is visible to builds as well as Functions**. That is why build scripts never print the environment and why `scripts/scan-public.mjs` fails the build if a secret value or key pattern shows up in `public/`.

| Variable | Secret? | What for |
|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | Scoring, pitch drafts, console chat. Cap at $10/month in the Claude Console. |
| `GITHUB_TOKEN` | Yes (most sensitive) | Approve writes one file to `main`. Fine-grained, one repo, Contents only. |
| `GITHUB_REPO` | No | `bambi-writer/news-pitch-desk` |
| `GITHUB_BRANCH` | No | `main` |
| `RESEND_API_KEY` | Yes | Digest emails (free plan: 3,000 a month, 100 a day). |
| `ALERT_EMAIL_TO` | Personal | The owner's inbox, the only recipient of any email. |
| `ALERT_EMAIL_FROM` | No | Sender on the verified Resend domain. |
| `FRED_API_KEY` | Low | Upcoming economic release dates for push-aheads. |
| `SUPABASE_URL` | No | `https://<ref>.supabase.co`. Also a build constant for the browser. Must match the CSP host in `netlify.toml`. |
| `SUPABASE_PUBLISHABLE_KEY` | No (public by design) | Starts `sb_publishable_`. Also a browser build constant. |
| `SESSION_SECRET` | Yes | HMAC key for background-job authorisation and IP hashing. 32 random bytes. |
| `CONSOLE_ENABLED` | No | Console kill switch. On only when exactly `true`. `false` stops console chat, step-up, Approve and Reject, not sign-in. Needs a redeploy; a Blobs flag is the instant switch. |
| `OPENALEX_API_KEY` | Low | Optional. Unused in v1. Leave unset. |

Never set: `APP_PASSWORD_HASH` (dropped), any Supabase secret key (`sb_secret_`) or `service_role` key. No function needs them.

Changed values take effect on the next deploy **[U: confirm on the first rotation]**.

## Rollback and undo

- **Rollback:** Netlify, Deploys, open the last good deploy, **Publish deploy**. It is instant and rebuilds nothing.
- **Then revert.** Rollback leaves the bad commit on `main`; the next deploy would bring it back. Revert the commit in GitHub straight afterwards.
- **Fastest stop for the Agent Console:** revoke `GITHUB_TOKEN` in GitHub (instant, no redeploy). Then use the Blobs kill switch, then `CONSOLE_ENABLED=false` and redeploy.
- **Deploy only through git pushes to `main`.** Never run `netlify deploy` from a laptop: a local `.netlify/` folder can hold an old resolved config.
- Incident order of steps: [`docs/security-rules-and-env-vars.md`](docs/security-rules-and-env-vars.md) section 3.

## Free-plan credits guard

The Free plan gives **300 credits a month, as a hard limit**: when they run out, the site is paused until the next cycle.

- Every **production deploy costs 15 credits**. That includes the first push to `main` and every later push, including ordinary developer pushes that Approve's monthly cap of **10** does not count. Deploy Previews and branch deploys cost 0, which is why Previews stay off here.
- Compute is about 12 credits a month (half-hourly tick plus ingest). Bandwidth and requests are tiny for one user. Rough plan: about 270 of 300 **[U: measure]**.
- **Check Netlify, Team, Usage once a week.** If the forecast passes about 250 credits, pause non-urgent Approves and developer pushes until the cycle resets.
- Functions use the 1024 MB default; whether Free allows less is **[U]**: the Netlify notes in `knowledge/netlify-engineer/docs/` list 1024 to 4096 MB only.
- Docs-only changes can skip a deploy with `[skip netlify]` in the commit message, with the owner's OK **[U]**.

## Schedules and limits

- `*/30 * * * *` ticks (UTC cron). Code checks the `America/New_York` clock, so digest times stay right through daylight saving: 7:30 am daily, 2:30 pm Monday to Saturday, Sunday 5 pm Wrap-up. Ingest runs every 30 minutes, hourly from 9 pm to 6 am ET (`netlify/functions/_lib/schedule.mts`).
- Scheduled functions have 30 seconds, so they only start a background function (15 minutes, returns 202). Background function files end in `-background.mts` and have no custom path.
- Free plan allows 2 rate-limit rules: `auth-stepup.mts` and `console-chat.mts`. No others.
- Security headers (strict CSP, `noindex`, `nosniff`, `Referrer-Policy: same-origin`) are in `netlify.toml`. Functions set their own headers.

## Where things live

| Path | What |
|---|---|
| `netlify/functions/` | Functions (API, scheduled, background); shared code in `_lib/` |
| `src/`, `public/` | Front end source and published files |
| `config/` | Beats, outlets, calendar (agents may propose changes) |
| `docs/` | Research and decisions |
| `tests/` | Unit, mock upstreams, end-to-end ([`tests/README.md`](tests/README.md)) |
| `.claude/`, `knowledge/` | The agent team and its notes |
