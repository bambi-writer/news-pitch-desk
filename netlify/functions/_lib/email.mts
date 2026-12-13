// Resend digest sender (doc 05 §5). The ONLY recipient is ALERT_EMAIL_TO from the environment, never from data (finding L4).
// News text is untrusted: everything is HTML-escaped. No faculty contact details or reporter notes ever go in an email.
import { ATTRIBUTION } from "./gdelt.mts";

export const RESEND_ORIGIN = "https://api.resend.com";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const safeUrl = (u: string) => { try { const p = new URL(u); return /^https?:$/.test(p.protocol) ? p.toString() : "#"; } catch { return "#"; } };

export function subjectFor(slot: string, date: string, items: { beat?: string }[] = [], beatLabels: Record<string, string> = {}) {
  if (slot === "sunday-wrapup") return `News Pitch Desk · Sunday Wrap-up · ${date}`;
  const name = slot === "morning" ? "Morning" : "Afternoon";
  if (!items.length) return `News Pitch Desk · ${name} · quiet so far`;
  const beats = [...new Set(items.map((i) => beatLabels[i.beat ?? ""] ?? i.beat).filter(Boolean))].slice(0, 3).join(", ");
  return `News Pitch Desk · ${name} · ${items.length} opportunit${items.length === 1 ? "y" : "ies"}${beats ? ` (${beats})` : ""}`;
}

export interface DigestItem { headline: string; outlet?: string; beat?: string; angle?: string; whyNow?: string; link: string; wsj?: boolean; expert?: string; reporters?: string[]; tone?: string; wsjReporter?: string }
// Items carry only headline, outlet, angle, why now and the in-app link. Expert names and reporter names are allowed by the caller; no contacts or notes.
export function renderDigest({ title, intro, items, appUrl, sections = [], highlight }: { title: string; intro?: string; items: DigestItem[]; appUrl: string; sections?: { heading: string; lines: string[] }[]; highlight?: DigestItem }) {
  const lines: string[] = []; const html: string[] = [];
  html.push(`<h1>${esc(title)}</h1>`);
  if (intro) html.push(`<p>${esc(intro)}</p>`);
  lines.push(title, "");
  if (intro) lines.push(intro, "");
  if (!items.length && !sections.some((s) => s.lines.length)) { html.push("<p>Quiet so far. Nothing new to pitch.</p>"); lines.push("Quiet so far. Nothing new to pitch."); }
  if (highlight) {
    const href = safeUrl(highlight.link);
    html.push(`<h2>WSJ reporter match</h2><p><a href="${esc(href)}">${esc(highlight.headline)}</a>${highlight.wsjReporter ? `<br>Reporter: ${esc(highlight.wsjReporter)}` : ""}${highlight.beat ? `<br>Beat: ${esc(highlight.beat)}` : ""}</p>`);
    lines.push("WSJ reporter match", `- ${highlight.headline}${highlight.wsjReporter ? ` (reporter: ${highlight.wsjReporter})` : ""}`, `  ${href}`, "");
  }
  const byBeat = new Map<string, DigestItem[]>();
  for (const it of items) byBeat.set(it.beat ?? "Other", [...(byBeat.get(it.beat ?? "Other") ?? []), it]);
  for (const [beat, list] of byBeat) {
    html.push(`<h2>${esc(beat)}</h2><ul>`); lines.push(`${beat}`, "");
    for (const it of list) {
      const href = safeUrl(it.link);
      html.push(`<li>${it.wsj ? "<strong>WSJ reporter match. </strong>" : ""}<a href="${esc(href)}">${esc(it.headline)}</a>${it.outlet ? ` (${esc(it.outlet)})` : ""}${it.angle ? `<br>Angle: ${esc(it.angle)}` : ""}${it.whyNow ? `<br>Why now: ${esc(it.whyNow)}` : ""}${it.tone ? `<br><strong>Tone check:</strong> ${esc(it.tone)}` : ""}${it.expert ? `<br>Expert: ${esc(it.expert)}` : ""}${it.reporters?.length ? `<br>Reporters: ${esc(it.reporters.slice(0, 3).join(", "))}` : ""}</li>`);
      lines.push(`- ${it.wsj ? "[WSJ reporter match] " : ""}${it.headline}${it.outlet ? ` (${it.outlet})` : ""}`, ...(it.angle ? [`  Angle: ${it.angle}`] : []), ...(it.whyNow ? [`  Why now: ${it.whyNow}`] : []), ...(it.tone ? [`  Tone check: ${it.tone}`] : []), ...(it.expert ? [`  Expert: ${it.expert}`] : []), ...(it.reporters?.length ? [`  Reporters: ${it.reporters.slice(0, 3).join(", ")}`] : []), `  ${href}`);
    }
    html.push("</ul>"); lines.push("");
  }
  for (const sec of sections) {
    if (!sec.lines.length) continue;
    html.push(`<h2>${esc(sec.heading)}</h2><ul>${sec.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
    lines.push(sec.heading, "", ...sec.lines.map((l) => `- ${l}`), "");
  }
  html.push(`<p><a href="${esc(safeUrl(appUrl))}">Open News Pitch Desk</a> to see experts and reporters (sign-in required).</p>`);
  html.push(`<p><small>${esc(ATTRIBUTION.text)}: <a href="${esc(ATTRIBUTION.url)}">gdeltproject.org</a></small></p>`);
  lines.push(`Open News Pitch Desk: ${appUrl}`, `${ATTRIBUTION.text} (${ATTRIBUTION.url})`);
  return { html: `<!doctype html><html lang="en"><body>${html.join("\n")}</body></html>`, text: lines.join("\n") };
}

export class EmailConfigError extends Error {}

// `env` supplies ALERT_EMAIL_TO / ALERT_EMAIL_FROM / RESEND_API_KEY. Any `to` in the arguments is ignored on purpose.
export function buildDigestRequest({ origin = RESEND_ORIGIN, slot, date, subject, html, text, env }: { origin?: string; slot: string; date: string; subject: string; html: string; text: string; env: Record<string, string | undefined> }) {
  const to = env.ALERT_EMAIL_TO; const from = env.ALERT_EMAIL_FROM; const apiKey = env.RESEND_API_KEY;
  if (!to || !from || !apiKey) throw new EmailConfigError("Email is not configured");
  if (/[,;\s]/.test(to.trim())) throw new EmailConfigError("ALERT_EMAIL_TO must be exactly one address");
  return {
    url: new URL("/emails", origin).toString(),
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `digest:${slot}:${date}` },
      body: JSON.stringify({ from, to: [to.trim()], subject, html, text, tags: [{ name: "slot", value: slot.replace(/[^a-zA-Z0-9_-]/g, "_") }] }),
    },
  };
}

// Retries 429 and 5xx with backoff (Idempotency-Key makes a retry safe). Errors never include the key or body.
export async function sendDigest(opts: Parameters<typeof buildDigestRequest>[0] & { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; retries?: number }) {
  const { fetchImpl = fetch, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), retries = 3 } = opts;
  const { url, init } = buildDigestRequest(opts);
  let status = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15000) });
    status = res.status;
    if (res.ok) return { id: String((await res.json()).id) };
    if (status !== 429 && status < 500) break;
    if (attempt < retries) await sleep(1000 * 2 ** attempt);
  }
  throw new Error(`Resend ${status}`);
}
