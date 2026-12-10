# FRED API: release dates (for scheduled economic data)

Source (retrieved 2026-12-10): https://fred.stlouisfed.org/docs/api/fred/releases_dates.html
Endpoint: `https://api.stlouisfed.org/fred/releases/dates`

- Required: `api_key` (a 32-character key; env var `FRED_API_KEY`).
- `file_type=json`.
- `realtime_start` and `realtime_end` (YYYY-MM-DD) set the date window.
- **`include_release_dates_with_no_data=true`** is needed to see **future** release dates. Without it, only past dates with data come back. This is how we plan push-aheads (CPI, jobs report, housing starts).
- `order_by=release_date`, `sort_order=asc`, `limit` (1–1000).
- Response: `{"release_dates":[{"release_id":10,"release_name":"Consumer Price Index","date":"2026-12-16"}, ...]}`
- Release IDs we watch [U: confirm IDs against /fred/releases before launch]:
  - 10 = Consumer Price Index
  - 50 = Employment Situation
  - 27 = New Residential Construction (housing starts)
  - 53 = Gross Domestic Product
- FRED asks that you not exceed reasonable use. Fetch once a day and cache in Blobs.
