# MDN: web app manifest members and the Cache API (for Pearl)

Sources (retrieved 2026-12-12):
- https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- https://developer.mozilla.org/en-US/docs/Web/API/Cache

## Manifest
- Every member is optional in the spec, but installable PWAs need certain members; see `mdn-making-pwas-installable.md`.
- Members documented on MDN:
  - `name`, `short_name`, `description`
  - `start_url`, `scope`, `id`
  - `display`, `display_override`, `orientation`
  - `icons`, `screenshots`
  - `theme_color`, `background_color`
  - `shortcuts`, `share_target`, `categories`, `launch_handler`
  - `protocol_handlers`, `file_handlers`
  - `related_applications`, `prefer_related_applications`, `scope_extensions`, `serviceworker`, `note_taking`
- `dir`, `lang` and `iarc_rating_id` are **not implemented**.
- Link it with `<link rel="manifest" href="/manifest.webmanifest">`.

## Cache API
- Available only in **secure contexts (HTTPS)**, from windows and workers.
- An origin can have many **named** caches. Entries **never expire and never update on their own**; your code must add, replace and delete them.
- Each browser sets a per-origin quota (see `navigator.storage.estimate()`) and may evict an origin's storage, usually all of it or none.
- **Version caches by name** (e.g. `shell-v3`) and delete names not in the current list during `activate`.
- Methods:
  - `match` / `matchAll`
  - `add` (fetch + put) / `addAll`
  - `put(request, response)` (clone the response if you also return it)
  - `delete`, `keys`

## For News Pitch Desk
- Cache only the **app shell** (HTML, CSS, JS, icons) in a versioned cache.
- **Never cache `/api/*` responses.** They hold faculty and reporter data behind the login, and a shared device must not keep them. This matches `examples/cache-policy.mjs`.
- Bump the cache name on every deploy and delete old caches in `activate`.
