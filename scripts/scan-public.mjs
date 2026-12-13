// Post-build scan (B7): fail if public/ contains secret-looking patterns or the VALUE of a secret env var.
// Never prints a matched value, only the file and the pattern name.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const PATTERNS = [
  ["sk-ant-", /sk-ant-/],
  ["github_pat_", /github_pat_/],
  ["ghp_", /ghp_[A-Za-z0-9]/],
  ["sb_secret_ key", /sb_secret_[A-Za-z0-9_-]{20,}/], // the bare prefix is a harmless guard string inside supabase-js and our own config check
  ["service_role", /service_role/],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ["Authorization: Bearer literal", /Bearer\s+[A-Za-z0-9._-]{30,}/],
];
export const SECRET_ENV_NAMES = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "RESEND_API_KEY", "FRED_API_KEY", "SESSION_SECRET", "OPENALEX_API_KEY", "VAPID_PRIVATE_KEY"];

function* walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (!/\.(png|ico|jpg|jpeg|webp|woff2?)$/i.test(p)) yield p;
  }
}

export function scanDir(dir, env = process.env) {
  const values = SECRET_ENV_NAMES.map((n) => [n, env[n]]).filter(([, v]) => typeof v === "string" && v.length >= 8);
  const hits = [];
  for (const file of walk(dir)) {
    const text = readFileSync(file, "utf8");
    for (const [name, re] of PATTERNS) if (re.test(text)) hits.push({ file: path.relative(dir, file), what: name });
    for (const [name, v] of values) if (text.includes(v)) hits.push({ file: path.relative(dir, file), what: `value of ${name}` });
  }
  return hits;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const hits = scanDir(path.join(root, "public"));
  if (hits.length) {
    for (const h of hits) console.error(`scan-public: ${h.what} found in public/${h.file}`);
    process.exit(1);
  }
  console.log("scan-public: clean");
}
