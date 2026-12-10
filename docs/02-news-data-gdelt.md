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
1. **≤ 4 GDELT requests per run, ≥ 6 s apart**, run every 30 min (≈ 200 requests/day).
2. Per run: **one combined ArtList query** for all beats (OR-group of each beat's core terms, `sourcelang:english sourcecountry:US`, `timespan=45min`, `maxrecords=250`, `sort=DateDesc`). Assign beats afterwards with keyword rules + Haiku. Then **rotate** `TimelineVol` across beats (2-3 beats per run), so each beat's spike baseline refreshes every couple of hours.
3. On 429/non-JSON: stop the run, record it in `runs`, show "News feed delayed" in the UI, back off exponentially across runs (30 → 60 → 120 min, reset on success).
4. Cache everything; never re-query the same window.
5. Keep queries short. If a combined query gets too long, split beats across alternating runs.

## 4. Beat configuration **[R]**

`config/beats.json` (editable by agent *proposals*, doc 06):

```jsonc
[
  { "id": "supply_chain", "label": "Supply chain",
    "terms": ["\"supply chain\"", "tariff", "\"port strike\"", "freight", "shipping costs", "semiconductor shortage"],
    "exclude": ["-\"blockchain\""],
    "openalexTopics": [],            // filled after doc 03 mapping
    "gkgThemes": [] },               // optional theme: filters, from GDELT's GKG theme lookup [V]
  { "id": "inflation", "label": "Inflation & prices", "terms": ["inflation", "CPI", "\"consumer prices\"", "\"cost of living\""] },
  { "id": "economy", "label": "Economy", "terms": ["recession", "GDP", "\"jobs report\"", "unemployment", "\"Federal Reserve\"", "\"interest rates\""] },
  { "id": "marketing", "label": "Marketing & consumer", "terms": ["\"consumer spending\"", "advertising", "\"brand\"", "\"Super Bowl ads\"", "boycott", "\"holiday sales\""] }
  // + real estate & insurance, entrepreneurship, AI in business, Florida economy …
]
```

Florida hooks worth adding **[R]**: hurricane season & insurance, tourism, housing costs, ports (Miami, Jacksonville, Tampa), citrus, space economy.

## 5. Spike detection **[R]**

For beat *b*, take `TimelineVol` over 7 days at hourly resolution. Spike if the latest hour's value exceeds the trailing mean + 2.5 standard deviations *and* is at least 1.5× the same hour's 7-day median (to dampen daily cycles). Store per-beat baselines in Blobs. Tune thresholds with real data. This is a heuristic, not a verified method.

## 6. Terms and attribution

GDELT's terms allow any use, including commercial, **provided the use cites the GDELT Project and links to its website** **[V2]** (citing gdeltproject.org/about). Show attribution in the footer and on the Today screen.

## 7. To verify during build **[U]**

Live JSON field names; behavior of very long OR queries; whether `sourcecountry:US` vs `sourcecountry:unitedstates` is preferred; real-world 429 frequency from Netlify; GDELT ingestion lag (how fast after publication an article appears).
