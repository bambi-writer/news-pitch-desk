---
name: external-api-integration
description: "Integrating GDELT, FRED, Resend and optional OpenAlex safely: endpoints, rate limits, backoff, fixtures, attribution. Use for any outside data service code or review."
user-invocable: false
---

# Outside data services

**GDELT DOC 2.0** (no key) [V/V2]: `https://api.gdeltproject.org/api/v2/doc/doc?query=…&mode=ArtList&format=json&maxrecords=250&timespan=45min&sort=DateDesc`.
- Unpublished rate limit ("one every 5 seconds"; 429s seen even at 30 s): **≤ 5 requests per 30-min run, ≥ 6 s apart**: 2 beat-group ArtList queries, 1 national-outlets query, 2 rotating TimelineVol.
- Check `Content-Type` before parsing (errors can come as HTTP 200 HTML). On 429/non-JSON: stop the run, record it, back off 30→60→120 min, show "News feed delayed".
- No bylines: reporters come from article page metadata (JSON-LD `author.name`, meta tags), fetched only for high-scoring stories, 8 s timeout, 1 MB cap, cached, robots-aware.
- **Attribution required:** cite and link the GDELT Project in the UI.

**FRED** (`FRED_API_KEY`) [V]: `fred/releases/dates?file_type=json&include_release_dates_with_no_data=true&sort_order=asc&realtime_start=<today>` for upcoming release dates; one call per week (Sunday job). Map `release_id` → beat **[U: IDs]**.

**Resend** (`RESEND_API_KEY`) [V]: free plan 3,000 emails/month, 100/day. Send only to `ALERT_EMAIL_TO`. Retry 429/5xx with backoff.

**OpenAlex** (optional, `OPENALEX_API_KEY`, $1/day free) [V]: enrich uploaded faculty with topics; owner confirms ambiguous matches.

**Not used:** Open-Meteo / weather data. No rip-current or weather proxy; link to weather.gov if ever relevant.

Every integration ships with recorded fixtures and a mock for tests (skill `testing-automation`).
