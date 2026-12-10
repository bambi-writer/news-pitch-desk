# 03 · Experts (OpenAlex) and reporters (bylines)

Evidence legend: **[V]** primary docs, **[V2]** secondary, **[R]** recommendation, **[U]** unverified.

## Part A: Faculty experts from OpenAlex

### Why OpenAlex
An open catalog of scholarly works, **authors**, institutions and topics **[V]**. All data is **CC0**: free to store, display and build on, commercially or not; attribution welcome ("Data from OpenAlex (openalex.org), CC0") **[V]**. This replaces manually typing in faculty.

### Access and cost **[V]**
- Free account → **API key with $1 of usage per day**, resets at midnight UTC, no payment method. New accounts spend the first $1 slower (up to $0.10 per 5 minutes).
- "The free $1 is one per person or organization": one key for the app.
- A typical filtered list call costs on the order of **$0.0001** **[V2]** (shown in the openalexR client's response metadata). A weekly faculty refresh costs fractions of a cent.
- Store the key as `OPENALEX_API_KEY` (Functions scope). How the key is passed (query param vs header) → check OpenAlex's Authentication page **[U]**.

### Queries
Authors are filterable by **`last_known_institutions.id`** (also `.ror`), **`topics.id`**, `works_count`, `summary_stats.h_index`, and more; there is a `search` parameter for names **[V]** (OpenAlex Authors reference).

```
1. Find the institution ID once:
   GET https://api.openalex.org/institutions?search=<university name>
   → save to config/institution.json   (e.g. "I123456789" and ROR)

2. Pull candidate business experts (paginate):
   GET https://api.openalex.org/authors
       ?filter=last_known_institutions.id:I123456789,topics.id:T…|T…
       &per_page=100
```

- OpenAlex works at the **university** level, not the college. Filter to business-school faculty by **topics** in business, economics, finance, marketing, operations/supply chain, management, accounting **[R]**. Build the beat → topic-ID map once by searching `/topics?search=supply chain` etc. and saving IDs into `config/beats.json` **[R]**.
- Each author record carries topics with counts/shares, works count, h-index and recent affiliation **[V]**. Exact JSON shape to be confirmed on a live response **[U]**.
- **Disambiguation is imperfect**: a professor can appear as two author records, or a namesake can appear **[R]**. The owner's **Media-ready** curation is the safety net; also allow a manual "add expert" with an OpenAlex ID or ORCID.
- Refresh weekly via a scheduled function (≤ 30 s) that enqueues a background job (doc 08).

### Owner-curated fields **[R]**
`mediaReady` (default **false**: nobody is pitched until the owner opts them in), `mediaBio` (2 lines), `preferredBeats`, `blackoutDates`, `notes`. Never invent credentials in pitches; use OpenAlex fields + mediaBio only.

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

### Wire services
AP/Reuters bylines often run on hundreds of local sites. Collapse syndicated copies to the originating outlet where the byline/canonical URL shows it, so a wire reporter isn't counted 50 times **[R]**.

## Part C: Privacy and ethics **[R]**
- Reporters' names and bylines are public professional information; keep it to that. No scraping of personal contact details or social profiles.
- Faculty: public scholarly metadata; inform faculty, honor opt-outs, `mediaReady` defaults to false.
- Owner notes about reporters are personal working notes. Remember that at a public university, stored notes may be public records **[U]**, so write them accordingly.
