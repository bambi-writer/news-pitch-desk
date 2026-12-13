// Site constants and the dev-only mock upstream switch (plan 1c).
// Each placeholder lives in exactly one constant, so swapping in the real value is a one-line change.

/** Supabase project URL placeholder. Not a secret. The CSP in netlify.toml must use the same host. */
export const SUPABASE_URL_PLACEHOLDER = "https://localmockref000000000.supabase.co";

/** Production origin [U: confirm the real Netlify site or custom domain with the owner]. */
export const PRODUCTION_ORIGIN = "https://news-pitch-desk.netlify.app";

export const LOCAL_ORIGIN = "http://localhost:8888";

export type UpstreamName = "supabase" | "anthropic" | "github" | "gdelt" | "fred" | "resend" | "articles";

type Env = Record<string, string | undefined>;

/**
 * Local dev only when ALL hold (fails closed):
 *  - NPD_LOCAL_MOCKS === "1"
 *  - Netlify's dev server is running (`netlify dev` sets NETLIFY_DEV=true; verified in netlify-cli 27.29 source)
 *  - MOCK_UPSTREAM_BASE is an http://localhost or http://127.0.0.1 URL
 */
export function isLocalDev(env: Env = process.env): boolean {
  if (env.NPD_LOCAL_MOCKS !== "1") return false;
  if (env.NETLIFY_DEV !== "true") return false;
  return mockBase(env) !== null;
}

function mockBase(env: Env): string | null {
  const raw = env.MOCK_UPSTREAM_BASE;
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:") return null;
  if (u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return null;
  if (u.username || u.password) return null;
  return u.origin + u.pathname.replace(/\/+$/, "");
}

/** The production origin, or http://localhost:8888 only in local dev. Never derived from the Host header. */
export function allowedOrigin(env: Env = process.env): string {
  return isLocalDev(env) ? LOCAL_ORIGIN : PRODUCTION_ORIGIN;
}

const REAL_BASES: Record<Exclude<UpstreamName, "supabase" | "articles">, string> = {
  anthropic: "https://api.anthropic.com",
  github: "https://api.github.com",
  gdelt: "https://api.gdeltproject.org",
  fred: "https://api.stlouisfed.org",
  resend: "https://api.resend.com",
};

const NAMES: readonly string[] = ["supabase", "anthropic", "github", "gdelt", "fred", "resend", "articles"];

/**
 * Base URL for an outside service. Real URL unless local dev (see isLocalDev), then `${MOCK_UPSTREAM_BASE}/${name}`.
 * "supabase" is SUPABASE_URL (or the placeholder). "articles" has no fixed real base (article URLs are absolute): returns "".
 */
export function upstreamBase(name: UpstreamName, env: Env = process.env): string {
  if (!NAMES.includes(name)) throw new Error(`unknown upstream: ${String(name)}`);
  if (isLocalDev(env)) return `${mockBase(env)}/${name}`;
  if (name === "supabase") return (env.SUPABASE_URL || SUPABASE_URL_PLACEHOLDER).replace(/\/+$/, "");
  if (name === "articles") return "";
  return REAL_BASES[name];
}
