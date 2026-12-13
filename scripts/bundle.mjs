// Bundles the front end: public/app.js (main), public/console.js (lazy Agent Console), public/demo.js (public demo), public/app.css.
// esbuild `define` injects ONLY __SUPABASE_URL__ and __SUPABASE_PUBLISHABLE_KEY__ (the names src/auth/config.js reads; both public by design; Ruby B7).
// Never the whole environment object, never import.meta env. Run: node scripts/bundle.mjs
import { build, transform } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_URL = "https://qdthkteregcxyclgqikl.supabase.co"; // the real project host (public by design; Ruby R3-3). Must match netlify.toml connect-src.
const url = process.env.SUPABASE_URL || DEFAULT_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_test";
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) { console.error("bundle: SUPABASE_URL must look like https://<ref>.supabase.co"); process.exit(1); }
if (/secret|service_role/i.test(key) || !/^(sb_publishable_|eyJ)/.test(key)) { console.error("bundle: SUPABASE_PUBLISHABLE_KEY must be a publishable (anon) key"); process.exit(1); }

const common = {
  bundle: true, format: "esm", target: "es2022", minify: true, sourcemap: false, legalComments: "none", logLevel: "warning",
  define: { __SUPABASE_URL__: JSON.stringify(url), __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(key) },
};
const out = join(root, "public");
mkdirSync(out, { recursive: true });

await build({ ...common, entryPoints: [join(root, "src/app.js")], outfile: join(out, "app.js"), external: ["/console.js"] });
await build({ ...common, entryPoints: [join(root, "src/pages/console.js")], outfile: join(out, "console.js") });
// Public demo (made-up data only). No define: it never reads the Supabase constants, and must not import src/auth or src/api.js.
const { define: _noDefine, ...demoCommon } = common;
await build({ ...demoCommon, entryPoints: [join(root, "src/demo/main.js")], outfile: join(out, "demo.js") });

const css = ["tokens", "glass", "components", "pages"].map((n) => readFileSync(join(root, "src/styles", `${n}.css`), "utf8")).join("\n");
const min = await transform(css, { loader: "css", minify: true });
writeFileSync(join(out, "app.css"), min.code);
console.log(`bundle: app.js, console.js, demo.js, app.css written to public/ (Supabase host ${new URL(url).host})`);
