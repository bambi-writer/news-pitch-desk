---
name: project-context
description: "News Pitch Desk project rules, owner decisions and where the docs live. Load for any work on this repository."
user-invocable: false
---

# News Pitch Desk: project context

**What it is:** a single-user PWA on Netlify for the Director of Media Relations at FAU's college of business. It watches business news on 12 beats, scores newsjacking opportunities, matches uploaded faculty experts, suggests reporters (including new ones), drafts pitches on demand, and emails digests.

**Architecture (fixed):** static front end + Netlify Functions (on-request, scheduled, background) for every outside call (Claude, GitHub, GDELT, FRED, Resend, optional OpenAlex) + Netlify Blobs + Supabase Auth (accounts and roles only; no app data). No other servers.

## Non-negotiable rules
1. **The app never sends a pitch.** It drafts; the owner sends every pitch from their own email. Emails go only to the owner (digests).
2. **Agent code changes:** an agent may only *propose* a change to an allow-listed path. It is committed to `main` only when the owner clicks **Approve** in the Agent Console after reading the full diff; that commit triggers the Netlify production deploy. Rollback = Netlify one-click rollback.
3. **No secrets in the browser or the repo.** Keys live in Netlify env vars and are used only inside Functions.
4. **Sensitivity:** never newsjack tragedy, disaster or death; flag instead.
5. Faculty contact data and reporter notes stay in Blobs behind the login, never in the repo or in emails.

## Owner decisions (2026-12-10)
- Netlify **Free** plan for now. Fine-grained personal access token scoped to `bambi-writer/news-pitch-desk` only.
- Beats: supply chain, ports & shipping, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, banking.
- Experts: owner uploads the FAU faculty directory (CSV/Excel); OpenAlex enrichment optional.
- Digests to the owner's university email at ~7:30 am and ~2:30 pm ET every day; Sunday 5 pm ET Wrap-up with push-aheads for missed weekend angles. Seasonal calendar: holiday shopping only.
- GDELT replaces Open-Meteo in the API role. **No rip-current proxy**: this app has no weather/safety data; if a weather or beach-safety question ever comes up, link out to the National Weather Service (weather.gov) rather than proxying data.

## Owner decision (2026-12-13)
- **Supabase Auth** replaces the single password: email/password + Google; `profiles.role` is `user` or `super_admin`; only `super_admin` reaches data, the Agents page, chat and Approve; Functions verify token and role on every request; publishable key only, never the secret key. Design: `docs/11-supabase-auth.md`.

## Where to look
`docs/README.md` (index) · `docs/01`-`10` · `docs/expert-roster.md` (team and skills). Evidence tags: **[V]** verified, **[V2]** secondary, **[R]** recommendation, **[U]** unverified; verify [U] items before relying on them and update the doc when you do.
