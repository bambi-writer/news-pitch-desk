/* News Pitch Desk service worker.
 * Policy (skill pwa-install-and-push, doc 04): shell only, GET only, never /api/*, /.netlify/*, /agents*
 * or the console bundle. HTML pages are never stored: the network answers, and offline.html is the fallback.
 * This file is outside the agent path allow-list: a bad service worker persists on devices.
 * Bump CACHE_VERSION when the shell list changes; old caches are deleted on activate. */
const CACHE_VERSION = "npd-shell-v1";
const CACHE_PREFIX = "npd-shell-";
const OFFLINE_URL = "/offline.html";
// Only files with no user data in them.
const SHELL = [OFFLINE_URL, "/app.css", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];

function strategyFor(req, origin) {
  const method = req.method, mode = req.mode;
  let u;
  try { u = new URL(req.url); } catch (e) { return "network-only"; }
  if (method !== "GET") return "network-only";
  if (u.origin !== origin) return "network-only";
  const p = u.pathname;
  if (p.startsWith("/api/") || p.startsWith("/.netlify/") || p === "/agents" || p.startsWith("/agents/") || /^\/agents[-_.]/.test(p) || /console/i.test(p)) return "network-only";
  // B10: auth screens and the OAuth callback (?code=...) are never served from or written to a cache.
  if (p.startsWith("/auth/") || p === "/two-step" || p.startsWith("/two-step/")) return "network-only";
  if (p === "/sw.js" || p === "/manifest.webmanifest") return "network-only";
  if (mode === "navigate") return "network-first-offline";
  if (SHELL.includes(p)) return "network-first-cache";
  return "network-only";
}

self.NPD_SW = { strategyFor, SHELL, CACHE_VERSION, OFFLINE_URL };

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    // offline.html is required; the rest are best effort (app.css only exists after a build).
    await cache.add(OFFLINE_URL);
    await Promise.allSettled(SHELL.filter((p) => p !== OFFLINE_URL).map((p) => cache.add(p)));
    // An update waits for the user's tap (no silent skipWaiting mid-form). First install activates at once.
    if (!self.registration.active) { await self.skipWaiting(); return; }
    const clients = await self.clients.matchAll({ type: "window" });
    for (const c of clients) c.postMessage({ type: "UPDATE_AVAILABLE" });
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const s = strategyFor(req, self.location.origin);
  if (s === "network-only") return; // no respondWith: the browser handles it (this includes every non-same-origin request); nothing is stored
  if (s === "network-first-offline") {
    event.respondWith(fetch(req).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error()));
    return;
  }
  // network-first-cache: shell files only
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === "basic") { const c = await caches.open(CACHE_VERSION); await c.put(req, res.clone()); }
      return res;
    } catch (e) {
      const hit = await caches.match(req);
      return hit || Response.error();
    }
  })());
});
