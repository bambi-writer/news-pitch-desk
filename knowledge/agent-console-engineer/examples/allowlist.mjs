// Copy of knowledge/security-expert/examples/allowlist.mjs (the security expert owns the rules).
// Console path allow-list (docs/07-agent-console-security.md §5). Deny wins. Decode once, normalise, then match.
const ALLOW = [
  /^docs\/[A-Za-z0-9._\/-]+\.md$/,
  /^config\/(beats|outlets|calendar)\.json$/,
  /^src\/content\/[A-Za-z0-9._\/-]+\.(md|json|txt)$/,   // text only in v1; no images or SVG (owner 2026-12-13)
];
const DENY = [
  /^\.github\//, /^\.claude\//, /^netlify\/functions\//, /^scripts\//,
  /^netlify\.toml$/, /(^|\/)_headers$/, /(^|\/)_redirects$/,
  /^package\.json$/, /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/,
  /^public\/sw\.js$/, /manifest(\.webmanifest|\.json)$/, /(^|\/)\.env/, /\.(pem|key)$/i,
  // Decision docs the agents may not edit (owner decision 2026-12-13).
  /^docs\/readme\.md$/i, /^docs\/(05|06|07|10)-[^/]*$/, /^docs\/expert-roster\.md$/i,
  // QA test plans are owned by the qa-engineer and the owner (owner decision 2026-12-13).
  /^docs\/test-plans\//i,
  // Supabase Auth round (security review R7, 2026-12-13): migrations, the auth design doc, setup how-tos,
  // the security rules page and the auth screens are never agent-editable. Matched case-insensitively.
  // Prefix forms (main-session ruling 2026-12-13, Topaz finding C9-16): also deny FOLDERS named docs/11-* and docs/how-to-*.
  /^supabase\//i, /^docs\/11-/i, /^docs\/how-to-/i,
  /^docs\/security-rules-and-env-vars\.md$/i, /^docs\/auth-screens\.md$/i,
];

export function normalisePath(input) {
  if (typeof input !== "string" || input.length === 0 || input.length > 200) return null;
  let p;
  try { p = decodeURIComponent(input); } catch { return null; }      // decode ONCE
  if (/%[0-9a-f]{2}/i.test(p)) return null;                            // double-encoded → reject
  if (p.includes("\0") || p.includes("\\") || p.startsWith("/") || /^[a-z]:/i.test(p)) return null;
  const parts = p.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return null;
  return parts.join("/");
}

export function isAllowedPath(input) {
  const p = normalisePath(input);
  if (!p) return false;
  if (DENY.some((r) => r.test(p) || r.test(p.toLowerCase()))) return false; // deny is case-insensitive too
  return ALLOW.some((r) => r.test(p));
}
