// Shadow project for `npm run dev:mock`: the real netlify.toml names the real Supabase host in its CSP,
// but local e2e and mocks use the placeholder host. This builds .netlify/dev-site/ (gitignored) with symlinks to the
// repo plus a copy of netlify.toml whose CSP host is swapped. The real netlify.toml is never edited.
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

export const PROD_HOST = "https://qdthkteregcxyclgqikl.supabase.co";
export const MOCK_HOST = "https://localmockref000000000.supabase.co";

export function shadowToml(text, prod = PROD_HOST, mock = MOCK_HOST) {
  const n = text.split(prod).length - 1;
  if (n !== 1) throw new Error(`expected the production Supabase host once in netlify.toml, found ${n}`);
  return text.replace(prod, mock);
}

const SKIP = new Set([".git", ".netlify", "netlify.toml", "node_modules", "test-results"]);

export function makeShadowSite(root) {
  const dir = path.join(root, ".netlify", "dev-site");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(root)) {
    if (SKIP.has(name)) continue;
    symlinkSync(path.join(root, name), path.join(dir, name));
  }
  symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  writeFileSync(path.join(dir, "netlify.toml"), shadowToml(readFileSync(path.join(root, "netlify.toml"), "utf8")));
  return dir;
}
