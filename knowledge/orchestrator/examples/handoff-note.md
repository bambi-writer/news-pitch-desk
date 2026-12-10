# Example 2: An expert's handoff note (expert → orchestrator)

**From:** api-integration-expert · **Task:** GDELT beat fetcher

**Summary:** Added `fetchBeat()`, which builds the OR-query per beat, calls GDELT DOC 2.0 (artlist, json, datedesc, 12h) and de-duplicates by canonical URL. HTML-200 errors are reported, not thrown. On 429/5xx it retries once after 6 s, then marks the beat "stale".

**Files changed:**
- `netlify/functions/lib/gdelt.mjs`
- `netlify/functions/lib/gdelt.test.mjs`
- `fixtures/gdelt/*.json`

**Decisions:**
- ≤5 requests per scan, run in sequence (GDELT rate is about 1 per 5 s [U]).
- No bylines from GDELT. The reporter lookup stays in doc 03's flow.

**Open questions for the owner:** none.

**Risks:** GDELT has no SLA. If it is down, the morning digest says "news feed delayed" rather than sending nothing.

**Tests:** 6/6 pass on fixtures. No live calls in CI.

**Suggested next agent:** security-expert (outbound fetch + error handling review), in parallel with media-relations-strategist (check sample queries return on-beat stories).
