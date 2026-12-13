// Site constants and the dev-only mock upstream switch (plan 1c).
// Each placeholder lives in exactly one constant, so swapping in the real value is a one-line change.

/** Supabase project URL placeholder. Not a secret. The CSP in netlify.toml must use the same host. */
export const SUPABASE_URL_PLACEHOLDER = "https://localmockref000000000.supabase.co";

/** Real Supabase project URL (not a secret; owner, 2026-12-13). Must equal the CSP connect-src host in netlify.toml and SUPABASE_URL in Netlify. */
export const SUPABASE_URL_PRODUCTION = "https://qdthkteregcxyclgqikl.supabase.co";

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
  try {
    if (env.NPD_LOCAL_MOCKS !== "1") return false;
    if (env.NETLIFY_DEV !== "true") return false;
    // B16: any deployed context (production, deploy-preview, branch-deploy, ...) means not local.
    // `netlify dev` sets CONTEXT=dev [V: netlify-cli 27.29]; anything else, or unset-but-Netlify.context says deployed, fails closed.
    if (env.CONTEXT !== undefined && env.CONTEXT !== "dev") return false;
    const ctx = netlifyContext();
    if (ctx !== undefined && ctx !== "dev") return false;
    return mockBase(env) !== null;
  } catch {
    return false;
  }
}

/** Netlify.context?.deploy?.context when the Netlify global exists (Functions runtime). ("" under `netlify dev` [V]) */
function netlifyContext(): string | undefined {
  const n = (globalThis as { Netlify?: { context?: { deploy?: { context?: string } } } }).Netlify;
  const c = n?.context?.deploy?.context;
  return typeof c === "string" && c !== "" ? c : undefined; // "" under `netlify dev` [V]: treated as absent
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

export class ConfigError extends Error {
  readonly varName: string;
  constructor(varName: string, message: string) {
    super(message);
    this.name = "ConfigError";
    this.varName = varName; // log the variable NAME only, never its value
  }
}

/** SUPABASE_URL outside local dev: must be set and https. Throws ConfigError (callers map to a generic 503). */
function realSupabaseUrl(env: Env): string {
  const raw = env.SUPABASE_URL;
  if (!raw) throw new ConfigError("SUPABASE_URL", "SUPABASE_URL is not set");
  let u: URL;
  try { u = new URL(raw); } catch { throw new ConfigError("SUPABASE_URL", "SUPABASE_URL is not a valid URL"); }
  if (u.protocol !== "https:" || u.username || u.password) throw new ConfigError("SUPABASE_URL", "SUPABASE_URL must be https");
  return u.origin;
}

const NAMES: readonly string[] = ["supabase", "anthropic", "github", "gdelt", "fred", "resend", "articles"];

/**
 * Base URL for an outside service. Real URL unless local dev (see isLocalDev), then `${MOCK_UPSTREAM_BASE}/${name}`.
 * "supabase" is SUPABASE_URL (must be set and https outside local dev, else ConfigError). "articles" has no fixed real base (article URLs are absolute): returns "".
 */
export function upstreamBase(name: UpstreamName, env: Env = process.env): string {
  if (!NAMES.includes(name)) throw new Error(`unknown upstream: ${String(name)}`);
  if (isLocalDev(env)) return `${mockBase(env)}/${name}`;
  if (name === "supabase") return realSupabaseUrl(env);
  if (name === "articles") return "";
  return REAL_BASES[name];
}
