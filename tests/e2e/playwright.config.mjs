// Runner setup. We use the `playwright` library with node:test (as in knowledge/qa-engineer/examples),
// so there is no @playwright/test dependency. Run: node --test tests/e2e/
// Traces stay OFF; never run `playwright install` (browsers are preinstalled).
export const SUPABASE_URL = "https://qdthkteregcxyclgqikl.supabase.co"; // real project host, not secret
export const SUPABASE_REF = "qdthkteregcxyclgqikl";
export const APP_ORIGIN = process.env.E2E_BASE_URL || "http://localhost:8888"; // netlify dev
export const MOCK_BASE = process.env.MOCK_UPSTREAM_BASE || "http://127.0.0.1:9999";
export const TRACE = "off";

// Profiles of the test matrix. Plan: iPhone 15 and Pixel 7, each light and dark, reduced motion.
// iPhone is Chromium + the iPhone 15 descriptor because WebKit is not installed here ([U] on real Safari).
export const PROFILES = [
  { name: "iphone15-light", device: "iPhone 15", colorScheme: "light" },
  { name: "iphone15-dark", device: "iPhone 15", colorScheme: "dark" },
  { name: "pixel7-light", device: "Pixel 7", colorScheme: "light" },
  { name: "pixel7-dark", device: "Pixel 7", colorScheme: "dark" },
  { name: "desktop-light", device: null, colorScheme: "light" }, // smoke only
];
// E2E_PROFILES=iphone15-light,pixel7-dark narrows the matrix.
export function activeProfiles() {
  const want = (process.env.E2E_PROFILES || "").split(",").map((s) => s.trim()).filter(Boolean);
  return want.length ? PROFILES.filter((p) => want.includes(p.name)) : PROFILES;
}
export const CONTEXT_DEFAULTS = { reducedMotion: "reduce", timezoneId: "America/New_York", locale: "en-US" };
