// Fetch wrapper logic (testable without the auth module). The browser only ever talks to /api/*.
// 401 and 403 are handled by authFetch (Garnet): it routes to "session expired" or "no access yet".
export class ApiError extends Error {
  constructor(status, code, message, body) { super(message); this.name = "ApiError"; this.status = status; this.code = code; this.body = body; }
  // authFetch (Garnet) already showed the sign-in screen for 401, and for 403 need_totp / no_access.
  get handled() { return this.status === 401 || (this.status === 403 && /^(need_totp|no_access)$/.test(this.code ?? "")); }
}

export function isAiPaused(err) {
  const t = `${err?.code ?? ""} ${err?.message ?? ""}`;
  return /ai[ _-]?paused|monthly limit|usage limit/i.test(t) && !/daily/i.test(t);
}
export function isBudgetUsed(err) { return /daily|budget/i.test(`${err?.code ?? ""} ${err?.message ?? ""}`); }

async function readBody(res) {
  const ct = res.headers?.get?.("content-type") || "";
  try { return ct.includes("json") ? await res.json() : { message: (await res.text()).slice(0, 200) }; } catch { return {}; }
}

export function createApi(fetcher) {
  async function request(path, init = {}) {
    if (typeof path !== "string" || !path.startsWith("/api/")) throw new Error("api: only /api/* paths");
    let res;
    try { res = await fetcher(path, init); }
    catch (e) {
      if (e?.name === "AbortError") throw e;
      throw new ApiError(0, "offline", "offline");
    }
    if (res.ok) return res;
    const body = await readBody(res);
    if (body.code === "offline") throw new ApiError(0, "offline", "offline");
    const code = body.code || (res.status === 429 ? "rate_limited" : res.status === 409 ? "conflict" : `http_${res.status}`);
    throw new ApiError(res.status, code, body.message || body.error || `Request failed (${res.status})`, body);
  }
  const json = async (path, init) => { const r = await request(path, init); return r.status === 204 ? null : r.json(); };
  return {
    request,
    get: (path, opts = {}) => json(path, { method: "GET", headers: { accept: "application/json" }, signal: opts.signal }),
    post: (path, body, opts = {}) => json(path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body ?? {}), signal: opts.signal }),
    postText: (path, text, contentType, opts = {}) => json(path, { method: "POST", headers: { "content-type": contentType, accept: "application/json" }, body: text, signal: opts.signal }),
    // SSE: calls onEvent(obj) for each `data:` event; resolves when the stream ends.
    async stream(path, body, { signal, onEvent }) {
      const res = await request(path, { method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify(body), signal });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const raw = buf.slice(0, i); buf = buf.slice(i + 2);
          for (const line of raw.split("\n")) {
            if (!line.startsWith("data:")) continue;
            try { onEvent(JSON.parse(line.slice(5).trim())); } catch { /* ignore a malformed event */ }
          }
        }
      }
    },
  };
}
