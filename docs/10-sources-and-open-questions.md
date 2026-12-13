# 10 · Sources, confidence, and open questions

Research date: **2026-12-10**. Pages were read through a scraping service, because direct fetches from this build environment are blocked for some hosts. **[V]** = primary docs, **[V2]** = reputable secondary source citing primary docs.

## 1. Sources actually read

### News data (doc 02)
- GDELT DOC 2.0 API announcement, the official parameter reference: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/ **[V]**
- GDELT Cloud's developer guide to the GDELT Project APIs (parameters, 429 behaviour, terms; cites primary sources): https://gdeltcloud.com/gdelt-api **[V2]**
- NewsAPI.org pricing and plan terms: https://newsapi.org/pricing **[V]**
- News API comparisons (free-tier landscape only): newscatcherapi.com/blog-posts/best-news-apis, apiserpent.com/blog/newsapi-org-alternatives **[V2, vendor-authored, low weight]**

### Experts (doc 03)
- OpenAlex pricing / free daily budget / CC0: https://help.openalex.org/access/pricing/ **[V]**
- OpenAlex API reference: https://help.openalex.org/api/ (search result summary) **[V]**
- OpenAlex Authors reference (filterable fields incl. `last_known_institutions.id`, `topics.id`): https://openalex.mintlify.app/api-reference/authors **[V]**
- openalexR client docs (example author queries, per-call cost metadata): https://docs.ropensci.org/openalexR/ **[V2]**

### Claude Code agents and skills (root CLAUDE.md, .claude/)
- Subagents: https://code.claude.com/docs/en/sub-agents **[V]** (frontmatter fields, `skills:` preloading, only `name`/`description` required, unknown fields ignored, nested spawning)
- Skills: https://code.claude.com/docs/en/skills **[V]** (`.claude/skills/<name>/SKILL.md`, frontmatter reference, project skills override same-named bundled skills)

### Alerts and repo (docs 01, 05)
- Resend pricing (free plan 3,000 emails/month, 100/day): https://resend.com/pricing **[V]**
- FRED API, release dates (future dates with `include_release_dates_with_no_data=true`): https://fred.stlouisfed.org/docs/api/fred/releases_dates.html **[V]**
- GitHub, renaming a repository (redirects for web, clone, fetch, push): https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository **[V]**

### PWA / MDN / Capacitor (doc 04)
- Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- Push API (incl. browser compat): https://developer.mozilla.org/en-US/docs/Web/API/Push_API
- Capacitor: https://capacitorjs.com/docs

### Netlify (docs 05, 07, 08)
- Functions overview: https://docs.netlify.com/build/functions/overview/
- Functions API reference (streaming, Context, Config, `rateLimit`, `schedule`): https://docs.netlify.com/build/functions/api.md
- Functions configuration (default limits table): https://docs.netlify.com/build/functions/configuration.md
- Background Functions: https://docs.netlify.com/build/functions/background-functions/
- Functions usage and billing: https://docs.netlify.com/build/functions/usage-and-billing.md
- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs.md
- Environment variables overview: https://docs.netlify.com/build/environment-variables/overview.md
- Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting.md
- Lambda compatibility (legacy streaming limit, excerpt): https://docs.netlify.com/build/functions/lambda-compatibility/

### Claude API (docs 01, 05, 06)
- Models overview (IDs, prices, limits): https://platform.claude.com/docs/en/models/overview
- Streaming: https://platform.claude.com/docs/en/build-with-claude/streaming (excerpt)
- Stop reasons / tool-use loop: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons (excerpt)
- Using the Messages API: https://platform.claude.com/docs/en/build-with-claude/working-with-messages (excerpt)
- Tool use overview: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview (excerpt)

### GitHub (docs 06, 07)
- REST: repository contents (create/update file; fine-grained token permissions): https://docs.github.com/en/rest/repos/contents

### Accessibility law (doc 09)
- ADA.gov Title II web rule fact sheet: https://www.ada.gov/resources/2024-03-08-web-rule/
- ADA.gov first steps and deadlines: https://www.ada.gov/resources/web-rule-first-steps/
- Federal Register IFR extending dates (April 20, 2026): https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web

### Archived (podcast concept; see `archive/`)
Calendly developer docs and Google Forms API docs, read 2026-12-10; URLs listed in the archived files.

## 2. Discrepancies and caveats

| Item | Detail |
|---|---|
| GDELT rate limit | Unpublished. A 429 body says "one every 5 seconds"; a guide saw 429s at 30 s spacing. Netlify shares IPs. **Design for failure** (doc 02 §3). |
| GDELT bylines | Not provided. Reporter discovery depends on fetching article pages, which some sites block or paywall. |
| NewsAPI.org free plan | Dev-only terms + 24 h delay make it unusable for newsjacking. |
| Netlify streaming limit | Functions API ref: 60 s / 20 MB; Lambda-compat page: 10 s (legacy). Benchmark. |
| Netlify env-var scopes | Pro/Enterprise only; on lower plans secrets are visible to builds too. |
| iOS web push | MDN shows Push API from iOS 16.4; Home-Screen requirement not confirmed from the footnote. |
| OpenAlex granularity | University-level institution, not college; author disambiguation imperfect. |
| Agent-file format | `.claude/agents` frontmatter from Claude Code convention; not re-verified. |

## 3. Claims marked [U] to verify during build

1. GDELT: live ArtList JSON key names; ingestion lag; max practical query length; 429 frequency from Netlify; `sourcecountry` code form.
2. Byline extraction success rates on the major national business outlets (WSJ, Bloomberg, Reuters, CNBC, NYT, AP, Axios, Fortune, Business Insider, Forbes, MarketWatch, trade press).
3. OpenAlex (optional): how the API key is passed; exact author JSON (topics shape); topic IDs for each beat.
4. Web push (optional): `web-push` library on Netlify Functions; iOS Home-Screen requirement; 410 handling.
4b. Email and calendar: Resend test-sender limits and delivery to the university inbox; FRED `release_id`s per beat and API terms; Netlify cron time zone (assumed UTC).
5. Netlify: plan features (password protection, Secrets Controller, env scopes); bundling of `.claude/agents`; env change → redeploy.
6. GitHub: fine-grained PAT org policy; branch protection; multi-file commits.
7. Anthropic: workspace spend-limit setting. *Resolved 2026-12-13:* Claude Console → Spending → Spend limits; the cap error is HTTP 400 `invalid_request_error` (see how-to-set-anthropic-spend-cap.md). Still open: whether a spend-alert email exists.
7b. Netlify: whether one `rateLimit` on a function with several `path` entries counts as one rule and shares one counter (knowledge/netlify-engineer/docs/netlify-rate-limiting.md); GitHub status code when creating a file that already exists (likely 422).
8. Policy: whether reporter notes stored by a public-university employee are public records; university AI-use policy; accessibility office expectations.

## 4. Decisions made by the owner (2026-12-10)

- **Expert roster:** the brief's "API integration expert for Open-Meteo" becomes an API integration expert for **GDELT** (this app uses no weather data). **Instructor approved the swap (2026-12-10).**
- **Pivot** from podcast booking to **News Pitch Desk** for the class assignment; repo renamed `bambi-writer/news-pitch-desk`.
- **Single user** (the owner). **Beats:** supply chain, ports & shipping, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, banking.
- **Experts:** the owner uploads the faculty list from the FAU college directory; OpenAlex is optional enrichment.
- **Outlets:** national CNN, NYT, Washington Post, WSJ, CBS News, ABC News, NBC News, NPR, AP, Reuters, Bloomberg, CNBC; trade FreightWaves, Skift, Ad Age, Bisnow, American Banker, HousingWire, CoStar, Realtor.com, Homes.com; Florida Sun Sentinel, Miami Herald.
- **Alerts:** morning and afternoon **email digests every day, weekends included, to the owner's university email**; a **Sunday Wrap-up** that recaps weekend angles and gives **push-aheads**: ways to still move forward on angles that were missed (follow-up, localization, explainer, trade, op-ed/LinkedIn, tie to this week's scheduled news) (plus in-app inbox; instant email and push optional, off by default).
- Reporter list must **grow automatically** beyond reporters the owner loads manually.
- **Alerts** when a relevant news event breaks.
- Agent-proposed changes **wait for the owner's review** before going live.
- **No AI budget**: design for a few dollars per month (Haiku for scoring, Sonnet only on demand) and set a hard spend cap. **Cap set at $10/month (owner, 2026-12-13);** setup steps in [how-to-set-anthropic-spend-cap.md](how-to-set-anthropic-spend-cap.md); expected use is about $4-7/month **[U]**, and if the cap is reached the AI features pause until the next month or until the owner raises it.
- Has a **Netlify account**.
- **FAU media policy (2026-12-12):** only assistant, associate and full professors may speak to the media; instructors case by case; every expert must be media trained and coached first. **AP style at all times.** Expert uploads therefore need *rank* and *media trained* columns.
- **Digest deliverability (2026-12-12):** the digest must reach the owner's inbox, not spam. That means a verified sending domain in Resend (SPF, DKIM, DMARC); which domain is still open (see §5).
- **Crisis binder (2026-12-12):** proprietary; it is **not** uploaded to the app or to any AI system. The sensitivity rules stay generic unless the owner writes a non-confidential list.
- **GDELT outages (2026-12-13):** when GDELT throttles or fails, the app shows **"News feed delayed"**, backs off (30 → 60 → 120 min) and still sends digests with the last good stories, marked delayed. **No backup news source** for now; revisit only if measured outages justify it.
- **One login (2026-12-13) — *superseded 2026-12-13 by Supabase Auth (below)*:** a single `auth-login.mts` serves the app login and the Agent Console, so the Free plan's 2 rate-limit rules cover login and chat. The owner **re-enters the password before every Approve** (doc 07 §3). Owner approved; **security-expert approved with conditions (2026-12-13)**: re-entry runs inside the rate-limited login function and issues a single-use, 5-minute token tied to the exact proposal. **Docs 05, 06 and 07, the knowledge notes, examples and skills were updated to match on 2026-12-13** (conditions C1-C11); test plan: [test-plans/console-approve-security.md](test-plans/console-approve-security.md).
- **Console safety settings (2026-12-13, from the security review):** session ends after **30 min idle** and **12 h absolute**; **no image or SVG proposals in v1** (text, help content and settings only; `src/content/**` limited to `.md`/`.json`/`.txt`); agents may **not** propose edits to `docs/README.md`, the decision docs (05, 06, 07, 10, `expert-roster.md`) or the test plans (`docs/test-plans/**`, added 2026-12-13 on the security-expert's advice); at most **10 approved commits per month** (changed 2026-12-13 from 20/day: each production deploy costs 15 of the Free plan's 300 monthly credits, so 20 in a day could pause the site for the month); **only changes that go live count** (a slot reserved at lock is released if the attempt is refused, stale or fails; owner 2026-12-13).
- **Shared daily AI budget (2026-12-13):** about **$1.50 of Claude usage per Eastern-time day** (raised from $0.35 by the owner on 2026-12-13 so the live demo is not blocked), shared across all sessions (not per login), plus a daily cap on pitch drafts (default **10/day [R]**). Limits live as constants in server code (`netlify/functions/_lib`), never in `config/*.json`, which agents can edit. The $10/month Anthropic cap stays as the backstop.
- **Cost note (Ruby, 2026-12-13):** $1.50 a day can reach about $45 a month, so on busy days the $10/month Anthropic cap would be hit in about 7 days and all AI would pause until the month ends. Spending cannot pass $10; this is an availability risk, not a security one. Lower the constant in `_lib/budget.mts` after the demo if you want AI available all month.
- **Deploy Previews off (2026-12-13):** the app commits straight to `main` and uses no pull requests, so Netlify Deploy Previews are turned off (previews would share production Blobs data and, on Free, production keys). The owner switches this off in Netlify when the site is created.
- **Devices (2026-12-13):** the owner's main phone is an **iPhone**; iPhone install is polished first. No borrowed test phones: device testing is the owner's iPhone (one-time manual check) plus Playwright emulation; real-Android install stays **[U]**.
- **Digest email apps (2026-12-13):** the owner opens digests in **Gmail and Outlook**; the "Open in Safari to install" hint must handle both in-app browsers (detection **[U]**).
- **Pitch drafts (2026-12-13):** cap of **10 per day** confirmed.
- **Digest times (2026-12-13):** 7:30 am and 2:30 pm ET daily, and 5:00 pm ET Sunday Wrap-up, confirmed.
- **Search terms (2026-12-13):** tighten all 12 beats the way ports & shipping was tightened.
- **Faculty (2026-12-13):** the owner will send links to faculty profiles to add; the team builds the faculty list from them.
- **Reporters (2026-12-13):** the owner will send some reporter links, and the app must also **find reporters on its own** (bylines from matched stories). **High priority: The Wall Street Journal**; WSJ reporters on our beats are flagged as priority relationships (Cultivating) by default.
- **Priority reporters and outlets (2026-12-13), after WSJ:** **Max Klaver** (Miami Herald), **West Palm Beach market TV station reporters** (e.g. WPTV, WPBF, WPEC CBS12, WFLX Fox 29 **[U: confirm list]**; WPTV is a past placement), and reporters at **The New York Times, The Washington Post, CNN and CNBC**. Reporter records hold public byline information only and live in Blobs behind the login, not in the repo.
- **Faculty demo set (2026-12-13):** eleven profiles from the owner's links (Van Tassel, Cutsinger, Pennathur, Agapova, Basiratmand, Carnovale, Menachof, Bilgihan, Park, Ricci, Ho). Ricci holds a clinical associate title, which the media policy does **not** treat like associate professor: case by case (owner 2026-12-13). **Pennathur is the lead housing expert**, and **Cayman Seagraves** covers housing and AI pricing (profile link and rank to confirm), making twelve. Commercial real estate has no dedicated expert yet. Only public expertise is used; contact details are not copied into the repo. The owner says the group is media trained "for the most part": each expert record carries a media-trained flag the owner can switch off for exceptions, and the app warns before drafting a pitch for anyone not marked trained. Agapova is a **full professor** (confirmed by owner). Basiratmand is an instructor, so case by case.
- **Accounts and roles with Supabase Auth (owner, 2026-12-13; replaces the password parts of "One login" and the "Single user" decision).** People can create an account with email and password (sign up, log in, log out, forgot password) or **Continue with Google**. A `profiles` table linked to `auth.users` holds a `role`: `user` (default) or `super_admin`. Row level security lets each person read only their own row; nobody can change a role through the app. **The owner makes themself `super_admin` once, with SQL in the Supabase dashboard.** Only `super_admin` can open the Agents page, chat with agents, Approve, or see stories, faculty, reporters and pitches; a new account sees only a "no access yet" screen (**owner 2026-12-13: the app is just for the owner**). Sign-up stays in the app because the assignment requires it, but any other account gets no data; after the owner's own account exists, new sign-ups can be switched off in Supabase **[R]**. Because only the owner signs up, Supabase's built-in account email (about 2 per hour) is enough; no custom SMTP needed. Every Netlify Function checks the Supabase access token and the role on every request. The app uses only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; the Supabase secret key is never used. `APP_PASSWORD_HASH` and `auth-login.mts` are retired; `SESSION_SECRET` stays (job authorisation, IP hashing). Supabase holds accounts and roles only; faculty, reporter and pitch data stay in Netlify Blobs. Design: [docs/11](11-supabase-auth.md).
- **Supabase project settings (owner, 2026-12-13):** Data API on; automatic API access for new tables **off** (migrations grant access explicitly); RLS on new tables automatically **on**; US East region.
- **Approve still needs a fresh check (2026-12-13).** The single-use 5-minute token tied to the exact proposal stays. It is issued only after a fresh **authenticator-app code (TOTP) within 5 minutes**; the fresh-sign-in fallback was withdrawn by the security expert (Google can't force a password re-entry, so a stolen password alone must never approve). Without an authenticator app, Approve stays off. The owner sets up the authenticator **before** being promoted to `super_admin`. Sessions still end after 30 minutes idle or 12 hours, enforced in our Functions.
- **Rate-limit rules (2026-12-13):** Netlify rule 1 moves to the Approve re-check (`auth-stepup`); rule 2 stays on console chat. Supabase rate-limits logins.
- **Account emails (2026-12-13):** the app is owner-only, so Supabase's built-in account email (2 per hour, delivered only to Supabase project team members) is enough; **no custom SMTP**. New sign-ups are switched off right after the owner is promoted (the sign-up screen stays and says sign-ups are closed). The Google sign-in app stays in Testing with only the owner as a test user.
- **Login session storage (security expert, 2026-12-13):** supabase-js keeps the session in the browser's localStorage behind a strict Content-Security-Policy (no inline or third-party scripts; connections only to our site and the Supabase project). Functions verify tokens themselves (ES256 only), not with `getClaims()`.
- **New team member (2026-12-13):** `supabase-auth-engineer` (**Garnet**, opus), skills `supabase-auth` and `supabase-rls`, knowledge folder `knowledge/supabase-auth-engineer/`.
- **Push to `main` (2026-12-13):** the owner asked for this round to be pushed to `main`.

## 5. Open questions for the owner

Still open:
1. **Search terms:** review the starter terms per beat in doc 02 §4.
2. **Faculty links:** waiting on the owner's list of faculty profile links (answered 2026-12-13: links, not a directory export).
5. **Assignment brief:** any other required deliverables (tests, accessibility report, demo video) the docs should account for?
6. **Sending domain for digests:** which domain or subdomain can you verify in Resend (a personal domain, or an FAU subdomain via FAU IT)? Should FAU IT allow-list the sender?
7. **Past pitches:** Bloomberg ran on WPTV and the jobs report in the Miami Herald (answered 2026-12-12). CPI quick pitch to WPTV filed (Eric Van Tassel, associate professor of economics).
8. **Supabase sign-up access:** answered 2026-12-13: just for the owner; other accounts see "no access yet".
9. **Authenticator app:** Approve now requires one (security expert, 2026-12-13). Is the owner willing to use a 6-digit authenticator app? Without it, Approve stays off.
10. **Account emails:** resolved 2026-12-13: owner-only, built-in Supabase email, no custom SMTP, sign-ups off after promotion.
11. **Owner account and FAU:** Google or email/password for the owner's own account? Does FAU allow Google sign-in and account emails stored at Supabase (US East)?

Resolved (assignment decisions, 2026-12-10): **Approve commits straight to `main`** after the owner reviews the diff (doc 06); **Netlify Free plan** for now (doc 05); **fine-grained personal access token** (doc 07); **no rip-current proxy**: the app uses no weather data, and any weather or beach-safety question links out to the National Weather Service (weather.gov). Resolved 2026-12-13: Anthropic spend cap of **$10/month**; "News feed delayed" instead of a backup news source; one login function with password re-entry before Approve (see §4). Also resolved: seasonal calendar = holiday shopping only (doc 02 §5b); repo renamed to `bambi-writer/news-pitch-desk` (old links redirect **[V]**; use the new name for `GITHUB_REPO`, the token and the Netlify site); Open-Meteo replaced by GDELT in the roster (instructor approved).

## 6. Repository state

No application code yet. The agent team is built: 13 subagents in `.claude/agents/` (Garnet, `supabase-auth-engineer`, added 2026-12-13), 22 skills in `.claude/skills/`, team guide in the root `CLAUDE.md` (roster: [expert-roster.md](expert-roster.md)).
