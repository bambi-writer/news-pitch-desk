// In-memory stand-in for the app's /api client, used ONLY by the public /demo page.
// It never touches the network: no fetch, no Supabase, no Blobs, no AI. It answers the few paths the
// Today, Story and Draft pitch screens ask for from the bundled made-up data, and rejects everything else.
import { ApiError } from "../lib/api-core.js";
import { demoData } from "./data.js";

const abortError = () => Object.assign(new Error("Aborted"), { name: "AbortError" });
const notFound = () => new ApiError(404, "not_found", "Not in the demo");

export function createDemoApi({ data = demoData(), delayMs = 250 } = {}) {
  const wait = (signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(resolve, delayMs);
    signal?.addEventListener?.("abort", () => { clearTimeout(t); reject(abortError()); }, { once: true });
  });
  const calls = [];

  async function get(path, opts = {}) {
    calls.push(`GET ${path}`);
    await wait(opts.signal);
    const u = new URL(path, "http://demo.invalid");
    const p = u.pathname;
    if (p === "/api/stories") return { stories: data.stories, feedDelayed: false };
    if (p === "/api/status") return { newsFeedDelayed: false, aiPaused: false };
    let m = /^\/api\/stories\/([^/]+)$/.exec(p);
    if (m) { const d = data.details[decodeURIComponent(m[1])]; if (d) return d; throw notFound(); }
    m = /^\/api\/jobs\/demo-job-([^/]+)$/.exec(p);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (data.drafts[id]) return { id: `demo-job-${id}`, status: "succeeded", result: data.drafts[id], error: null };
    }
    throw notFound();
  }

  async function post(path, body, opts = {}) {
    calls.push(`POST ${path}`);
    await wait(opts.signal);
    if (path === "/api/pitch-drafts" && body && data.drafts[body.storyId]) return { jobId: `demo-job-${body.storyId}` };
    throw notFound();
  }

  const refuse = async () => { throw notFound(); };
  return { get, post, postText: refuse, stream: refuse, request: refuse, calls };
}
