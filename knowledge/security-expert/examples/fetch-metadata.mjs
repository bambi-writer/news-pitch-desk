// Request-origin guard for state-changing routes (docs/11): Fetch Metadata, then Origin fallback.
// No CSRF token: auth is a bearer header, which browsers never attach automatically.
export function checkFetchMetadata(req, { siteOrigin }) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return { ok: true };
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" ? { ok: true } : { ok: false, reason: `sec-fetch-site=${site}` };
  if (req.headers.get("origin") !== siteOrigin) return { ok: false, reason: "bad-origin" };
  return { ok: true };
}
