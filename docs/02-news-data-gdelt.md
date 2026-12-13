# 02 · News data: GDELT DOC 2.0 API

Evidence legend: **[V]** primary GDELT docs, **[V2]** reputable secondary guide citing primary docs, **[R]** recommendation, **[U]** unverified.

## 1. Why GDELT

| Option | Verdict |
|---|---|
| **GDELT DOC 2.0** | **Use.** Free, **no key, no account**; near-real-time global online news; full-text query with operators; article lists *and* coverage-volume timelines for spike detection. **[V]/[V2]** |
| NewsAPI.org free "Developer" plan | **Reject.** Articles arrive **24 h late**, 100 requests/day, and the plan "cannot be used in a staging or production environment (including internally)". **[V]** (newsapi.org/pricing). Paid starts at $449/month. |
| Other commercial news APIs (NewsData.io, GNews, WorldNews, Perigon, …) | Free tiers exist with delays or non-commercial terms **[V2]**; not needed for v1. Keep as fallback. |
| Outlet RSS feeds | Possible fallback for national business desks **[U]**; no research done. |

## 2. Endpoint and parameters

`GET https://api.gdeltproject.org/api/v2/doc/doc?query=…&mode=ArtList&format=json&maxrecords=250&timespan=1h&sort=DateDesc`

| Parameter | Use | Source |
|---|---|---|
| `query` | Phrases in quotes, OR-groups in parentheses, `-` to exclude; operators `sourcecountry:`, `sourcelang:`, `domain:`/`domainis:`, `theme:` (GKG themes), `near20:`, `tone<`/`tone>` | [V] |
| `mode` | `ArtList` (articles), `TimelineVol` / `TimelineVolRaw` (coverage volume), `TimelineTone`, … | [V] |
| `format` | `json` (also CSV, RSS, JSONFeed for ArtList) | [V] |
| `maxrecords` | default 75, **max 250** | [V2] |
| `timespan` | relative window, e.g. `30min`… `24h`, `7d`; **minimum 15 minutes** | [V2] |
| `startdatetime`/`enddatetime` | absolute window `YYYYMMDDHHMMSS` | [V2] |
| `sort` | `DateDesc`, `DateAsc`, `ToneDesc`, `ToneAsc`, `HybridRel`; relevance by default | [V2] |

- ArtList covers the **last 3 months** of articles; timelines reach back to 2017. **[V]/[V2]**
- Coverage spans 65 languages via machine translation; use `sourcelang:english` and `sourcecountry:US` (or FIPS code) to focus on U.S. national press. **[V]**
- ArtList items carry the article **URL, title, source country, language, publication/seen date and social image** **[V]**. Exact JSON key names (e.g. `seendate`, `domain`, `socialimage`) should be confirmed from a live response **[U]**. **No author/byline field**, so reporters come from doc 03.
- `TimelineVol` reports volume as a **percentage of all monitored coverage** per time step (day/hour/15 min), not raw counts. That makes it suitable for spike detection without worrying about weekend dips. **[V]**

## 3. Rate limits: the main engineering constraint

- GDELT rate-limits without publishing a number. A 429 response body reads: **"Please limit requests to one every 5 seconds"**, and points high-volume users to bulk datasets. **[V2]**
- A developer guide reported **429s even at 30-second spacing from one machine**, with **no `Retry-After` header**. **[V2]**
- Invalid requests can return **HTTP 200 with an HTML/text error** instead of JSON. Check `Content-Type` before parsing. **[V2]**
- Netlify Functions run on shared cloud IP ranges, so other tenants' traffic may count against "us" **[U]**. Expect intermittent 429s.

Design rules **[R]**:
1. **≤ 5 GDELT requests per run, ≥ 6 s apart**, run every 30 min (≈ 240 requests/day).
2. Per run: **two ArtList queries**, one per beat group in `beats.json` (group A economy & money, group B industry & consumer). Each is an OR-group of that group's core terms with `sourcelang:english sourcecountry:US`, `timespan=45min`, `maxrecords=250`, `sort=DateDesc`. Twelve beats in one query would be too long and 250 results too few. Assign beats afterwards with keyword rules + Haiku.
2b. **One national-outlets ArtList query** per run: the same beat terms (alternating group A/B) restricted to the national domains in `config/outlets.json` (`(domainis:nytimes.com OR domainis:wsj.com OR …)`). Without it, hundreds of local sites can crowd national stories out of the 250-result cap. Whether GDELT accepts an OR-list of `domainis:` this long is **[U]**; fall back to two shorter lists on alternating runs.
2c. **Rotate** `TimelineVol` across beats (2 beats per run), so each of the 12 beats' spike baselines refreshes about every 3 hours.
3. On 429/non-JSON: stop the run, record it in `runs`, show "News feed delayed" in the UI, back off exponentially across runs (30 → 60 → 120 min, reset on success).
4. Cache everything; never re-query the same window.
5. Keep queries short. If a combined query gets too long, split beats across alternating runs.

## 4. Beat configuration **[R]**

`config/beats.json` (editable by agent *proposals*, doc 06). **Owner-confirmed beats (2026-12-10):** supply chain, ports & shipping, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, banking. Search terms below are a starting point **[R]**, to be tuned with real results.

```jsonc
[
  // ── Query group A: economy & money ──
  { "id": "economy", "label": "Economy", "group": "A",
    "terms": ["recession", "GDP", "\"jobs report\"", "unemployment", "\"Federal Reserve\"", "\"interest rates\""] },
  { "id": "inflation", "label": "Inflation & prices", "group": "A",
    "terms": ["inflation", "CPI", "\"consumer prices\"", "\"cost of living\"", "\"grocery prices\""] },
  { "id": "banking", "label": "Banking", "group": "A",
    "terms": ["\"bank failure\"", "\"bank earnings\"", "\"regional banks\"", "\"credit card debt\"", "\"lending standards\"", "FDIC"] },
  { "id": "real_estate", "label": "Real estate", "group": "A",
    "terms": ["\"real estate market\"", "\"home prices\"", "realtor", "\"property insurance\""] },
  { "id": "housing", "label": "Housing", "group": "A",
    "terms": ["\"housing market\"", "\"mortgage rates\"", "\"housing affordability\"", "rent", "\"housing starts\""] },
  { "id": "commercial_real_estate", "label": "Commercial real estate", "group": "A",
    "terms": ["\"commercial real estate\"", "\"office vacancy\"", "\"office space\"", "\"retail space\"", "\"warehouse space\""] },

  // ── Query group B: industry & consumer ──
  { "id": "supply_chain", "label": "Supply chain", "group": "B",
    "terms": ["\"supply chain\"", "tariff", "freight", "\"shipping costs\"", "shortage", "logistics"],
    "exclude": ["-blockchain"] },
  { "id": "ports", "label": "Ports & shipping", "group": "B",
    "terms": ["\"port congestion\"", "\"port strike\"", "longshoremen", "dockworkers", "\"container rates\"", "\"freight rates\"", "\"cargo volume\"", "\"Panama Canal\"", "\"Suez Canal\"", "\"front-loading\"", "\"Port of Los Angeles\"", "\"Port of Long Beach\"", "\"Port Everglades\"", "PortMiami", "\"Port Tampa Bay\"", "JAXPORT"],
    "exclude": ["-Ukraine", "-Russia", "-Gaza", "-killed"] },
  { "id": "dynamic_pricing", "label": "Dynamic pricing", "group": "B",
    "terms": ["\"dynamic pricing\"", "\"surge pricing\"", "\"price gouging\"", "\"ticket prices\"", "shrinkflation", "\"algorithmic pricing\""] },
  { "id": "marketing", "label": "Marketing tactics", "group": "B",
    "terms": ["\"marketing campaign\"", "advertising", "\"Super Bowl ad\"", "rebrand", "boycott", "influencer", "\"holiday sales\"", "\"consumer spending\""] },
  { "id": "tourism", "label": "Tourism", "group": "B",
    "terms": ["tourism", "\"travel demand\"", "\"cruise industry\"", "\"theme park\"", "airfare", "\"spring break\""] },
  { "id": "hospitality", "label": "Hospitality", "group": "B",
    "terms": ["hospitality", "\"hotel occupancy\"", "\"restaurant industry\"", "\"hotel rates\"", "tipping"] }
]
```

**Ports & shipping terms, revised 2026-12-13 [R].** *Live-test finding:* a real ArtList call (24 h, `sourcelang:english sourcecountry:US`) with the first draft of these terms returned **1 article**, an AP story on a Kyiv car bomb, which is off-beat and sensitive. It matched only the bare phrase `"port of"` (fixture: `knowledge/api-integration-expert/examples/fixtures/gdelt-artlist-live-2026-12-13.json`). *Rationale:* every term now names a business topic (congestion, rates, labor, canals, named ports), the generic `"port of"` and `"container ship"` (which also match war and accident stories) are gone, and the four `exclude` words keep war and death stories out before scoring. Named ports are spelled out (`"Port of Los Angeles"`) so no bare short phrase remains. Cruise-port business stays on the tourism beat (`"cruise industry"`); PortMiami and Port Everglades catch the Florida cruise-terminal angle here. Rules followed: quoted phrases, one OR group, single-word terms are 3+ characters. Faculty fit: supply chain, logistics and international business professors.
- **[U]** GDELT's maximum query length and exact minimum phrase length are not documented in our notes; the only evidence is the "phrase was too short" error. This group is about 16 terms (~330 characters with operators). If GDELT rejects it, split into two alternating runs: *core* (first 10 terms) and *named ports* (last 6) and keep the excludes on both.
- **[U]** Whether the exclusions drop real business stories (for example "Russia sanctions" shipping news) needs a week of live results; re-run the 24 h test and look at the first 20 titles before trusting the terms.
- Stories about port worker deaths, ship attacks or Red Sea or Suez conflict that still get through must be scored `sensitivity: "avoid"` and flagged, never pitched.

Florida hooks the scoring prompt should look for **[R]**: hurricanes & property insurance, South Florida housing and condo costs, PortMiami / Port Everglades / Palm Beach, cruise lines, Orlando theme parks, snowbird season, Florida banks.

## 5. Spike detection **[R]**

For beat *b*, take `TimelineVol` over 7 days at hourly resolution. Spike if the latest hour's value exceeds the trailing mean + 2.5 standard deviations *and* is at least 1.5× the same hour's 7-day median (to dampen daily cycles). Store per-beat baselines in Blobs. Tune thresholds with real data. This is a heuristic, not a verified method.

## 5b. Scheduled-news calendar (feeds the Sunday Wrap-up's "tie to this week" push-aheads)

**FRED release dates** **[V]** (fred.stlouisfed.org/docs/api/fred/releases_dates.html):

`GET https://api.stlouisfed.org/fred/releases/dates?api_key=…&file_type=json&include_release_dates_with_no_data=true&sort_order=asc&realtime_start=<today>&limit=200`

- Returns `release_id`, `release_name` and `date` for economic data releases. `include_release_dates_with_no_data=true` is what includes **future** release dates (the default `false` excludes them) **[V]**. FRED notes the dates come from the data sources and are not necessarily when data appears on FRED **[V]**.
- Needs a free FRED API key (`FRED_API_KEY`, a 32-character lowercase string) **[V]**; follow FRED's API terms of use **[U: not read]**.
- Keep a small allow-list mapping `release_id` → beat, e.g. Consumer Price Index → inflation; Employment Situation → economy; Gross Domestic Product → economy; Advance Retail Sales → marketing / dynamic pricing; New Residential Construction → housing; H.8 Assets and Liabilities of Commercial Banks → banking **[R]**. Release IDs to be looked up once **[U]**. FOMC meeting dates are not a FRED "release"; add them to `config/calendar.json` from the Federal Reserve's published calendar each year **[R]**.

**`config/calendar.json`** (owner-edited, also proposable by agents, schema-validated). **Owner decision (2026-12-10): the only seasonal peg is holiday shopping.** Dates shift each year, so set them annually:

```json
[
  { "start": "2027-11-01", "end": "2027-12-31", "beat": "marketing", "title": "Holiday shopping season",
    "keyDates": { "Black Friday": "2027-11-26", "Cyber Monday": "2027-11-29" },
    "angles": ["Dynamic pricing and doorbuster tactics: real deals or not?",
               "Holiday spending vs inflation and credit card debt",
               "Shipping deadlines and supply-chain strain",
               "Holiday travel and hospitality demand in Florida"],
    "recurring": "yearly" }
]
```

The holiday season touches several beats (marketing tactics, dynamic pricing, inflation, banking, supply chain, ports, tourism, hospitality), so during it the Sunday Wrap-up's "Coming up this week" lists its key dates. FOMC dates are not needed in this file; economic releases come from FRED.

One FRED call per week (in the Sunday job) is enough; it does not count against GDELT's limits.

## 6. Terms and attribution

GDELT's terms allow any use, including commercial, **provided the use cites the GDELT Project and links to its website** **[V2]** (citing gdeltproject.org/about). Show attribution in the footer and on the Today screen.

## 7. To verify during build **[U]**

Live JSON field names; behavior of very long OR queries; whether `sourcecountry:US` vs `sourcecountry:unitedstates` is preferred; real-world 429 frequency from Netlify; GDELT ingestion lag (how fast after publication an article appears).
