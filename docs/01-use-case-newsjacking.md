# 01 · Use case: News Pitch Desk

> **Evidence legend** used across these docs: **[V]** = read in official or primary documentation on 2026-12-10 (URLs in doc 10); **[V2]** = from a reputable secondary source (e.g. a developer guide that cites the primary docs); **[R]** = our recommendation or design judgment; **[U]** = unverified, confirm before building on it.

## 1. The job to be done

A Director of Media Relations at a college of business wants more **national media hits** and **national reporters who call back**. The fastest route is *newsjacking*: when a business story breaks, reach the reporters covering it, within hours, with a faculty expert and a sharp local or academic angle.

Today that means watching the news manually, remembering which professor knows what, guessing who's covering it, and writing a pitch from scratch while the story cools. The app does the watching, matching and first draft. **The human decides and sends.**

**Single user, single college, configurable beats.** The owner's beats: supply chain, ports & shipping, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, and banking. The reporter list must **grow by itself** from whoever is actually covering those beats, not only from a handful of names the owner typed in.

## 2. What the app does

```mermaid
flowchart LR
  A[News feed<br/>GDELT, every ~30 min] --> B[Dedupe + cluster<br/>into stories]
  B --> C[Score each story<br/>Claude Haiku: beat, newsjack score, angle]
  A2[Coverage volume<br/>per beat] --> D[Spike detection]
  C --> E{Worth it?}
  D --> E
  E -->|yes| F[Match experts<br/>uploaded FAU faculty list + media-ready flag]
  E -->|yes| G[Find reporters<br/>bylines on the stories]
  F --> H[Draft pitch<br/>Claude Sonnet, on demand]
  G --> H
  E -->|high score| I[Email digest 2×/day + in-app inbox<br/>instant email / push optional]
  H --> J[Owner edits & sends<br/>from own email]
```

### Screens **[R]**
1. **Today:** ranked list of live opportunities. Each card shows headline + source, beat, newsjack score, "why now" (spike or freshness), suggested angle, top expert, and 2-3 suggested reporters (badge: *Cultivating* for the owner's priority reporters, *New* for reporters not seen before).
2. **Story detail:** all clustered articles; expert matches with reasons; reporter suggestions with their recent beat stories; **Draft pitch** button; "Mark pitched" / "Not a fit" (feedback improves scoring).
3. **Reporters:** the auto-built reporter file (name, outlet, beats inferred, recent stories, first/last seen). The owner can **star** reporters as *Cultivating* and add private notes, last contact and next follow-up, which together form the relationship tracker for the "three reporters who call me" goal.
4. **Experts:** faculty uploaded from the FAU college directory (CSV/Excel), optionally enriched with OpenAlex research topics; owner toggles **Media-ready**, adds a short media bio, preferred beats, and "do not pitch" dates.
5. **Beats:** the topic list (supply chain, ports & shipping, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, banking) with their search terms. Stored as a repo file `config/beats.json` so agents can *propose* tuning via the Agent Console.
6. **Alerts settings:** score threshold, quiet hours, digest times (default 7:30 am and 2:30 pm ET), optional instant email and push, per-beat on/off.
7. **Agent Console** (doc 06).

## 3. How reporters are discovered (not just the ones you load) **[R]**

- Every story the app scores high enough triggers a **byline lookup** on its articles (doc 03). GDELT itself returns no author field **[V]**, so bylines come from the article page's metadata.
- Each byline becomes or updates a **reporter record** keyed by normalized name + outlet, accumulating the beats and stories they've covered.
- **Suggested reporters for a story** are ranked by: wrote about *this* story or beat recently > outlet tier (national first: CNN, NYT, Washington Post, WSJ, CBS, ABC and others in the editable `config/outlets.json`, doc 03) > frequency on the beat > *Cultivating* star. Reporters the owner never entered appear with a **New** badge. That is the "offer me reporters I didn't load" requirement.
- The app **does not harvest email addresses or phone numbers** **[R]**: contact details come from the owner's own sources (outlet staff pages, media database, prior correspondence). This avoids scraping personal data and terms-of-service problems, and keeps pitching personal.

## 4. How experts are matched **[R]**

- The owner **uploads the faculty list from the FAU college directory** (CSV/Excel with name, title, department, expertise keywords, profile link; doc 03 §A1). Optional OpenAlex enrichment adds research topics (CC0 **[V]**).
- Owner curates: only **Media-ready** experts are suggested; each can carry a two-line media bio.
- Matching: each expert's beats and expertise keywords (plus OpenAlex topics if enriched) → candidate experts; Claude ranks the top 3 for the specific story with a one-line reason ("publishes on port logistics and freight pricing").
- Research topics show what faculty *study*, not what they'll *comment on*. The Media-ready toggle and owner notes are the correction.

## 5. Scoring and the "newsjack score" **[R]**

Haiku returns strict JSON per story:

```jsonc
{
  "beat": "supply_chain",
  "newsjack_score": 0,            // 0-100
  "angle": "",                    // one sentence the owner could pitch
  "why_now": "spike|breaking|scheduled|evergreen",
  "florida_hook": "",             // optional local relevance
  "sensitivity": "none|caution|avoid",  // deaths, disasters, tragedy, layoffs at the university, etc.
  "reason": ""
}
```

Combined rank = model score × freshness decay × spike boost × (national outlet coverage ? 1.2 : 1). **Sensitivity "avoid" is never alerted.** Newsjacking a tragedy is a reputational risk, and the model is told to flag rather than spin.

## 6. Alerts **[R]**

A story **goes into the next digest** when its combined rank ≥ threshold; it is **highlighted at the top** when its beat is spiking, a *Cultivating* reporter covered it, or its score ≥ 90. The optional instant alerts use the same highlight rule, with a daily cap and quiet hours. Every item deep-links to the story. Channels, all mirrored in the in-app inbox:

- **Email digests (primary, owner decision 2026-12-10).** Two digests a day, **seven days a week**, to the owner's **university email**: **morning, about 7:30 am ET** (everything since the afternoon digest, overnight news included) and **afternoon, about 2:30 pm ET** (the day's developments, early enough to pitch before evening broadcasts and next-day print deadlines) **[R: times adjustable in Alerts settings]**. Each digest lists the top opportunities by beat: headline and outlet, suggested angle, why now, top expert, 2-3 suggested reporters (*Cultivating* / *New* badges), and a link to the story in the app. Subject like `News Pitch Desk · Afternoon · 5 opportunities (Ports, Housing, Inflation)`. If there is nothing above the threshold, send a one-line "quiet so far" email (or skip, per setting).
- **Sunday Wrap-up: push ahead on what we missed** (replaces the Sunday afternoon digest; about **5:00 pm ET**, so Monday is planned before it starts). **Owner definition (2026-12-10):** news angles pile up over the weekend; the wrap-up shows **how to push ahead anyway**, even though the first-day window may have passed **[R for the details below]**.
  1. **Weekend recap:** every Saturday-Sunday opportunity above threshold, marked *Pitched*, *Not a fit*, or **Missed** (never acted on), with how much life the story still has (coverage still rising, flat, or fading, from GDELT volume).
  2. **Push-aheads for each missed angle** (the heart of the email). For every *Missed* story that is still alive, 2-3 concrete ways to move it forward, chosen from these playbook types:

     | Push-ahead type | What it looks like |
     |---|---|
     | **Next-day / "what's next"** | Monday reporters write the follow-up: "What this means when markets open / at the pump / for your rent." Offer the expert for that second-day story. |
     | **Florida / South Florida localization** | Same story, local stakes: PortMiami, condo insurance, tourism, Florida banks. Pitch Sun Sentinel, Miami Herald, local TV. |
     | **Data or explainer** | The expert explains the numbers behind it ("How dynamic pricing really works"), useful to reporters doing explainers all week. |
     | **Follow the reporters who covered it** | Reach the people who wrote the weekend story with a fresh angle or source for their follow-up; flags any *Cultivating* reporters. |
     | **Trade deep-dive** | Slower, deeper pitch to the beat's trade outlet (FreightWaves, Skift, Ad Age, Bisnow, HousingWire, American Banker …). |
     | **Owned voice** | Op-ed or LinkedIn post by the expert or the Dean, when the news window has closed but the conversation hasn't. |
     | **Tie to this week's scheduled news** | If a related data release or event is coming (from the FRED release calendar and `config/calendar.json`, doc 02 §5b), hold the angle and pitch it for that day. |

     Each push-ahead gives: the angle in one sentence, the best expert, 2-3 reporters, a **"pitch by"** time (e.g. *Monday 9 am*), and why it can still work. Stories that have faded or are marked sensitive get "let it go" instead of a push-ahead.
  3. **Coming up this week (short list):** scheduled economic releases (FRED) and, in season, holiday shopping dates, so next weekend's misses are fewer.

  Written by Sonnet 5.5 once a week (about $0.05 per run) from data the app already has. Release dates come only from FRED and the calendar file, never from the model, and every push-ahead links back to the original story **[R]**.
- **Sending:** a scheduled Netlify Function builds the digest and sends it through **Resend**, whose free plan allows **3,000 emails/month and 100/day** **[V]** (resend.com/pricing); two a day plus the Sunday wrap-up is about 60/month. The recipient address lives only in an env var (`ALERT_EMAIL_TO`), never in the repo.
- **Timing in code:** Netlify schedules use cron, treated here as UTC **[U: confirm time-zone support]**. To stay on Eastern time through daylight-saving changes, schedule at both candidate UTC times (11:30 and 12:30; 18:30 and 19:30) and have the function check the hour in `America/New_York`, sending once per slot. A Blobs key such as `digest/2026-12-10-am` written with `onlyIfNew` prevents duplicates **[R]**.
- **Delivering to a university inbox:** Resend's test sender reportedly delivers only to the address the Resend account was created with **[U]**, so **sign up for Resend with the university email**. The other route, verifying a custom sending domain, requires a domain whose DNS you control (not `*.netlify.app`). University mail filters (often Microsoft 365 **[U]**) may quarantine automated mail: ask IT to allowlist the sender, or create an Outlook rule, and send a test digest on day one **[R]**.
- **Instant breaking-news email:** optional, **off by default**. If turned on, only for score ≥ 90 plus a spike, max 3 a day, respecting quiet hours.
- **Push** to the installed PWA (iPhone requires Home Screen install, doc 04): optional, off by default.
- Email bodies hold no secrets and no reporter notes, only the public headline, angle and names, because email leaves the app's login protection **[R]**.

## 7. Data model (Blobs, doc 05) **[R]**

| Store | Key | Contents |
|---|---|---|
| `articles` | sha256(url) | url, title, domain, sourcecountry, language, seendate, beatGuess, byline?, fetchedAt |
| `stories` | story id | article ids, headline, beat, scores, angle, sensitivity, spike info, status (new/pitched/dismissed) |
| `reporters` | slug(name)+domain | name, outlet, beats{beat: count}, recentStories[], firstSeen, lastSeen, cultivating, notes, lastContact, nextFollowUp |
| `experts` | slug(name) or directory URL | name, title, department, profileUrl, email?, phone?, expertise[], beats[], openalexId?, topics[]?, mediaReady, mediaBio, blackoutDates, notes |
| `pitches` | id | story, expert, reporter(s), draft versions, status, sentAt (manual) |
| `alerts` | id | story, reason, sentAt, channel |
| `push` | subscription hash | Web Push subscription (endpoint is a secret capability URL **[V]**) |
| `runs` | timestamp | per-run stats, 429s, errors (operations log) |

Config in repo: `config/beats.json`, `config/outlets.json`, `config/institution.json` (FAU's OpenAlex institution ID, for optional enrichment). Faculty data is **not** in the repo.

## 8. Costs (class-project scale) **[R]**, with prices **[V]**

- **GDELT:** free, no key **[V2]**.
- **OpenAlex (optional):** free key, $1/day of usage included **[V]**; enrichment is a handful of calls.
- **Email (Resend):** free plan, 3,000/month, 100/day **[V]**.
- **Claude:** Haiku 5.5 at $0.10/$0.50 per million tokens for scoring **[V]**. Roughly 1,500 short scoring prompts a day ≈ well under $0.10/day. Sonnet 5.5 ($2/$10) only when the owner clicks **Draft pitch**: about $0.02-0.04 each. **Expect a few dollars a month.** Set a hard spend cap on the Anthropic account.

## 9. Ethics and guardrails **[R]**

- Never auto-send; the owner sends every pitch from their own account.
- Sensitivity filter (tragedy/disaster); a "tone check" line on every draft.
- Pitches must not invent expert credentials; credentials come only from the uploaded directory fields, OpenAlex fields and the owner's media bio; anything else is marked `[confirm]`.
- Respect robots/paywalls when fetching bylines (doc 03); cache, don't redistribute article text.
- Attribute GDELT in the UI ("News data: The GDELT Project", with link). Its terms require citation and a link **[V2]**.
- Faculty data is public scholarly metadata, but the owner should tell faculty the tool exists and honor opt-outs.
