// Decide whether to retry a failed Claude API call, per platform.claude.com/docs/en/api/errors
// and /api/rate-limits. Returns { retry, waitMs, ownerMessage }.
export function retryDecision({ status, headers = {}, errorType, message = "" }, { attempt = 1, maxAttempts = 2, msLeft = 60_000 } = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const busy = "Claude is busy. Try again in a minute.";
  // Our own $10/month spend cap (owner 2026-12-13): HTTP 400 invalid_request_error, no retry-after. Never retry.
  if (status === 400 && /specified (workspace )?API usage limits/i.test(message))
    return { retry: false, waitMs: 0, ownerMessage: "AI paused: monthly limit reached" };
  // A 429 with no retry-after is not our cap (that is the 400 above); don't loop on it.
  if (status === 429 && h["retry-after"] === undefined)
    return { retry: false, waitMs: 0, ownerMessage: busy };
  if (h["x-should-retry"] === "false") return { retry: false, waitMs: 0, ownerMessage: busy };
  const retryable = status === 429 || status === 529 || status >= 500 || errorType === "overloaded_error";
  if (!retryable || attempt >= maxAttempts) return { retry: false, waitMs: 0, ownerMessage: retryable ? busy : "Something went wrong. Nothing was changed." };
  const ra = Number(h["retry-after"]);
  const waitMs = Number.isFinite(ra) && ra >= 0 ? ra * 1000 : Math.min(8000, 500 * 2 ** (attempt - 1));
  if (waitMs + 5000 > msLeft) return { retry: false, waitMs: 0, ownerMessage: busy }; // keep 5 s to reply inside the 60 s function
  return { retry: true, waitMs, ownerMessage: null };
}
