// Copy of knowledge/security-expert/examples/allowlist.mjs (the security expert owns the rules).
// Console path allow-list (docs/07-agent-console-security.md §5). Deny wins. Decode once, normalise, then match.
const ALLOW = [
  /^docs\/[A-Za-z0-9._\/-]+\.md$/,
  /^config\/(beats|outlets|calendar)\.json$/,
  /^src\/content\/[A-Za-z0-9._\/-]+$/,
  /^public\/images\/[A-Za-z0-9._\/-]+\.(png|jpe?g|webp|svg)$/,
];
const DENY = [
  /^\.github\//, /^\.claude\//, /^netlify\/functions\//, /^scripts\//,
  /^netlify\.toml$/, /(^|\/)_headers$/, /(^|\/)_redirects$/,
  /^package\.json$/, /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/,
  /^public\/sw\.js$/, /manifest(\.webmanifest|\.json)$/, /(^|\/)\.env/, /\.(pem|key)$/i,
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
  if (DENY.some((r) => r.test(p))) return false;
  return ALLOW.some((r) => r.test(p));
}
