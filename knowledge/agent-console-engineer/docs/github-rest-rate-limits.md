# GitHub REST API rate limits (for Topaz)

Source (retrieved 2026-12-12): https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

- A personal access token (ours is fine-grained) gets **5,000 requests/hour**, shared with any app acting for the same user. Unauthenticated requests get 60/hour per IP.
- Secondary limits:
  - At most 100 concurrent requests.
  - At most 900 points/minute per REST endpoint: GET costs 1 point; PUT, POST, PATCH and DELETE cost 5.
  - About **80 content-creating requests/minute and 500/hour**.
- Response headers: `x-ratelimit-limit`, `-remaining`, `-used`, `-reset` (UTC epoch seconds) and `-resource`. `GET /rate_limit` doesn't count against the primary limit.
- Over a limit you get **403 or 429**:
  - If `x-ratelimit-remaining` is 0, wait until `x-ratelimit-reset`.
  - If `retry-after` is present, wait that many seconds.
  - Otherwise wait at least 1 minute, then back off exponentially and give up after a few tries.
  - Continuing while limited can get the integration banned.

## For News Pitch Desk
- One GET per proposal (at proposal time, to capture `baseSha`) and one PUT per Approve; Approve itself makes no GET. Far under every limit.
- On 403 or 429, **do not auto-retry the commit**. Mark the proposal "not committed", show "GitHub is busy. Try Approve again in a minute," and write an audit entry.
- A 409 (sha conflict) is separate: mark the proposal `stale`; the agent re-reads the file and proposes again, so the owner reviews a new diff.
