// Console path allow-list (doc 07 §5; R7 deny entries). Port of knowledge/security-expert/examples/allowlist.mjs:
// the RULES must stay identical to that file (the security expert owns them; tests/unit/console/allowlist.test.mjs
// runs the same corpus against both). Deny wins. Decode once, normalise, then match; deny is case-insensitive.
// Enforced at proposal time AND again at approve time on the stored path.
const ALLOW: readonly RegExp[] = [
  /^docs\/[A-Za-z0-9._\/-]+\.md$/,
  /^config\/(beats|outlets|calendar)\.json$/,
  /^src\/content\/[A-Za-z0-9._\/-]+\.(md|json|txt)$/, // text only in v1; no images or SVG (owner 2026-12-13)
];
const DENY: readonly RegExp[] = [
  /^\.github\//, /^\.claude\//, /^netlify\/functions\//, /^scripts\//,
  /^netlify\.toml$/, /(^|\/)_headers$/, /(^|\/)_redirects$/,
  /^package\.json$/, /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/,
  /^public\/sw\.js$/, /manifest(\.webmanifest|\.json)$/, /(^|\/)\.env/, /\.(pem|key)$/i,
  // Decision docs the agents may not edit (owner decision 2026-12-13).
  /^docs\/readme\.md$/i, /^docs\/(05|06|07|10)-/i, /^docs\/expert-roster\.md$/i, // Ruby R3-5: prefix form (folders too)
  // QA test plans (owner decision 2026-12-13).
  /^docs\/test-plans\//i,
  // R7 (2026-12-13): migrations, auth design doc, how-tos, security rules page, auth screens.
  // Prefix forms (main-session ruling 2026-12-13, Topaz finding C9-16): also deny FOLDERS named docs/11-* and docs/how-to-*.
  /^supabase\//i, /^docs\/11-/i, /^docs\/how-to-/i,
  /^docs\/security-rules-and-env-vars\.md$/i, /^docs\/auth-screens\.md$/i,
];

export const MAX_PATH_LENGTH = 200;

export function normalisePath(input: unknown): string | null {
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_PATH_LENGTH) return null;
  let p: string;
  try { p = decodeURIComponent(input); } catch { return null; } // decode ONCE
  if (/%[0-9a-f]{2}/i.test(p)) return null; // double-encoded -> reject
  if (p.includes("\0") || p.includes("\\") || p.startsWith("/") || /^[a-z]:/i.test(p)) return null;
  const parts = p.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return null;
  return parts.join("/");
}

export function isAllowedPath(input: unknown): boolean {
  const p = normalisePath(input);
  if (!p) return false;
  if (DENY.some((r) => r.test(p) || r.test(p.toLowerCase()))) return false;
  return ALLOW.some((r) => r.test(p));
}

/**
 * Stricter gate for proposals: the path must be allowed AND already be in normal form (no percent-encoding,
 * nothing that normalisation changed), so the stored, displayed and committed path is exactly what the model
 * sent. Reject on doubt. Returns the path or null.
 */
export function allowedPathOrNull(input: unknown): string | null {
  if (typeof input !== "string" || input.includes("%")) return null;
  const p = normalisePath(input);
  return p !== null && p === input && isAllowedPath(p) ? p : null;
}
