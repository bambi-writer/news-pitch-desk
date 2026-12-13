// Mock upstream server (plan 1c). node:http, default port 9999, never real services.
// Composes route modules owned by builders; a missing module is tolerated until Wave 2.
// Each module exports handle(req: Request, url: URL, state: object): Promise<Response|null>.
// The server strips the "/<name>" prefix before calling the module.
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
// prefix -> module files (first non-null answer wins)
export const ROUTES = {
  supabase: ["supabase.mjs"],
  github: ["github.mjs"],
  anthropic: ["anthropic.mjs"],
  gdelt: ["news.mjs"],
  fred: ["news.mjs"],
  resend: ["news.mjs"],
  articles: ["news.mjs"],
};

const loaded = new Map();
async function loadModule(file) {
  if (loaded.has(file)) return loaded.get(file);
  let mod = null;
  try {
    mod = await import(pathToFileURL(path.join(here, file)).href);
    if (typeof mod.handle !== "function") mod = null;
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err; // a broken module should be loud
  }
  loaded.set(file, mod);
  return mod;
}

export function freshState() { return { requests: [], emails: [], commits: [] }; }

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function toWebRequest(req, url) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const hasBody = body && !["GET", "HEAD"].includes(req.method);
  return new Request(url, { method: req.method, headers: req.headers, body: hasBody ? body : undefined });
}

export async function startMockServer({ port = 9999, host = "127.0.0.1" } = {}) {
  let state = freshState();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${host}`);
      let response;
      if (url.pathname === "/__state" && req.method === "GET") response = json(200, state);
      else if (url.pathname === "/__reset" && req.method === "POST") {
        // reset in place so modules holding a reference to state see the clear
        for (const k of Object.keys(state)) delete state[k];
        Object.assign(state, freshState());
        response = json(200, { ok: true });
      } else {
        const m = url.pathname.match(/^\/([a-z]+)(\/.*)?$/);
        const prefix = m?.[1];
        if (!prefix || !ROUTES[prefix]) response = json(404, { error: "unknown mock upstream" });
        else {
          const inner = new URL(url);
          inner.pathname = m[2] || "/";
          const webReq = await toWebRequest(req, inner);
          state.requests.push({ upstream: prefix, method: req.method, path: inner.pathname }); // no bodies, no headers
          response = null;
          for (const file of ROUTES[prefix]) {
            const mod = await loadModule(file);
            if (!mod) continue;
            response = await mod.handle(webReq, inner, state, prefix);
            if (response) break;
          }
          response ??= json(404, { error: "no mock route", upstream: prefix, path: inner.pathname });
        }
      }
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) { const { done, value } = await reader.read(); if (done) break; res.write(value); }
      }
      res.end();
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "mock server error", message: String(err?.message ?? err) }));
    }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, host, resolve); });
  const actual = server.address().port;
  return {
    port: actual,
    base: `http://${host}:${actual}`,
    state,
    async stop() { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); },
  };
}

// CLI: node tests/mocks/server.mjs  (PORT env optional)
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const s = await startMockServer({ port: Number(process.env.MOCK_PORT || 9999) });
  console.log(`mock upstreams listening on ${s.base}`);
  const quit = () => s.stop().then(() => process.exit(0));
  process.on("SIGINT", quit); process.on("SIGTERM", quit);
}
