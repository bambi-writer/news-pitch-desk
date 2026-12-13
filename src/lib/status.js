// GET /api/status: feed delay, AI pause, draft cap. Failures are silent (the banner is optional).
export async function loadStatus(ctx) {
  try { return await ctx.api.get("/api/status", { signal: ctx.signal }); } catch { return null; }
}
export function statusBanners(st, apTime, nextScan) {
  const out = [];
  if (st?.newsFeedDelayed) out.push({ kind: "info", text: `News feed delayed. Retrying at ${endDot(apTime(nextScan()))}` });
  if (st?.aiPaused) out.push({ kind: "warning", text: "AI paused: monthly limit reached." });
  return out;
}
const endDot = (t) => (String(t).endsWith(".") ? String(t) : `${t}.`);
