// The decision function used inside sw.js `fetch` handler. Pure so it can be unit-tested in Node.
export const CACHE_VERSION = "shell-v1";
export const SHELL = ["/", "/index.html", "/app.css", "/app.js", "/icons/icon-192.png"];

export function strategyFor({ method, url, mode }, origin) {
  const u = new URL(url);
  if (method !== "GET") return "network-only";
  if (u.origin !== origin) return "network-only";              // never cache third parties
  if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/.netlify/")) return "network-only"; // private data
  if (mode === "navigate") return "network-first-shell-fallback";
  if (SHELL.includes(u.pathname)) return "cache-first";
  return "network-only";
}

// In sw.js (not executed here):
// self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(SHELL))));
// self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))));
// self.addEventListener("fetch", (e) => { const s = strategyFor(e.request, self.location.origin); if (s === "network-only") return; ... });
