// Stand-in for `netlify dev` when its Edge Functions helper cannot be downloaded (sandbox).
// Serves public/ with the [[headers]] of netlify.toml, the SPA fallback, and proxies /api/* and
// /.netlify/functions/* to `netlify functions:serve` (default :8890). NOT a replacement for a real deploy check:
// header and redirect ORDER on Netlify stays [U]. Run: node tests/e2e/helpers/devserver.mjs
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const pub = path.join(root, "public");
const toml = readFileSync(path.join(root, "netlify.toml"), "utf8");
const rules = [...toml.matchAll(/\[\[headers\]\]\s*for = "([^"]+)"\s*\[headers\.values\]([\s\S]*?)(?=\n\[|$)/g)].map((m) => ({
  for: m[1], values: Object.fromEntries([...m[2].matchAll(/^\s*([A-Za-z-]+) = "(.*)"\s*$/gm)].map((x) => [x[1], x[2]])),
}));
const match = (pattern, p) => pattern === "/*" || pattern === p;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".txt": "text/plain" };

export function startDevServer({ port = 8888, functionsPort = 8890 } = {}) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/.netlify/")) {
      const up = http.request({ host: "127.0.0.1", port: functionsPort, path: req.url, method: req.method, headers: { ...req.headers, host: `localhost:${port}` } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on("error", () => { res.writeHead(502); res.end("functions not running"); });
      req.pipe(up); return;
    }
    let p = decodeURIComponent(url.pathname);
    let file = path.join(pub, p);
    if (!file.startsWith(pub)) { res.writeHead(403); return res.end(); }
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
    if ((!existsSync(file) || !statSync(file).isFile()) && /^\/demo\//.test(p)) file = path.join(pub, "demo", "index.html"); // netlify.toml /demo/* rule
    if (!existsSync(file) || !statSync(file).isFile()) file = path.join(pub, "index.html"); // SPA fallback (200)
    const headers = { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" };
    for (const r of rules) if (match(r.for, p)) for (const [k, v] of Object.entries(r.values)) headers[k.toLowerCase()] = v;
    res.writeHead(200, headers); res.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await startDevServer(); console.log("stand-in dev server on http://localhost:8888 (functions on :8890)"); }
