// Mock news, data and email upstreams (plan 1c): GDELT, FRED, Resend, article pages. Never real services.
// handle(req, url, state, prefix) -> Response | null. The server strips the "/<name>" prefix before calling.
// Control: POST /gdelt/__mode {"mode":"ok|429|html|empty"} and POST /resend/__mode {"mode":"ok|429|500"} (kept in state.news).
// Resend records each sent email in state.emails: {to, subject, text, html, idempotencyKey} (never the API key).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "../../knowledge/api-integration-expert/examples/fixtures");
const ART = path.join(here, "../fixtures/articles");
const read = (dir, f) => readFileSync(path.join(dir, f), "utf8");
const jsonRes = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = (status, body, type = "text/plain") => new Response(body, { status, headers: { "content-type": type } });

function mode(state, name) { return (state.news ??= {})[name] ?? "ok"; }

async function setMode(req, state, name) {
  const { mode: m } = await req.json().catch(() => ({}));
  (state.news ??= {})[name] = String(m ?? "ok").slice(0, 10);
  return jsonRes(200, { ok: true, mode: state.news[name] });
}

function gdelt(req, url, state) {
  if (url.pathname === "/__mode" && req.method === "POST") return setMode(req, state, "gdelt");
  if (url.pathname !== "/api/v2/doc/doc") return null;
  const m = mode(state, "gdelt");
  if (m === "429") return text(429, read(FIX, "gdelt-timelinevol-429-2026-12-13.txt"));
  if (m === "html") return text(200, "<html>Your search contained a phrase that was too short.</html>", "text/html");
  const kind = (url.searchParams.get("mode") ?? "").toLowerCase();
  if (kind === "timelinevol") {
    const data = Array.from({ length: 24 }, (_, i) => ({ date: `20261212T${String(i).padStart(2, "0")}0000Z`, value: i === 23 ? 0.09 : 0.02 + (i % 3) * 0.001 }));
    return jsonRes(200, { timeline: [{ series: "Volume Intensity", data }] });
  }
  if (m === "empty") return jsonRes(200, {});
  return text(200, read(FIX, "gdelt-artlist.json"), "application/json");
}

function fred(req, url) {
  if (url.pathname !== "/fred/releases/dates") return null;
  if (!url.searchParams.get("api_key")) return jsonRes(400, { error_code: 400, error_message: "Bad Request. Variable api_key is not set." });
  return text(200, read(FIX, "fred-release-dates.json"), "application/json");
}

async function resend(req, url, state) {
  if (url.pathname === "/__mode" && req.method === "POST") return setMode(req, state, "resend");
  if (url.pathname !== "/emails" || req.method !== "POST") return null;
  if (!(req.headers.get("authorization") ?? "").startsWith("Bearer ")) return jsonRes(401, { message: "Missing API key" });
  const m = mode(state, "resend");
  if (m === "429") return jsonRes(429, { message: "Too many requests" });
  if (m === "500") return jsonRes(500, { message: "Server error" });
  const b = await req.json().catch(() => null);
  if (!b || !b.to || !b.subject) return jsonRes(422, { message: "Invalid body" });
  const key = req.headers.get("idempotency-key");
  state.emails ??= [];
  const prior = key && state.emails.find((e) => e.idempotencyKey === key);
  if (prior) return jsonRes(200, { id: prior.id }); // same key: no second email
  const id = `mock-${state.emails.length + 1}`;
  state.emails.push({ id, to: Array.isArray(b.to) ? b.to : [b.to], from: b.from, subject: b.subject, text: b.text ?? "", html: b.html ?? "", idempotencyKey: key });
  return jsonRes(200, { id });
}

function articles(req, url) {
  if (url.pathname === "/robots.txt") return text(200, "User-agent: *\nDisallow: /private/\n");
  if (url.pathname === "/offsite-redirect") return new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } });
  if (url.pathname === "/big") return text(200, "x".repeat(1_100_000), "text/html");
  const m = /^\/(?:.*\/)?([a-z0-9-]+)\.html$/.exec(url.pathname);
  if (!m) return null;
  try { return text(200, read(ART, `${m[1]}.html`), "text/html; charset=utf-8"); } catch { return text(404, "not found"); }
}

export async function handle(req, url, state, prefix) {
  switch (prefix) {
    case "gdelt": return gdelt(req, url, state);
    case "fred": return fred(req, url);
    case "resend": return resend(req, url, state);
    case "articles": return articles(req, url);
    default: return null;
  }
}
