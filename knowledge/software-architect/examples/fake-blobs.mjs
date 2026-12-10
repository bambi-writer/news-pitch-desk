// In-memory stand-in with the same write semantics as Netlify Blobs set/setJSON
// (last write wins; onlyIfNew; onlyIfMatch with etags; result {modified, etag}). For tests only.
import { createHash } from "node:crypto";

export function fakeStore() {
  const m = new Map();
  const etagOf = (v) => `"${createHash("sha1").update(v).digest("hex").slice(0, 12)}"`;
  return {
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      await new Promise((r) => setImmediate(r)); // let concurrent callers interleave
      const cur = m.get(key);
      if (onlyIfNew && cur) return { modified: false };
      if (onlyIfMatch && (!cur || cur.etag !== onlyIfMatch)) return { modified: false };
      const body = JSON.stringify(value);
      const etag = etagOf(body + Math.random());
      m.set(key, { body, etag });
      return { modified: true, etag };
    },
    async getWithMetadata(key) {
      const cur = m.get(key);
      return cur ? { data: JSON.parse(cur.body), etag: cur.etag } : null;
    },
  };
}
