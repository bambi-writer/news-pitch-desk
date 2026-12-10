# GDELT DOC 2.0 API (our news source; replaces Open-Meteo)

Source (retrieved 2026-12-10): https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/
Endpoint: `https://api.gdeltproject.org/api/v2/doc/doc`. No key.

## Parameters we use
- `query` is the search string.
  - Quoted phrases, `OR` inside parentheses, and `-` to exclude.
  - Operators: `domain:` (suffix match), `domainis:` (exact), `sourcecountry:`, `sourcelang:`, `theme:` (GKG themes), `tone<`/`tone>`.
- `mode=artlist` returns a list of articles. Other modes, such as `timelinevolinfo` and `tonechart`, are charts.
- `format=json`. The API sets CORS `Access-Control-Allow-Origin: *`, but **we still call it only from Functions**.
- `maxrecords` defaults to **75** and can go up to **250** (artlist and image modes only).
- `timespan` narrows the window back from now, as minutes, hours, days, weeks or months. The **minimum is 15 minutes** (e.g. `15min`, `24h`, `1d`, `1w`). Without it the API searches the **last 3 months**.
- `startdatetime` and `enddatetime` take `YYYYMMDDHHMMSS` and must fall within the last 3 months.
- `sort` defaults to relevance. Use `datedesc` for newest first (also `dateasc`, `tonedesc`, `toneasc`).

## artlist JSON shape
`{"articles":[{"url","url_mobile","title","seendate":"20261210T141500Z","socialimage","domain","language","sourcecountry"}]}`

There is no byline and no article body. Reporters come from our outlet list and the owner's notes, not from GDELT.

## Behaviour to code for
- **Rate:** about one request every 5 seconds [U: community-observed, not in the blog post]. We make ≤5 requests per scan, run in sequence with a gap.
- **Errors arrive as HTTP 200 with a plain-text or HTML body** (e.g. "Your search contained a phrase that was too short"). Always check `content-type` and `JSON.parse` defensively.
- 429 or 5xx means back off and retry once, then mark the beat "stale" and carry on.
- Treat an empty result as `{}` or `{"articles":[]}`.
- **Attribution:** credit "GDELT Project" with a link in the app's About screen.

## Our query pattern (see docs/02-news-data-gdelt.md)
Each beat is an OR-group of phrases plus `sourcelang:english`. Beats are batched into 2 groups (A/B) per run. Use `timespan=12h` for twice-daily runs and `sort=datedesc`.
