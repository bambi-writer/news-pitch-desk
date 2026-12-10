# 01 · Use case: Newsjacking Pitch Desk

> **Evidence legend** used across these docs: **[V]** = read in official or primary documentation on 2026-12-10 (URLs in doc 10); **[V2]** = from a reputable secondary source (e.g. a developer guide that cites the primary docs); **[R]** = our recommendation or design judgment; **[U]** = unverified, confirm before building on it.

## 1. The job to be done

A Director of Media Relations at a college of business wants more **national media hits** and **national reporters who call back**. The fastest route is *newsjacking*: when a business story breaks, reach the reporters covering it, within hours, with a faculty expert and a sharp local or academic angle.

Today that means watching the news manually, remembering which professor knows what, guessing who's covering it, and writing a pitch from scratch while the story cools. The app does the watching, matching and first draft. **The human decides and sends.**

**Single user, single college, configurable beats.** The owner focuses on business topics: supply chain, economics, inflation, marketing, and similar. The reporter list must **grow by itself** from whoever is actually covering those beats, not only from a handful of names the owner typed in.

## 2. What the app does

```mermaid
flowchart LR
  A[News feed<br/>GDELT, every ~30 min] --> B[Dedupe + cluster<br/>into stories]
  B --> C[Score each story<br/>Claude Haiku: beat, newsjack score, angle]
  A2[Coverage volume<br/>per beat] --> D[Spike detection]
  C --> E{Worth it?}
  D --> E
  E -->|yes| F[Match experts<br/>OpenAlex topics + media-ready flag]
  E -->|yes| G[Find reporters<br/>bylines on the stories]
  F --> H[Draft pitch<br/>Claude Sonnet, on demand]
  G --> H
  E -->|high score| I[Alert: push / in-app]
  H --> J[Owner edits & sends<br/>from own email]
```

### Screens **[R]**
1. **Today:** ranked list of live opportunities. Each card shows headline + source, beat, newsjack score, "why now" (spike or freshness), suggested angle, top expert, and 2-3 suggested reporters (badge: *Cultivating* for the owner's priority reporters, *New* for reporters not seen before).
2. **Story detail:** all clustered articles; expert matches with reasons; reporter suggestions with their recent beat stories; **Draft pitch** button; "Mark pitched" / "Not a fit" (feedback improves scoring).
3. **Reporters:** the auto-built reporter file (name, outlet, beats inferred, recent stories, first/last seen). The owner can **star** reporters as *Cultivating* and add private notes, last contact and next follow-up, which together form the relationship tracker for the "three reporters who call me" goal.
4. **Experts:** faculty auto-imported from OpenAlex with research topics; owner toggles **Media-ready**, adds a short media bio, preferred beats, and "do not pitch" dates.
5. **Beats:** the topic list (supply chain, economics, inflation, marketing, interest rates, labor market, consumer/retail, real estate & insurance, entrepreneurship, AI in business, Florida economy, …) with their search terms. Stored as a repo file `config/beats.json` so agents can *propose* tuning via the Agent Console.
6. **Alerts settings:** score threshold, quiet hours, push on/off.
7. **Agent Console** (doc 06).

## 3. How reporters are discovered (not just the ones you load) **[R]**

- Every story the app scores high enough triggers a **byline lookup** on its articles (doc 03). GDELT itself returns no author field **[V]**, so bylines come from the article page's metadata.
- Each byline becomes or updates a **reporter record** keyed by normalized name + outlet, accumulating the beats and stories they've covered.
- **Suggested reporters for a story** are ranked by: wrote about *this* story or beat recently > outlet tier (national first; an editable `config/outlets.json` tiers list) > frequency on the beat > *Cultivating* star. Reporters the owner never entered appear with a **New** badge. That is the "offer me reporters I didn't load" requirement.
- The app **does not harvest email addresses or phone numbers** **[R]**: contact details come from the owner's own sources (outlet staff pages, media database, prior correspondence). This avoids scraping personal data and terms-of-service problems, and keeps pitching personal.

## 4. How experts are matched **[R]**

- Import authors from **OpenAlex** whose last-known institution is the university, filtered to business-relevant research topics (doc 03). OpenAlex data is CC0 **[V]**.
- Owner curates: only **Media-ready** experts are suggested; each can carry a two-line media bio.
- Matching: map each beat to OpenAlex topic IDs and keywords → candidate experts; Claude ranks the top 3 for the specific story with a one-line reason ("publishes on port logistics and freight pricing").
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

Alert when **combined rank ≥ threshold** *and* (beat is spiking **or** a *Cultivating* reporter covered it **or** score ≥ 90). Max N alerts per day; quiet hours; each alert deep-links to the story. Channels: web push to the installed PWA (iPhone requires Home Screen install, doc 04) plus an in-app inbox. Email digest is a later add-on (no email provider chosen).

## 7. Data model (Blobs, doc 05) **[R]**

| Store | Key | Contents |
|---|---|---|
| `articles` | sha256(url) | url, title, domain, sourcecountry, language, seendate, beatGuess, byline?, fetchedAt |
| `stories` | story id | article ids, headline, beat, scores, angle, sensitivity, spike info, status (new/pitched/dismissed) |
| `reporters` | slug(name)+domain | name, outlet, beats{beat: count}, recentStories[], firstSeen, lastSeen, cultivating, notes, lastContact, nextFollowUp |
| `experts` | OpenAlex author id | name, topics[], worksCount, mediaReady, mediaBio, preferredBeats, blackoutDates |
| `pitches` | id | story, expert, reporter(s), draft versions, status, sentAt (manual) |
| `alerts` | id | story, reason, sentAt, channel |
| `push` | subscription hash | Web Push subscription (endpoint is a secret capability URL **[V]**) |
| `runs` | timestamp | per-run stats, 429s, errors (operations log) |

Config in repo: `config/beats.json`, `config/outlets.json`, `config/institution.json` (OpenAlex institution ID).

## 8. Costs (class-project scale) **[R]**, with prices **[V]**

- **GDELT:** free, no key **[V2]**.
- **OpenAlex:** free key, $1/day of usage included **[V]**; a weekly faculty refresh is a handful of calls.
- **Claude:** Haiku 5.5 at $0.10/$0.50 per million tokens for scoring **[V]**. Roughly 1,500 short scoring prompts a day ≈ well under $0.10/day. Sonnet 5.5 ($2/$10) only when the owner clicks **Draft pitch**: about $0.02-0.04 each. **Expect a few dollars a month.** Set a hard spend cap on the Anthropic account.

## 9. Ethics and guardrails **[R]**

- Never auto-send; the owner sends every pitch from their own account.
- Sensitivity filter (tragedy/disaster); a "tone check" line on every draft.
- Pitches must not invent expert credentials; credentials come only from OpenAlex fields and the owner's media bio; anything else is marked `[confirm]`.
- Respect robots/paywalls when fetching bylines (doc 03); cache, don't redistribute article text.
- Attribute GDELT in the UI ("News data: The GDELT Project", with link). Its terms require citation and a link **[V2]**.
- Faculty data is public scholarly metadata, but the owner should tell faculty the tool exists and honor opt-outs.
