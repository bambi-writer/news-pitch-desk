# 03 · Experts (FAU directory upload + OpenAlex) and reporters (bylines)

Evidence legend: **[V]** primary docs, **[V2]** secondary, **[R]** recommendation, **[U]** unverified.

## Part A: Faculty experts

**Owner decision (2026-12-10):** the expert list comes from the college's own **faculty directory on the FAU (Florida Atlantic University) website**, which the owner uploads. OpenAlex becomes an optional **enrichment** that adds research topics and recent publications to each person. The owner's list is the source of truth: only people on it are ever suggested.

### A1. Upload from the faculty directory **[R]**
- **Experts → Import** screen accepts a **CSV/Excel file** (one row per faculty member). Template: [`templates/experts-template.csv`](templates/experts-template.csv) (one fictional sample row).
- Columns: `name` (required), `title`, `department`, `profile_url` (FAU directory page), `email` (FAU address, optional), `phone` (optional), `expertise` (semicolon-separated keywords copied from the directory, e.g. `supply chain; port logistics; tariffs`), `beats` (beat ids from `config/beats.json`, optional: the app suggests them from `expertise`), `media_ready` (yes/no, default **no**), `media_bio` (two lines), `notes`.
- Import shows a preview with errors (missing names, unknown beat ids, duplicate names) before saving. Re-importing **updates by `profile_url` or name** rather than duplicating, and never overwrites owner-edited fields (media-ready, bio, notes) without asking.
- When `beats` is blank, Haiku maps `expertise` keywords to beats once at import; the owner confirms. A single "Add expert" form covers one-off additions.
- **Storage:** experts live in the `experts` Blobs store behind the owner login, **not in the GitHub repo**, so faculty phone numbers and emails never become public.
- **Why upload instead of scraping the directory:** the owner already has the list; a scraper breaks whenever the university website changes; and the owner controls exactly who is included. A later "paste a directory page URL" helper is possible **[U]**: check the site's terms and robots.txt first.

### A2. Optional enrichment from OpenAlex

### Why OpenAlex
An open catalog of scholarly works, **authors**, institutions and topics **[V]**. All data is **CC0**: free to store, display and build on, commercially or not; attribution welcome ("Data from OpenAlex (openalex.org), CC0") **[V]**. Used here only to **add research topics** to people already on the owner's uploaded list.

### Access and cost **[V]**
- Free account → **API key with $1 of usage per day**, resets at midnight UTC, no payment method. New accounts spend the first $1 slower (up to $0.10 per 5 minutes).
- "The free $1 is one per person or organization": one key for the app.
- A typical filtered list call costs on the order of **$0.0001** **[V2]** (shown in the openalexR client's response metadata). Enriching a full faculty list costs fractions of a cent.
- Store the key as `OPENALEX_API_KEY` (Functions scope). How the key is passed (query param vs header) → check OpenAlex's Authentication page **[U]**.

### Queries
Authors are filterable by **`last_known_institutions.id`** (also `.ror`), **`topics.id`**, `works_count`, `summary_stats.h_index`, and more; there is a `search` parameter for names **[V]** (OpenAlex Authors reference).

```
1. Find the institution ID once:
   GET https://api.openalex.org/institutions?search=<university name>
   → save to config/institution.json   (e.g. "I123456789" and ROR)

2. Optional: list FAU business-topic authors to spot faculty missing from the upload (owner reviews; never auto-added):
   GET https://api.openalex.org/authors
       ?filter=last_known_institutions.id:I123456789,topics.id:T…|T…
       &per_page=100
```

- OpenAlex works at the **university** level, not the college. Filter to business-school faculty by **topics** in business, economics, finance, marketing, operations/supply chain, management, accounting **[R]**. Build the beat → topic-ID map once by searching `/topics?search=supply chain` etc. and saving IDs into `config/beats.json` **[R]**.
- Each author record carries topics with counts/shares, works count, h-index and recent affiliation **[V]**. Exact JSON shape to be confirmed on a live response **[U]**.
- **Disambiguation is imperfect**: a professor can appear as two author records, or a namesake can appear **[R]**. The owner's **Media-ready** curation is the safety net; also allow a manual "add expert" with an OpenAlex ID or ORCID.
- Run **on demand** from the Experts screen ("Enrich with research topics") as a background job (doc 08); no weekly schedule needed.

- With an uploaded list, enrichment means matching each uploaded name to an OpenAlex author at FAU (`last_known_institutions.id` = FAU's ID, found once with `/institutions?search=Florida Atlantic University` **[U: ID not yet looked up]**) and saving topics + 3 recent paper titles. Ambiguous matches go to the owner to confirm or skip.

### Owner-curated fields **[R]**
`mediaReady` (default **false**: nobody is pitched until the owner opts them in), `mediaBio` (2 lines), `preferredBeats`, `blackoutDates`, `notes`. Never invent credentials in pitches; use the uploaded directory fields, OpenAlex fields + mediaBio only.

## Part B: Reporters from bylines

### The gap
GDELT's article lists have **no author field** **[V]**. Bylines must be read from the article pages.

### Byline extraction **[R]**, standard web metadata; reliability **[U]**
For each article on a story that scores above threshold (not every article):
1. `GET` the article URL from a background function with a clear User-Agent naming the app, a timeout of about 8 s, max 1 MB read.
2. Extract, in order of preference:
   - JSON-LD `<script type="application/ld+json">` → `author.name` (NewsArticle schema)
   - `<meta name="author">`, `<meta property="article:author">`, `<meta name="byl">` / `parsely-author` / `sailthru.author`
   - Visible byline selectors (`[rel=author]`, `.byline`) as last resort
3. Normalize: strip "By", split multiple authors, drop non-person values (outlet names, "Staff", "Associated Press" → record as *wire*), title-case.
4. Store only **name, outlet domain, article URL/title/date, inferred beat**. **No article text, no emails or phone numbers.**

Expect failure on paywalled, script-rendered or bot-blocking sites **[U]**. Track success rate per domain in `runs`; show "byline unavailable" rather than guessing. Respect `robots.txt` for the fetcher's user agent and cache per URL so each article is fetched at most once **[R]**.

### Building the reporter file
- Record key: `slug(name)@domain`. If the same person appears at two outlets (job change), keep both; the owner can merge.
- Per reporter: `beats{beat: count}`, `recentStories[]` (last 20), `firstSeen`, `lastSeen`, `nationalTier` (from `config/outlets.json`: national, trade, regional, local).
- **Suggestion ranking for a story:** (1) bylined on this story's articles, (2) wrote on this beat in the last 30 days, weighted by count and recency, (3) outlet tier, (4) *Cultivating* star as a tiebreaker boost. The owner always sees **New** reporters alongside known ones.
- **Relationship tracker** on starred (*Cultivating*) reporters: notes, last contact date, next follow-up, "their last 5 stories". An optional weekly "you haven't contacted X in 30 days and they just wrote about inflation" nudge **[R]**.

### National outlets (`config/outlets.json`) **[R]**
**Owner-confirmed outlets (2026-12-10).** National: CNN, The New York Times, The Washington Post, The Wall Street Journal, CBS News, ABC News, NBC News, NPR, AP, Reuters, Bloomberg, CNBC. Trade: FreightWaves, Skift, Ad Age, Bisnow, American Banker, HousingWire, CoStar, Realtor.com, Homes.com. Florida: Sun Sentinel, Miami Herald.

```json
{
  "national": ["cnn.com", "nytimes.com", "washingtonpost.com", "wsj.com", "cbsnews.com", "abcnews.go.com",
               "nbcnews.com", "npr.org", "apnews.com", "reuters.com", "bloomberg.com", "cnbc.com"],
  "trade":    ["freightwaves.com", "skift.com", "adage.com", "bisnow.com", "americanbanker.com",
               "housingwire.com", "costar.com", "realtor.com", "homes.com"],
  "florida":  ["sun-sentinel.com", "miamiherald.com"]
}
```

Trade coverage by beat: FreightWaves → supply chain & ports; Skift → tourism & hospitality; Ad Age → marketing tactics; Bisnow and CoStar → commercial real estate; American Banker → banking; HousingWire, Realtor.com and Homes.com → housing & real estate. Dynamic pricing has no dedicated trade outlet; it is covered through retail, travel and national business desks.

Notes on the real-estate sites **[U]**:
- **CoStar** news is largely for subscribers, so automated byline reading may fail; the app then shows "byline unavailable — open article".
- **Realtor.com** and **Homes.com** are mostly listing sites with news and research sections. Only their news/research articles are useful; ignore URLs that look like property listings. Their **economists and research teams** are often quoted, so treat them as reporters *and* as people who shape the housing story.
- Homes.com is owned by CoStar Group **[U]**, so the two may share coverage.

The national-outlets GDELT query (doc 02 §3) covers the national list; trade and Florida outlets come through the beat queries and are boosted in ranking. If a beat's trade outlet rarely appears, add a rotating trade-domain query on spare runs **[R]**.

- Reporters at `national` outlets rank first in suggestions; `trade` reporters are often the easiest door to a beat; `florida` outlets suit local angles.
- **Paywalls:** NYT, WSJ, WaPo and Bloomberg often block or paywall automated page fetches, so byline extraction may fail there more than elsewhere **[U]**. When it fails, the app still lists the story, shows "byline unavailable — open article", and lets the owner add the reporter with one tap.
- **TV networks (CNN, CBS, ABC, NBC):** web articles carry bylines, but on-air segments are booked by **producers and bookers**, who rarely have bylines. The reporter file lets the owner add a producer manually and link them to the outlet and beat **[R]**.

### Wire services
AP/Reuters bylines often run on hundreds of local sites. Collapse syndicated copies to the originating outlet where the byline/canonical URL shows it, so a wire reporter isn't counted 50 times **[R]**.

## Part C: Privacy and ethics **[R]**
- Reporters' names and bylines are public professional information; keep it to that. No scraping of personal contact details or social profiles.
- Faculty: the uploaded directory data is the college's own public information; keep phone/email in Blobs behind the login, not in the repo; inform faculty, honor opt-outs, `mediaReady` defaults to false.
- Owner notes about reporters are personal working notes. Remember that at a public university, stored notes may be public records **[U]**, so write them accordingly.
