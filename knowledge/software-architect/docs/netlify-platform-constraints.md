# Platform constraints that shape the architecture

Sources (retrieved 2026-12-10):
- https://docs.netlify.com/build/functions/configuration/ (limits table)
- https://docs.netlify.com/build/functions/scheduled-functions/
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- https://docs.netlify.com/build/environment-variables/overview/

| Constraint | Value | Design consequence |
|---|---|---|
| Sync function | 60 s, 6 MB buffered | Short API calls only |
| Streaming response | 60 s, 20 MB | Pitch drafts and console chat stream |
| Scheduled function | **30 s**, UTC cron, production deploys only, no payload | The tick only decides and hands off |
| Background function | **15 min**, 202 at once, **256 KB payload**, retries after 1 min and then 2 min | Pass IDs, not data. **Every job must be idempotent** |
| Blobs writes | Last write wins. `onlyIfNew` / `onlyIfMatch` (etag) are conditional | Use `onlyIfNew` for run locks and dedupe, and etag compare-and-swap for read-modify-write |
| Blobs reads | Eventual by default (≤60 s to propagate). `consistency: "strong"` is opt-in | Read proposals and sessions strongly |
| Env-var scopes | Pro and Enterprise only | On Free, secrets are visible to builds, so the build must not print env |
| Custom headers | Static files only | Functions set their own security headers |

## Shape (no other servers)
```
Browser (static PWA) ──/api/*──▶ Netlify Functions ──▶ Claude · GitHub · GDELT · FRED · Resend · (OpenAlex)
                                     │
                                     ▼
                               Netlify Blobs (stories, experts, reporters, digests, proposals, runs, sessions, audit)
scheduled tick (*/30) ──POST──▶ background jobs (scan, build-digest)
```
