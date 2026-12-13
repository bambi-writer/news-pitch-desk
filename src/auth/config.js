// Browser auth constants (Garnet). Only public values. The bundler (esbuild define, Pearl's scripts/bundle.mjs)
// replaces __SUPABASE_URL__ and __SUPABASE_PUBLISHABLE_KEY__ with string literals (Ruby B7: nothing else is injected).
// Never a secret key here: the publishable key grants nothing without a signed-in user's token and RLS.
/* global __SUPABASE_URL__, __SUPABASE_PUBLISHABLE_KEY__ */

export const SUPABASE_URL = typeof __SUPABASE_URL__ === "string" ? __SUPABASE_URL__ : "";
export const SUPABASE_PUBLISHABLE_KEY = typeof __SUPABASE_PUBLISHABLE_KEY__ === "string" ? __SUPABASE_PUBLISHABLE_KEY__ : "";

/** Sign-ups close right after the owner's promotion (R6). Owner flips this to true only for the setup window. */
export const SIGNUPS_OPEN = false;

export const AUTH_PATHS = Object.freeze({
  login: "/login",
  signup: "/signup",
  forgot: "/forgot",
  reset: "/reset",
  callback: "/auth/callback",
  noAccess: "/no-access",
  sessionExpired: "/session-expired",
  accessError: "/access-check",
  twoStep: "/two-step",
  twoStepCode: "/two-step/code",
  lostPhone: "/two-step/lost",
});

/** The one callback URL; must be listed EXACTLY in Supabase → Auth → URL configuration (no wildcards). */
export const callbackUrl = () => `${location.origin}${AUTH_PATHS.callback}`;

export const PASSWORD_MIN = 12;
export const IDLE_MS = 30 * 60 * 1000;
export const IDLE_WARN_MS = 28 * 60 * 1000;
export const RESEND_COOLDOWN_S = 60;
