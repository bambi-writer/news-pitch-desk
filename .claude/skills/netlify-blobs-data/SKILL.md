---
name: netlify-blobs-data
description: "Netlify Blobs data model and safe write patterns. Use when reading or writing app data (stories, reporters, experts, digests, proposals, runs)."
user-invocable: false
---

# Netlify Blobs data

- `getStore(name)` for site-wide data (not `getDeployStore`). Stores: `articles`, `stories`, `reporters`, `experts`, `pitches`, `alerts`, `push`, `baselines`, `runs`, `proposals`, `audit`, `sessions` (docs 01 §7, 05).
- **Last write wins.** For counters, locks and status changes use conditional writes: `onlyIfNew` (create once) and `onlyIfMatch: <etag>` (compare-and-swap); retry on conflict.
- Reads are eventually consistent (up to 60 s) unless `consistency: "strong"`; use strong reads for locks, budgets and proposal status.
- Limits [V]: key ≤ 600 bytes, object ≤ 5 GB, metadata ≤ 2 KB.
- Keys: `articles/sha256(url)`, reporters `slug(name)@domain`, digests `digest/YYYY-MM-DD-am|pm|sun`.
- Store only what the docs list: no article full text, no reporter emails/phones; faculty contact fields only in `experts`.
- Local dev: `netlify dev` emulates Blobs; tests may use an in-memory fake that models etags.
