# Screens v1: spec for News Pitch Desk

Author: Diamond (ux-designer-apple-hig) · 2026-12-13 · Wave 1 · Status: draft for Saphire (classes), Pearl (build), Garnet (auth screens), Quartz (tests).

Evidence tags: **[V]** from our knowledge folder, **[R]** recommendation, **[U]** unverified.
Auth screens (log in, create account, forgot, reset, callback, no access yet, session expired, two-step login, sign out confirmation, in-app browsers) are final in [`auth-screens.md`](auth-screens.md). This file links to them and does not restate them.

## 0. Rules for every screen

- **The app only drafts.** The owner emails every pitch from their own mail app. The words "send" and "sent" appear nowhere in this app's pitch screens, and there is no button or call that delivers a pitch. Copy says "email it yourself" instead.
- **Never newsjack tragedy.** A sensitive story is visible but flagged, with no Draft button, and its draft route refuses (server answers 409).
- Buttons: one or two words, verb first, sentence case, never "OK" [V]. AP style: numerals for scores, "a.m."/"p.m." in body text, no exclamation marks.
- One `h1` per page. Focus moves to the `h1` after each route change. Landmarks: `banner`, `navigation` (named "Main"), `main`, `contentinfo`.
- Targets 44 x 44 pt minimum. Safe areas respected. Rem-based type, no fixed heights (Dynamic Type) [V].
- Colour is never the only signal: badges carry words.
- All news, reporter and model text is rendered as plain text (CSP rule); no markup from data.
- **One `role="alert"` region per page** (persistent, empty, text swapped in) and one `role="status"` region, as in auth-screens section 3.
- Nothing authenticated is cached by the service worker. Offline, the app shows the offline page or an offline banner, never stale story data from the SW cache. In-memory data from the current visit may stay visible under an offline banner.
- Sizes: iPhone 390 x 844 (compact width) and desktop (1024 or wider, regular width). Adapt by size class, not device [V].

### Shared state patterns (every data page)

| State | Pattern | Copy |
|---|---|---|
| Loading | Skeleton cards in the final layout (no blank screen). Region has `aria-busy="true"`. A visually hidden `role="status"` line says it once | "Loading…" |
| Slow (over 8 seconds) | Same skeleton plus inline line | "Still loading. This is taking longer than usual." |
| Empty | Icon, one line, next step | Per page below |
| Error (server or feed) | Inline banner above content with **Try Again** | Per page below; always "plain, no blame, next step" |
| Offline | Banner at the top of `main` | "You're offline. Showing what was loaded before." (or "You're offline. This needs a connection." when nothing is loaded) |
| 401 | Session expired screen, auth-screens section 9. Keep the route in memory and return after log in | "You were signed out." |
| 403 | "No access yet" screen, auth-screens section 7. No data, no nav. A 403 on the Agents endpoints only hides the Agents item (see Agents) | |
| Feed delayed | Banner on Today and Coming up when the last scan failed | "News feed delayed. Retrying at 3:30 p.m." (time = next 30-minute run) |

Banner anatomy: icon + text + optional action. Info and success banners use `role="status"`; errors go through the single alert region.

## 1. Header, navigation and footer (every signed-in page)

Not shown on auth screens, offline page, or No access yet.

### Header (`banner`)

```
iPhone (390)                         Desktop (1024+)
┌────────────────────────────┐       ┌───────────────────────────────────────────────┐
│ News Pitch Desk            │       │ News Pitch Desk   Today  Coming up  Agents  More │
└────────────────────────────┘       └───────────────────────────────────────────────┘
 (content)                            (content)
┌────────────────────────────┐
│ Today  Coming up  Agents  More │  ← floating tab bar (glass), bottom
└────────────────────────────┘
```

- App name is a link to Today. Accessible name "News Pitch Desk, home" (visible text "News Pitch Desk" is contained).
- **Nav items:** Today, Coming up, Agents (only when `GET /api/console/agents` answers 200; never disabled or teased for other roles [V]), More. Each is a link in `navigation` named "Main", with text label plus icon (icon `aria-hidden`). Current page has `aria-current="page"`.
- iPhone: the nav is the bottom tab bar (labels always visible). Desktop: the same nav sits in the header.
- Tabs are navigation only. "Draft pitch" and "Approve" never go in the bar [V].
- Badge on **Agents**: number of proposals waiting for the owner. Text in the accessible name: "Agents, 2 waiting". Shown only when above 0.
- Plan decision: four items including **More**. The HIG note says to avoid overflow "More" tabs [V], and the older knowledge page lists Today / Experts / Reporters / Console. v1 has no Experts or Reporters browsing pages (CSV upload only), so More is a real destination, not an overflow menu **[R, owner can overrule]**.
- A skip link "Skip to main content" is the first focusable element.
- Offline: header and nav stay. Pages needing data show the offline pattern.

### Footer (`contentinfo`)

Desktop: in the page flow after `main`. iPhone: at the bottom of page content, above the tab bar, with bottom padding so the floating bar never covers it.

| Item | Visible text | Target |
|---|---|---|
| Link | How it works | `/how-it-works` |
| Link | Resources | `/resources` |
| Link | Guide | `/guide/` (static page outside the app; full navigation, not SPA) |
| Link | GitHub repo | `https://github.com/bambi-writer/news-pitch-desk` (opens in the same tab; text says nothing about a new tab) |
| Text | News data from GDELT | link text "GDELT" to `https://www.gdeltproject.org` (attribution) |
| Text | "Weather or beach safety? See weather.gov" | link text "weather.gov" to `https://www.weather.gov` |

- Links are 44 pt tall (padding). Separators are `aria-hidden`.
- Accessible names: "How it works", "Resources", "Guide", "GitHub repo", "GDELT", "weather.gov". Quartz: `getByRole('contentinfo').getByRole('link', {name: ...})`.
- The app shows no weather or beach-safety data. It only links out (recorded decision).

## 2. Today (`/`)

**Purpose:** the ranked list of live opportunities. Two taps to a draft: card, then **Draft pitch** [V].

### Layout

```
iPhone                                  Desktop
┌──────────────────────────────┐        two columns of cards (max 1100 wide),
│ Today                  (h1)  │        or one 720 column at 1024 [R: one column,
│ Updated 7:31 a.m. · 9 angles │        centered 720 reads best for a list]
│ [ Refresh ]                  │
│ ┌──────────────────────────┐ │
│ │ PORTS & SHIPPING · 86    │ │  beat + score (text)
│ │ Ports front-load imports │ │  headline (h2, wraps)
│ │ Reuters · 2 hours ago    │ │  outlet and age
│ │ Spiking now              │ │  why now
│ │ Angle: what holiday ...  │ │
│ │ Expert: A. Rivera        │ │  best match only
│ │ [ Draft pitch ]  Details›│ │
│ └──────────────────────────┘ │
│ ┌──────────────────────────┐ │
│ │ Flagged: not for pitching│ │  sensitive card
│ │ ...                      │ │
│ └──────────────────────────┘ │
└──────────────────────────────┘
```

Data: `GET /api/stories?view=today` → `[{id,title,url,outlet,beat,score,rank,sensitive,sensitiveReason,firstSeen,spiking}]`. Sorted by `rank` (the server order). Sensitive stories stay in the list, after the score order, so the owner knows about them.

### Components

| Component | Content | Accessible name / role |
|---|---|---|
| Page title | "Today" | `heading` level 1 "Today" |
| Status line | "Updated 7:31 a.m. · 9 angles" | `role="status"` (live), announces the count after a refresh only |
| Refresh | Button "Refresh" | `button` "Refresh" |
| Card | `article` (opaque content surface, not glass) | `article` named by its headline (`aria-labelledby`) |
| Card headline | Story title, wraps, links to the story detail | `link` named by the headline text; this is tap one |
| Beat and score | "Ports & shipping · Score 86" (text) | Read as text |
| Why now chip | "Spiking now" when `spiking`, else "New today" if first seen today, else empty | Text |
| Outlet and age | "Reuters · 2 hours ago" | Text; the age is in a `<time>` element |
| Angle | From the first angle (the list endpoint has no angle text: see request below) | Text |
| Draft pitch | Button on non-sensitive cards. Opens the Draft page and starts the draft | `button` "Draft pitch" with `aria-label` "Draft pitch: {headline}" (starts with the visible text, WCAG 2.5.3) |
| Details | Link "Details" | `link` "Details: {headline}" |
| Sensitive badge | Icon + "Flagged: not for pitching" (+ `sensitiveReason` on its own line when present) | Text. **No Draft button, no Draft link** on the card; Details link still works |

- **Tone check (caution) stories (Wave 4, CR-4):** when the API returns `caution: true`, the card shows a neutral badge **"Tone check"** in the beat line and one line under the headline: **"Tone check: data or policy angle only."** The story stays pitchable, so Draft pitch stays. It is not the Flagged badge, not red, and not hidden. Text is the signal, never colour alone. Needs `caution` and `cautionReason` from the stories endpoints.
- If the top expert is not cleared (needs coaching, instructor), the line reads "Expert: A. Rivera (Needs coaching first)" so the owner knows before she taps. The label text comes from the server.
- Score text: "Score 86". Color of the beat tag is decoration; the beat name is always text.
- Sensitive card also shows the label "Sensitive" before the beat. It is not hidden, not dimmed below 4.5:1 contrast.
- The whole card is not one giant link (nested interactive elements are an a11y problem). The headline is the link; Draft pitch and Details are separate controls.
- **Request for Jade (endpoint):** the card needs the first angle text, top expert name and a why-now label. If `GET /api/stories?view=today` stays as in the plan (no angle or expert), the card shows headline, outlet, beat, score, why-now and Draft pitch only, and the angle and expert show on the Story page. Tell Diamond which; spec below shows the full card when the fields exist and hides the lines when they don't.

### States

| State | Copy | Notes |
|---|---|---|
| Loading | 4 skeleton cards | `aria-busy`. Hidden status text "Loading…" |
| Success | Cards as above | |
| Empty | Title "Quiet so far". Body "No strong angles yet. The next scan runs at 2:30 p.m." (next 30-minute run is the data refresh; 2:30 p.m. is the next digest) with button **Refresh** | The tab stays [V]. Next time comes from a constant client side [U: Pearl computes it from the digest slots] |
| Error | Banner "Couldn't load today's stories. Try again." with **Try Again** | Single alert region |
| Feed delayed | Banner "News feed delayed. Retrying at 3:30 p.m." above the list; cards from the last good scan still show | Info banner, `role="status"` |
| Offline | Banner "You're offline. Showing what was loaded before." if loaded this visit; otherwise empty-offline: "You're offline. Today needs a connection." | |
| 401 / 403 | Shared patterns | |
| Drafts used up | Draft pitch fails with the server's cap message (see Draft page) | |

### Gestures

Pull to refresh [R]. No swipe actions in v1 (no Mark pitched endpoint). **[R, later]** swipe actions "Mark pitched" and "Not a fit" when the API supports them.

## 3. Story detail (`/stories/:id`)

**Purpose:** show why the story matters and who to offer, then draft.

Data: `GET /api/stories/:id` → `{story, angles[], experts[{id,name,title,department,expertise,matchReason}], reporters[{name,outlet,tier,known,sourceUrl}], wsj:{priority:true,…}}`.

### Layout (iPhone, top to bottom, importance order [V])

```
‹ Today                               back (visible button)
Ports front-load imports ahead...     h1
Reuters · 2 hours ago · Read story    outlet, age, external link
Ports & shipping · Score 86 · Spiking now
[ Draft pitch ]                        primary, full width, near the top (not buried)

Angle                                  h2
  One-sentence angle. Why now.
  (more angles listed if present)

Faculty expert                         h2
  A. Rivera, Associate Professor, Supply chain
  Why: publishes on port logistics...
  [ expert card, one per match, max 3 ]

Reporters                              h2
  Top priority   The Wall Street Journal
  (WSJ row first, always)
  Name · Outlet · [New to you]  · Read their story
  ...
```

Desktop: two columns. Left: angle and expert. Right: reporters. Draft pitch stays at the top of the left column.

### Components

| Component | Copy | Accessible name / notes |
|---|---|---|
| Back | "Today" with chevron | `link` "Back to Today" (visible text "Today" is contained) |
| Title | Story title | `heading` level 1 |
| Read story | "Read story" | `link` "Read story at {outlet}"; opens the publisher page; external |
| Draft pitch | "Draft pitch" | `button` "Draft pitch". Not present for a sensitive story. Opens the Draft page and starts the draft |
| Angle | h2 "Angle" | `region` via heading. Plain text. If `angles` is empty: "No angle yet." |
| Expert card | Name, title, department, expertise, "Why: {matchReason}" | `article`, `heading` level 3 = name. No email or phone, ever |
| Expert empty | "No faculty match yet. Upload faculty in More." with link **Upload experts** | `link` "Upload experts" |
| WSJ row | First in the list. Badge "Top priority" + text "The Wall Street Journal" (outlet) | `listitem` first. Badge text "Top priority" |
| Reporter row | Name, outlet, tier label (see below), source link "Read their story" | `listitem` |
| New to you badge | Text "New to you" when `known:false` | Never colour only |
| Reporter empty | "No reporters found yet. The Wall Street Journal is still worth a look." (WSJ always shown, so this shows when the list has only WSJ: no extra line; only if the whole list is empty) | |
| Reporter note | One line under the list: "Names and outlets only. Find contact details in your own sources." | Text; the app never shows emails or phones |

- **Tone check (CR-4):** for a caution story, a warning banner sits above Draft pitch: **"Tone check: data or policy angle only. Keep it factual."** plus `cautionReason` on its own line when present. Draft pitch stays.
- **Expert status chip (CR-1/CR-7):** each expert card shows a text chip from the server: "Ready", "Needs coaching first", "Instructor – your call", "Rank unknown – your call". Never colour only.
- Tier label text: tier 0 "Top priority", tier 1 "National", tier 2 "Trade", tier 3 "Florida" **[R: Charlene confirms the tier names and numbers]**. Show the label as text on every row, plain.
- Sensitive story: a banner at the top replaces Draft pitch: "Flagged: not for pitching." plus `sensitiveReason`. Experts and reporters sections are hidden, because there is nothing to offer. Back link still works.
- "Draft pitch" tap goes to `/stories/:id/draft` and starts the draft [R; see section 4].

### States

| State | Copy |
|---|---|
| Loading | Skeleton for title, angle block, two expert cards, three reporter rows |
| Not found (404) | Title "Story not found". Body "It may have aged out. Go back to Today." Button **Open Today** |
| Error | Banner "Couldn't load this story. Try again." with **Try Again** |
| Offline | "You're offline. This needs a connection." with **Try Again** (Try Again disabled until online is detected is NOT used; the button stays enabled and repeats the offline banner if still offline) |
| Sensitive | As above |
| No experts / no reporters | Rows above |
| 401 / 403 | Shared patterns |

## 4. Draft pitch (`/stories/:id/draft`)

**Purpose:** show a draft the owner reviews and emails herself. Nothing leaves the app. **The words "Send" and "Sent" must never appear on this page**, in visible text, accessible names, titles or test ids.

Data: `POST /api/pitch-drafts` → `202 {jobId}`; poll `GET /api/jobs/:id`; the result is `{subject, body, followUp}`. A sensitive story → 409.

### Layout

```
‹ Story                                back link
Draft pitch                            h1
For: Ports front-load imports...       story title, one line
┌ Status ──────────────────────────┐
│ Drafting… usually about 10 seconds   [ Stop ]  (while working)
└──────────────────────────────────┘
Subject                                 h2
  [ subject text, selectable ]   [ Copy subject ]
Body                                    h2
  [ body, about 120 words, selectable ]  [ Copy body ]
Follow-up                               h2 (only if followUp exists)
  [ text ]                               [ Copy follow-up ]
[ Open in my email ]                    primary
[ Redo ]
This app only drafts. Review it, then email it yourself from your own mail app.
```

### Components and accessible names

| Component | Copy | Accessible name / notes |
|---|---|---|
| Back link | "Story" | `link` "Back to story" |
| Title | "Draft pitch" | `heading` level 1 |
| Status line | See states | `role="status"` (polite). Announces "Draft ready" once at the end, not per word [V] |
| Stop | "Stop" | `button` "Stop". Visible only while drafting. Stops polling and discards the pending result |
| Subject | Text in a plain block (not an editable field; the owner edits in her mail app) | `heading` level 2 "Subject", then text |
| Copy subject | "Copy subject" | `button` "Copy subject". Success text "Subject copied" in `role="status"` |
| Body | Plain text, line breaks preserved (`white-space: pre-wrap`) | `heading` level 2 "Body" |
| Copy body | "Copy body" | `button` "Copy body". Success "Body copied" |
| Copy follow-up | "Copy follow-up" | `button` "Copy follow-up" (only when present) |
| Open in my email | "Open in my email" | `link` (an `<a href="mailto:...">`) styled as a button; accessible name "Open in my email". Built locally from subject and body only: `mailto:?subject=...&body=...` with `encodeURIComponent`. **No recipient**: the app has no reporter email. No data goes to a server |
| Redo | "Redo" | `button` "Redo". Starts another draft (counts toward the daily cap) |
| Footnote | "This app only drafts. Review it, then email it yourself from your own mail app." | Linked to the buttons with `aria-describedby` |
| Placeholders | The model may leave `[confirm]` where a credential is unknown. Show those as plain text, and add a line under Body: "Check every [confirm] before you use this." (only when `[confirm]` appears) | |

- **Mail link length:** some mail apps cut very long `mailto:` links. If the encoded link is over 1,800 characters [U: confirm on iPhone Mail and Gmail], hide **Open in my email** and show "This draft is too long for one tap. Use Copy subject and Copy body." Drafts are about 120 words, so this should be rare.
- **Copy** uses the clipboard API; if it fails (permission, old browser), select the text and say "Press and hold to copy." in the status region.
- The draft is not stored by the browser beyond this visit (in memory only; reload shows the Idle state, not the old draft) **[R, owner decision: the server may keep job results for a short time]**.
### 4a. Problems, warnings, options and "Draft Anyway" (Wave 4: CR-2, CR-4, CR-8)

The job result is `{subject, body, followUp, warnings[], problems[]}`. The page must show both lists. Server strings are technical, so map the known ones to plain words and show the rest. No word "send" or "sent" ever reaches the page: filter server text, and Charlene rewords "before you send" to "before you use it" at the source.

**When `problems` is not empty (CR-2):**
- Status (`role="status"`): **"Draft needs fixes. Read the notes below first."** (replaces "Draft ready…").
- Warning banner above Subject, heading **"Fix before using"**, one bullet per problem:
  - missing subject: "There's no subject line."
  - missing body: "There's no body."
  - subject too long: "The subject is too long."
  - body too long (N words, limit M): "The body is N words. The limit is M."
  - quotation: "It has a quotation. Quotes need the expert's approval, so replace each one with a placeholder."
  - unsupported claim: "It makes a claim without a source. Reword it."
  - exclusive: "It offers an exclusive. That's your decision, so remove it or confirm it."
  - anything else: the server text.
- **Open in my email** is hidden. A secondary button **Use Anyway** shows it and sets the status "OK. Check the notes above first." (the seen gate). **Redo** becomes primary. Copy subject and Copy body stay.

**When only `warnings` exist:** an info block titled **"Before you use it"** with one bullet per warning. Status stays "Draft ready. Review it, then email it yourself from your own mail app." Mapping: exclamation mark → "Remove the exclamation mark. AP style."; missing signature → "Add your name at the end."; N bracket items → "N items in [brackets] need confirming before you use this."; tone check → keep the server text; expert status → "Your call: {label}. Check with the expert before you use this."

Placeholders (`/\[(confirm|quote)[^\]]*\]/i`) are underlined as well as bracketed. The block is a `region` named "Notes about this draft".

**Options (CR-8):** a disclosure button **Options** (collapsed) sits above the main button when idle and above Redo after a result. It holds:
- **Expert**: native select labelled "Expert". First option "Best match (default)", then the story's experts as "A. Rivera · Ready", "B. Chen · Needs coaching first", "C. Lee · Instructor – your call".
- **Style**: radio group "Style": "Full (about 120 words)", "Quick note (shorter)", "Push-ahead (for a story that has already run)". Word limits [U: Charlene confirms].
- Choices post `expertId` and `variant` (`full`, `quick`, `push_ahead`). They are never remembered between visits.

**Expert not cleared (`expert_not_ready`):** the page stays on this state, not the generic failure. Warning banner: **"{Name} isn't cleared for media yet: {label}. FAU policy asks you to decide."** Buttons **Pick Another** (opens Options, focuses Expert) and **Draft Anyway** (same expert and style, `allowFlagged:true`). Helper text tied by `aria-describedby`: **"Your call. The draft will say this expert needs a check."** Draft Anyway is offered only after this refusal, never by default. The result then shows the "Your call: {label}…" warning and does not block the mail link (the owner chose).

**No expert at all:** show the server message ("Upload your faculty list first, or no expert matches this story.") with link **Upload experts** to `/more/experts`; no retry.

**Failures keep the server's reason (D-3):** show the job's plain `message` (daily limit, flagged, busy) instead of "Couldn't draft this one". Use the generic line only when no message arrives.

- Entry: from Today or Story the tap on **Draft pitch** goes here and starts one job. Reload or Back to this route with no job in memory shows Idle with the button **Draft pitch** (never starts a second job on its own, because each draft counts toward the 10 a day cap) [R].

### States

| State | What the owner sees | Copy |
|---|---|---|
| Idle (arrived without a job) | Button "Draft pitch" | "Ready when you are." |
| Starting | Status | "Starting…" |
| Working | Status plus Stop | **"Drafting… usually about 10 seconds."** After 30 seconds: "Still drafting. Hang on a moment." |
| Success | Subject, Body, buttons | "Draft ready. Review it, then email it yourself from your own mail app." |
| Stopped | Idle state | "Stopped. Nothing was drafted." |
| Cut short (max tokens, if the job result says so) | Draft plus inline note | "This draft was cut short. Try Redo." (no Continue button in v1) |
| Busy (model overloaded) | Banner with **Try Again** | "Claude is busy right now. Try again in a minute." |
| Daily draft cap reached (409/429 with cap message) | Inline banner, no button | "You've used today's 10 drafts. More tomorrow." **[U: the exact server message and status]** |
| AI paused (usage limit) | Inline banner, no retry | "AI paused: monthly limit reached." |
| Sensitive story (409) | Replaces the page body | Title "Not for pitching". Body "This story is flagged as sensitive, so there's no draft." Link **Back to Today** |
| Job failed | Banner | "Couldn't draft this one. Try again." with **Try Again** |
| Offline | Banner; buttons that call the server stay enabled and repeat the banner | "You're offline. Drafts need a connection." Copy and Open in my email still work on a draft already on screen |
| 401 / 403 | Shared patterns. Unsaved draft stays in memory until log in again (auth-screens section 9) | |

## 5. Coming up (`/coming-up`)

**Purpose:** things scheduled soon (FRED data releases and the holiday-shopping calendar) so the owner can push ahead and plan weekend and Sunday Wrap-up angles.

Data: `GET /api/coming-up` → `[{date,title,beat,source,hooks[],suggestedExperts[]}]`.

### Layout

Grouped by date headings ("Tomorrow", "Fri, Dec 18", "Next week"), each item a card:

```
Coming up                              h1
Releases and dates worth planning around.
Fri, Dec 18                            h2 (date group)
┌──────────────────────────────────┐
│ Consumer Price Index · Inflation │  title (h3) · beat
│ Source: FRED   [Scheduled release] │
│ Hooks: grocery costs; ...        │  list
│ Experts to ask: A. Rivera        │  names only, from suggestedExperts
└──────────────────────────────────┘
```

| Component | Copy | Notes |
|---|---|---|
| Title | "Coming up" | `heading` level 1 |
| Intro | "Releases and dates worth planning around." | One line |
| Date group | "Today", "Tomorrow", then "Fri, Dec 18" | `heading` level 2 |
| Item | Title, beat, source label "FRED" or "Calendar" as text, hooks as a bulleted list, "Experts to ask" names | `article` with `heading` level 3 |
| Source chips | "Scheduled release" (FRED) or "Seasonal" (calendar). Text, not colour | |
| Draft from here | none in v1 | **[R, later]** |

States:

| State | Copy |
|---|---|
| Loading | 3 skeleton cards |
| Empty | Title "Nothing scheduled". Body "No releases or dates in the next 14 days." (days window is the server's) |
| Error | "Couldn't load what's coming up. Try again." with **Try Again** |
| Feed delayed | "Release dates are delayed. Retrying at 3:30 p.m." [U: only if FRED fails] |
| Offline | "You're offline. Coming up needs a connection." |
| 401 / 403 | Shared patterns |

Holiday shopping is the only seasonal calendar entry in v1 (owner decision).

## 6. Agents (`/agents`, `/agents/:name`, `/agents/history`)

Visible only when `GET /api/console/agents` answers 200. For a `user`, the item is absent from the nav. If a signed-in person visits `/agents` anyway and the endpoint answers 403, show "No access yet" (auth-screens section 7). Never a teaser.

### 6a. Agent list (`/agents`)

Data: `GET /api/console/agents` → `[{name, displayName, model, modelId, personality, knowledgeFolder}]` (13 agents).

```
Agents                                 h1
Chat with the team. Changes only go live when you approve them.
[ History ]                            link
┌─ Jasper ───────────────────────┐
│ orchestrator · Opus            │   name, role id, model alias
│ opus 4.x (modelId text)        │   model id as small text
│ "personality text..."          │
│ Knowledge: knowledge/orchestrator/
│ [ Chat ]                       │
└────────────────────────────────┘
```

| Component | Copy | Accessible name |
|---|---|---|
| Title | "Agents" | `heading` level 1 |
| Intro | "Chat with the team. Changes only go live when you approve them." | |
| Agent card | `article` with `heading` level 2 = displayName | |
| Details | Role id (`name`), "Model: Opus" (alias) plus `modelId` in smaller text, personality text, "Knowledge folder: knowledge/orchestrator/" | Text |
| Chat | "Chat" | `link` (styled as a button) "Chat with {displayName}" (visible text "Chat" is contained). Opens `/agents/:name` |
| History | "History" | `link` "History" |
| Waiting count | Banner "2 changes are waiting for you." with link **Review** when proposals exist | `role="status"`; link "Review" opens the newest waiting proposal |

States: Loading (skeleton, 6 cards), Empty (cannot happen; if `[]`: "No agents found. Try again later." with **Try Again**), Error ("Couldn't load the team. Try again."), Offline ("You're offline. Agents need a connection.").

Model cost note on screen? No. It is in the handoff to the owner only.

### 6b. Chat (`/agents/:name`)

```
‹ Agents                       back link
Chat with Jasper               h1
orchestrator · Opus
┌ log ───────────────────────────┐   role="log", aria-live="polite"
│ You: ...                       │
│ Jasper: ...                    │
│ ┌ Proposal card ─────────────┐ │
│ └────────────────────────────┘ │
└────────────────────────────────┘
Message                                 label
[ multi-line field ]       [ Stop ] or [ Ask ]
```

| Component | Copy | Accessible name / notes |
|---|---|---|
| Back | "Agents" | `link` "Back to Agents" |
| Log | Messages as `article` items, each starts with a visually visible speaker label ("You", "Jasper") | `log` named "Conversation". `aria-live="polite"`. **Announce each finished message once**, not each token: stream into an element that is `aria-hidden` while streaming, then reveal and announce on `done` [V] |
| Message field | Label "Message" (always visible), hint "Ask or give a task" | `textbox` "Message". Enter adds a line on iPhone; the button submits. Cmd/Ctrl+Enter submits on desktop |
| Ask | "Ask" | `button` "Ask". Disabled when empty or while streaming |
| Stop | "Stop" | `button` "Stop". Replaces Ask while streaming. Aborts the request; partial text stays, marked "Stopped." |
| Typing | Status "Jasper is writing…" | `role="status"` |

States:

| State | Copy |
|---|---|
| Empty | "Say what you need. Jasper can propose changes, but nothing goes live until you approve." |
| Working | "{displayName} is writing…" with Stop |
| Stream error | Inline "Something went wrong. Try again." with **Try Again** (repeats the last message) |
| AI paused | In chat, **"AI paused: monthly limit reached."** No retry button [V] |
| Daily AI budget used | "Today's AI budget is used up. It resets at midnight ET." No retry button **[U: exact server wording]** |
| Too many messages (rate limit) | "Too many messages. Wait a minute, then try again." |
| Console off (kill switch) | "The Agent Console is turned off." No chat field |
| Offline | Banner "You're offline. Chat needs a connection."; typed text kept |
| 401 / 403 | Shared patterns |

### 6c. Proposal card (in chat, and at `/agents/proposals/:id`)

Appears when the stream delivers a `proposal` event. Order: **diff first** [V], then path, then the agent's own words labelled as unchecked.

```
┌ Proposal ────────────────────────────┐
│ Proposed change                      │  h3
│ File: src/content/how-it-works.md    │
│ 1.2 KB · 3 lines added, 1 removed    │
│ Changes to review                    │  label, focusable region
│ ┌──────────────────────────────────┐ │  monospace, scrolls
│ │ - old line                       │ │  "-" removed
│ │ + new line                       │ │  "+" added
│ └──────────────────────────────────┘ │
│ Saphire says (not checked):          │
│ "Tighten the intro copy"             │
│ [ Review ]        [ Reject ]         │
└──────────────────────────────────────┘
```

| Component | Copy | Accessible name / notes |
|---|---|---|
| Card | `article` | Named "Proposed change to {path}" |
| Diff | Plain text lines; `+` and `-` markers and the words "added" / "removed" in a hidden prefix per line for screen readers; colour only supports | `region` named "Changes to review", `tabindex="0"`, scrollable |
| Summary line | "src/content/how-it-works.md · 1.2 KB · 3 lines added, 1 removed" | Text |
| Agent description | "{displayName} says (not checked): {summary}" and the rationale below it | Text. The label says it is the agent's claim |
| Review | "Review" | `button` "Review". Opens the Approve sheet (6d). Disabled with the reason below when the proposal is not `pending` |
| Reject | "Reject" | `button` "Reject". No step-up. Result banner "Rejected. Nothing was changed." |
| Status chip | "Waiting for you", "Approved", "Rejected", "Expired", "Already changed" | Text |

Why a separate Review button? The card's own primary action opens the full-height sheet; Approve itself lives only in the sheet, behind the code field (one place to approve).

Proposal states:

| State | Copy |
|---|---|
| Pending | "Waiting for you" with Review and Reject |
| Expired (more than 24 hours) | "Expired. Ask {displayName} to propose it again." Review disabled |
| Committing | "Already being approved." |
| Committed | "Approved. The site will update in about a minute." with **View commit** link |
| Rejected | "Rejected. Nothing was changed." |
| Stale | "This file changed. Ask the agent to redo the change." |
| Refused | "Not allowed. This file can't be changed from the console." (path refused) |
| Path refused at proposal time | The agent gets the error; the card is not shown. The chat shows the agent's own correction |

### 6d. Approve sheet (reuse `knowledge/ux-designer-apple-hig/examples/approve-sheet-microcopy.md`, as updated by auth-screens section 10)

Modal sheet, large detent, focus trapped, one sheet at a time [V]. No tab bar behind it (hidden for modals [V]). Swipe down or Escape cancels; nothing to save.

Order (top to bottom):

1. **Title:** "Review change".
2. **File line:** path, size, lines added and removed.
3. **Diff:** the full diff, "Changes to review" region.
4. **Agent says (not checked):** the summary and rationale.
5. **Footnote (always visible, linked to Approve with `aria-describedby`):** "Approving puts this change on the live site right away. You can undo it with a Netlify rollback." (plus, as in the example, the revert reminder: "After a rollback, ask an agent to undo the file so the change doesn't come back.")
6. **Code field:** label "6-digit code", helper "Enter the 6-digit code from your authenticator app." Field attributes and copy are in auth-screens section 10a. No timer, no auto-clear.
7. **Buttons:** **Cancel** (leading) and **Approve** (trailing, prominent). No "Done" and no "Back" on the sheet [V].

Accessible names: `dialog` named "Review change"; Cancel `button` "Cancel"; Approve `button` "Approve" with description "Approving puts this change on the live site right away."; code `textbox` "6-digit code".

Approve flow in the browser: Approve → `stepUp(proposalId, code)` (Garnet's `src/auth/stepup.js`) → `POST /api/console/proposals/:id/approve` with `{proposalId, contentHash, stepUpToken}` only.

State table (all copy final; the code rows are auth-screens section 10a):

| State | Copy |
|---|---|
| Idle | Approve disabled until 6 digits |
| Checking | Button "Approving…", field read-only |
| Wrong or expired code | "That code didn't work. Enter the current code from your app." |
| Too many tries | "Too many tries. Wait a minute, then try again." |
| No authenticator | "Approve needs two-step login. Set up an authenticator app first." with **Set Up**; Approve disabled |
| Success | Sheet closes; inline success banner "Approved. The site will update in about a minute." with **View commit** |
| Already in progress (409) | "This change is already being approved." |
| File changed (409 stale) | Alert: title "This file changed", message "Someone edited it after the proposal was made. Ask the agent to redo the change.", buttons **Close** and **Ask Again** |
| Expired (24 hours) | "This proposal expired. Ask {displayName} to propose it again." |
| Path refused | "Not allowed. This file can't be changed from the console." |
| Monthly limit reached | "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st." |
| Busy | "Busy. Nothing was changed. Try again in a minute." |
| Console off | "The Agent Console is turned off. Nothing was changed." |
| Session expired | Close the sheet; session-expired screen (auth-screens section 9); after log in reopen the proposal with "Nothing was approved." |
| Offline | In-sheet banner "You're offline. Connect to approve." Approve disabled |

**Pre-checks when the sheet opens (Wave 4, D-9).** Do not wait for a failed try:
- No verified authenticator (`getTwoStepStatus()` is "off"): replace the code field with **"Approve needs two-step login. Set up an authenticator app first."** and a **Set Up** link to `/two-step`. Approve stays visible and disabled, with `aria-describedby` pointing at that sentence. Cancel and the diff still work.
- Offline: banner in the sheet, **"You're offline. Connect to approve."**, Approve disabled.
- "Needs a fresh code" ([U], auth-screens 10a): show **"For your security, log out and log in again, then approve."** with a **Log Out** button.
- Initial focus goes to the sheet title (so the diff is read first), then Tab reaches the diff region, the code field, Cancel and Approve.

### 6e. History (`/agents/history`)

`GET /api/console/history`. List of entries: what happened (Approved, Rejected, Expired), file path, time, actor ("you" for the owner's own, never an email), and **View commit** for approved ones.

| State | Copy |
|---|---|
| Title | "History" (`h1`), back link "Agents" |
| Empty | "Nothing yet. Approved and rejected changes show up here." |
| Loading, Error, Offline, 401/403 | Shared patterns |

## 7. How it works (`/how-it-works`)

**Purpose:** a short, plain explanation in the owner's words. Source: `src/content/how-it-works.md` (Charlene), rendered at build time by Pearl's mini renderer (headings, paragraphs, lists, safe links). The content is static, so the page works offline from the app shell [R].

- `h1` "How it works". Content headings are `h2` and below.
- Suggested sections for Charlene: What the app watches; How a story gets a score; What "Flagged: not for pitching" means; How experts and reporters are matched; What the digests are; What the app never does (it never emails a pitch).
- A back link is not needed (it is a top-level page); the footer link and header nav stay.

| State | Copy |
|---|---|
| Loading | None (static) |
| Missing content | "This page isn't ready yet." with link **Open Today** |

## 8. Resources (`/resources`)

**Purpose:** a short list of official links. `h1` "Resources". Each link is a real link; link text describes the destination. External links open in the same tab.

The exact list (Pearl's brief):

| Link text | URL |
|---|---|
| Netlify docs | https://docs.netlify.com |
| Supabase docs | https://supabase.com/docs |
| Anthropic docs | https://docs.claude.com (or docs.anthropic.com) |
| GDELT | https://www.gdeltproject.org |
| FRED API docs | https://fred.stlouisfed.org/docs/api |
| Resend docs | https://resend.com/docs |
| GitHub repo | https://github.com/bambi-writer/news-pitch-desk |
| Netlify MCP docs | https://mcp-api.netlify.app/ |
| Guide | `/guide/` (this site) |

- Group as two headings: "Tools we use" (the first six) and "Project" (GitHub repo, Netlify MCP docs, Guide). Each group is a list.
- Anthropic: Pearl picks one host and uses it in both places [U: confirm which host answers].
- Accessible names equal the link text, so Quartz can use `getByRole('link', {name: 'Netlify docs'})`.
- Intro line: "Official documentation for the tools behind this app."
- Offline: static page; works if the shell is cached. Links show "You're offline." only when tapped without a connection (browser behaviour; no extra UI).

## 9. More (`/more`)

**Purpose:** setup and account in one place. Plain list; each row is a link or button, 44 pt tall.

```
More                                   h1
Setup                                  h2
  Upload experts                  ›    link
  Upload reporters                ›    link
Account                                h2
  Two-step login                  ›    link  (status: "On" or "Not set up")
  Install on your phone           ›    link  (see section 12)
Help                                   h2
  How it works                    ›
  Resources                       ›
  Guide                           ›
You're signed in as name@fau.edu       caption (own email only)
[ Sign out ]
```

| Row | Copy | Accessible name |
|---|---|---|
| Upload experts | "Upload experts", caption "Faculty list as a CSV file" | `link` "Upload experts" |
| Upload reporters | "Upload reporters", caption "Names and outlets as a CSV file" | `link` "Upload reporters" |
| Two-step login | "Two-step login" with status text "On" or "Not set up" | `link` "Two-step login, On" |
| Install | "Install on your phone" (hidden when already installed/standalone) | `link` "Install on your phone" |
| Help rows | "How it works", "Resources", "Guide" | Same as footer |
| Sign out | "Sign out" | `button` "Sign out". Opens the confirmation in auth-screens section 11 |

- No "Alerts" settings in v1: digest times are fixed (7:30 a.m., 2:30 p.m., Sunday 5 p.m. ET). A line under Help: "Digests arrive at 7:30 a.m. and 2:30 p.m. ET, and a Sunday 5 p.m. wrap-up." as a caption [R].
- No push notifications in v1 (owner scope cut). No "Get alerts" button.

States: Loading (rows render immediately; two-step status shows "Checking…" then resolves), Error on the status ("Can't check" in place of On/Not set up), Offline (rows work; uploads show the offline banner on their pages).

### 9a. Upload experts (`/more/experts`)

Flow: **pick file → preview → confirm → result**. CSV text only, up to 1 MB. `POST /api/experts/import` returns `{imported, rejected[]}`. Columns follow `docs/templates/experts-template.csv`: `name, title, department, profile_url, email, phone, expertise, beats, media_ready, media_bio, notes`.

```
‹ More                                 back
Upload experts                         h1
Faculty list as a CSV file.            
Save Excel files as CSV first. (File > Save As > CSV)
Columns: name, title, department, profile_url, email, phone, expertise, beats, media_ready, media_bio, notes
Contact details stay private. They are stored behind your login and are never emailed.
[ Choose file ]                        button, accepts .csv
```

Step 2, preview (client side only, before anything is uploaded; no server round trip):

```
faculty.csv · 48 KB · 112 rows         
Check these before you import.
┌ preview table (first 10 rows) ────────────────────────┐
│ Row  Name        Title      Department  Media ready    │
│ 2    J. Example  Professor  Marketing   no             │
│ ...                                                    │
└───────────────────────────────────────────────────────┘
3 rows need attention                  (list, each: "Row 14: name is missing")
[ Cancel ]                      [ Import 109 ]
```

| Component | Copy | Accessible name / notes |
|---|---|---|
| Choose file | "Choose file" | `button` "Choose file"; real `<input type="file" accept=".csv,text/csv">` with an associated label "Faculty CSV file" |
| File summary | "{name} · {size} · {n} rows" | `role="status"` when it appears |
| Preview table | `table` with `caption` "Preview of the first 10 rows", header cells `scope="col"`. Contact columns (email, phone, notes) are not shown in the preview | Scrolls horizontally inside its own container only on iPhone, never the page |
| Problems list | "{n} rows need attention" then a list "Row 14: name is missing" | `heading` level 2 "Needs attention" |
| Cancel | "Cancel" | `button` "Cancel". Clears the file from memory |
| Import | "Import 109" (count of good rows) | `button` "Import 109 rows"; hidden label start "Import" is contained. Disabled while uploading. Disabled with a message when the file has no good rows |
| Result | "Imported 109. 3 skipped." | `role="status"`. Then the rejected rows table: Row, Reason |
| Done | "Done" does not exist; the result screen offers **Upload More** and **Open Today** | |

States:

| State | Copy |
|---|---|
| Idle | As above |
| Reading file | "Reading file…" |
| File too large (over 1 MB) | "That file is over 1 MB. Split it into smaller files and try again." |
| Wrong type | "Choose a CSV file. In Excel, use File > Save As > CSV." |
| Missing columns | "This file is missing a column: name. Check the column names against the list above." |
| Empty file | "That file has no rows." |
| Importing | Button "Importing…", file read-only |
| Server rejected rows | Result table of `rejected[]` with reasons from the server, shown as text |
| Import error | "Couldn't import. Nothing was saved. Try again." with **Try Again** |
| Offline | "You're offline. Connect to import." Choose file still works; Import repeats the banner |
| 401 / 403 | Shared patterns |
| Success | "Imported 109. 3 skipped." and a note "Experts marked media ready can be matched to stories." |

Privacy note on the page (visible): "Contact details stay private. They're stored behind your login and are never put in an email."

### 9b. Upload reporters (`/more/reporters`)

Same flow and names as 9a, with these differences:

- Title "Upload reporters". Caption "Names and outlets as a CSV file."
- Columns: **[U: Jade defines the reporter CSV columns; assumed `name, outlet, beats, notes`, with no email or phone columns, per the "names, outlets and bylines only" rule]**. If a file contains email or phone columns, the preview shows "Email and phone columns are ignored." and they are dropped on the server.
- Input label "Reporter CSV file". Result text "Imported 40. 2 skipped."
- Copy line: "Names and outlets only. The app doesn't collect email addresses or phone numbers."
- TV bookers and producers are added by CSV too (no add-one-by-one form in v1).

## 10. Offline page (`public/offline.html`, Pearl)

Static page; no data, no inline script or style, links `/app.css`. Shown when a page request fails with no network.

```
News Pitch Desk                        wordmark (text)
You're offline                         h1
Pitch Desk needs a connection to show stories.
Connect to Wi-Fi or cellular data, then try again.
[ Try Again ]                          a link to "/" styled as a button
```

- `h1` "You're offline". Body line 1: "Pitch Desk needs a connection to show stories." Line 2: "Connect to Wi-Fi or cellular data, then try again."
- Button **Try Again** is a link to `/` (a plain link works with no script). Accessible name "Try Again".
- No stories, no experts, no reporter names, no sign-in state.
- `<title>`: "Offline · News Pitch Desk". `lang="en"`.

## 11. Install hint (Pearl: `src/pwa/install-hint.js`)

Not at launch, not an alert. A dismissible inline card at the bottom of Today, above the footer, and a row in More ("Install on your phone"). Hidden when the app is already running as an installed app (standalone). Shown at most once per week after Dismiss **[R]**; the More row always works.

| Case | Copy | Actions |
|---|---|---|
| iPhone, Safari | "Put Pitch Desk on your Home Screen. Tap Share, then Add to Home Screen." | **Dismiss** |
| iPhone, in-app browser (Gmail, Outlook, others) | "Open this page in Safari to install it." | **Open Browser**, **Copy link**, **Dismiss** |
| Android, install available | "Install Pitch Desk for one-tap access." | **Install**, **Dismiss** |
| Android, install not available | "Open the browser menu and choose Install app or Add to Home screen." | **Dismiss** |
| Desktop browser with install support | "Install Pitch Desk as an app." | **Install**, **Dismiss** |
| Already installed | Nothing shown. More row hidden | |
| After Copy link | "Link copied. Paste it in Safari." (`role="status"`) | |
| After Update available (service worker) | Toast "Update available." with **Reload**; stays until used | `role="status"` |

- Card is `region` named "Install". Dismiss is a `button` "Dismiss" (44 pt). Install is a `button` "Install". No push-permission prompt exists in v1.
- Wording, for the iPhone case: the Share icon is shown as text "Share" (icon is `aria-hidden`).
- `beforeinstallprompt` is Android and desktop Chromium only; iPhone shows the hint only [V, pwa-install-and-push].
- Shown after the owner has signed in once; never on auth screens.

## 12. Test hooks for Quartz (accessible names, summary)

Use `getByRole` with these names (visible text is always contained in the accessible name):

| Where | Role and name |
|---|---|
| Header | `banner`; `navigation` "Main"; links "Today", "Coming up", "Agents" (name may add ", 2 waiting"), "More" |
| Footer | `contentinfo`; links "How it works", "Resources", "Guide", "GitHub repo", "GDELT", "weather.gov" |
| Today | `heading` 1 "Today"; `button` "Draft pitch: {headline}" on non-sensitive cards; text "Flagged: not for pitching" on sensitive cards; no Draft button inside a flagged `article` |
| Story | `heading` 1 = title; `button` "Draft pitch"; headings "Angle", "Faculty expert", "Reporters"; text "Top priority" on the first reporter row (WSJ); text "New to you" on unknown reporters |
| Draft | `heading` 1 "Draft pitch"; buttons "Copy subject", "Copy body"; link "Open in my email"; button "Redo"; button "Stop" while working. **No element with the text "Send" or "Sent" anywhere** |
| Coming up | `heading` 1 "Coming up"; headings per date |
| Agents | `heading` 1 "Agents"; one `article` per agent, `heading` 2 = displayName; links "Chat with {displayName}" (links styled as buttons) |
| Chat | `log` "Conversation"; `textbox` "Message"; buttons "Ask", "Stop" |
| Proposal | `article` "Proposed change to {path}"; `region` "Changes to review"; buttons "Review", "Reject" |
| Approve sheet | `dialog` "Review change"; `textbox` "6-digit code"; buttons "Cancel", "Approve" |
| How it works / Resources | `heading` 1 "How it works" / "Resources"; Resources links by name (section 8) |
| More | `heading` 1 "More"; links "Upload experts", "Upload reporters", "Two-step login, On"; button "Sign out" |
| Uploads | `button` "Choose file"; `table` captioned "Preview of the first 10 rows"; buttons "Cancel", "Import 109 rows" |
| Offline page | `heading` 1 "You're offline"; link "Try Again" |
| Install | `region` "Install"; buttons "Install", "Dismiss" |

## 13. Focus order and accessibility checks (all pages)

- Focus order follows reading order: skip link, header or nav, `h1`, page content, footer. On iPhone the tab bar is last in the DOM but visually at the bottom; it sits after `main` and before `contentinfo`'s bottom padding so reading order still makes sense [R].
- Floating glass tab bar never covers focus: `scroll-padding-bottom` equals the bar height plus the safe area (WCAG 2.4.11).
- Sheets and dialogs trap focus and restore it to the opener on close [V].
- Streaming text announced once per finished message. Draft ready announced once.
- Diffs use `+` and `-` markers and hidden "added" / "removed" text.
- Reduce Motion and Reduce Transparency: handled by Saphire's tokens; the spec uses no motion-only meaning.
- No flashing. No auto-playing content. No time limits other than the session rules (auth-screens section 9).

## 13a. Sunday Wrap-up email: sensitive headlines (owner decision CR-13, 2026-12-13)

The Sunday 5 p.m. ET Wrap-up email DOES list sensitive stories, so the owner knows what she is skipping. Content rules for Jade and Charlene (email layout is opaque, real text, high contrast):
- A separate section with the heading **"Not for pitching"**, after Pitched, Not a fit, Missed and the push-aheads. Intro line: **"These stories are flagged as sensitive. Don't pitch them. Let them go."**
- Each item: headline and outlet, plus the flag reason as plain text. Nothing else: **no angle, no expert, no reporters, no Draft link, no push-ahead.** The link goes to the publisher page only if the owner wants it; no link to the app's draft route.
- Marker is the word "Flagged" before each headline, not colour or an icon alone.
- Caution (tone check) stories are not listed here. They stay in their normal sections with the label "Tone check: data or policy angle only."
- The section is omitted when nothing was flagged (no empty heading).
- The email still carries no faculty contact details and no reporter notes. The owner has confirmed that tragic headlines leave the login inside this email.
- Plain-text part carries the same section and wording.

In the app, the same stories already show on Today with "Flagged: not for pitching" and no Draft button (section 2), so nothing changes there.

## 14. Handoffs, open questions and risks

**For Saphire:** classes needed by this spec: header, tab bar, card, badge (sensitive, "Top priority", "New to you", status chips), buttons (primary, secondary, text link, destructive), sheet, banner (info, success, error), form field, chat log, diff view, skeleton, table (preview), list rows (More), install card, toast. All content cards are opaque; only header, tab bar and sheet chrome use glass.

**For Pearl:** routes: `/`, `/coming-up`, `/stories/:id`, `/stories/:id/draft`, `/agents`, `/agents/history`, `/agents/:name`, `/agents/proposals/:id`, `/how-it-works`, `/resources`, `/more`, `/more/experts`, `/more/reporters`, plus the auth routes in auth-screens section 15. Uploads preview is client side (no server dry run).

**For Jade (requests):**
1. `GET /api/stories?view=today` should also return the first angle text, top expert name and a why-now label, so the card can show them in one request (or Pearl makes N detail calls, which is worse on a phone).
2. A dry-run (`?dryRun=1`) on the import endpoints is optional; the preview is built in the browser without it.
3. Define the reporter CSV columns.
4. Say which status and message the draft cap (10 a day) returns.

**For Charlene:** tier names (Top priority, National, Trade, Florida), `src/content/how-it-works.md` sections, reporter CSV columns.

**For Garnet:** the More row "Two-step login" reads status from the same call the setup screens use.

**Open questions for the owner:**
1. Is a four-item nav (Today, Coming up, Agents, More) OK, with Experts and Reporters reached through More uploads only?
2. After the "Draft pitch" tap, should a draft start at once (fewest taps, uses one of 10 daily drafts) or after a second tap on the Draft page? This spec starts at once.
3. Should "Open in my email" open with no recipient? The app doesn't hold reporter emails, so the owner adds the address herself.
4. Is "No push notifications in v1" still right? (The install hint has no push prompt.)

**Risks:**
- `mailto:` length limits and clipboard behaviour in iPhone in-app browsers are **[U]**. Verify on a real iPhone (Mail, Gmail) and Android (Gmail).
- The Today card needs more fields than the list endpoint in the plan returns; without them, cards show less than the earlier example wireframe.
- Draft cap, AI-paused and budget messages depend on server wording and statuses that are **[U]** until Jade and Topaz publish them.
- Five agents use Opus, which costs about twice Sonnet per chat message. The shared daily AI budget still applies. This is a cost note for the owner, not on screen.
- Hiding "Agents" until the endpoint answers 200 means a brief nav change after first load. Reserve the space (no layout shift) or show the final nav after the role check, before the first paint of the page [R].
