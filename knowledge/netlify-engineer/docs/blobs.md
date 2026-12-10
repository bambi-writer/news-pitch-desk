# Netlify Blobs (what the Netlify engineer needs)

Source (retrieved 2026-12-10): https://docs.netlify.com/build/data-and-storage/netlify-blobs/

- Blobs are site-scoped key/value storage, in named **stores**. In Functions, `siteID` and `token` are set automatically.
- `getStore(name, { consistency })` returns a site-wide store (default region `us-east-2`). `getDeployStore()` is scoped to one deploy, so we don't use it for app data.
- Writes:
  - `set(key, value, { metadata, onlyIfMatch, onlyIfNew })` and `setJSON(...)`.
  - If several writes hit the same key, **the last write wins**.
  - `onlyIfNew: true` writes only if the key is absent, which gives us a lock or dedupe.
  - `onlyIfMatch: etag` writes only if the entry is unchanged (compare-and-swap).
  - The result includes `modified` and `etag`.
- Reads: `get(key, { type: "json", consistency })`, `getWithMetadata`, `getMetadata`, `list({ prefix })`, `delete`.
- **Consistency:**
  - The default is *eventual*. Updates and deletes reach all edges **within 60 seconds**.
  - Pass `consistency: "strong"` (per store or per read) when a reader must see the latest write, e.g. a proposal's status before Approve.
  - The Netlify CLI always uses strong consistency.
- Our stores: `stories`, `experts`, `reporters`, `digests`, `proposals`, `runs`, `sessions`, `audit`. Faculty contact details and reporter notes live **only** here, never in the repo.
