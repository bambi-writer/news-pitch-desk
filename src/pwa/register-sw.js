// Registers /sw.js and shows an "Update available" toast. CSP-clean: no inline code, textContent only.
export const UPDATE_COPY = { message: "Update available.", action: "Reload" };

export function canRegister(nav = navigator, loc = location) {
  return "serviceWorker" in nav && (loc.protocol === "https:" || loc.hostname === "localhost" || loc.hostname === "127.0.0.1");
}

export function showUpdateToast(doc, onReload) {
  if (doc.getElementById("update-toast")) return;
  const t = doc.createElement("div");
  t.id = "update-toast"; t.className = "banner update-toast";
  t.setAttribute("role", "status"); // polite live region
  const p = doc.createElement("span"); p.textContent = UPDATE_COPY.message;
  const b = doc.createElement("button"); b.type = "button"; b.className = "btn btn-primary"; b.textContent = UPDATE_COPY.action;
  b.addEventListener("click", onReload);
  t.append(p, b);
  doc.body.append(t);
}

export async function registerSW(win = window) {
  if (!canRegister(win.navigator, win.location)) return null;
  const reg = await win.navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const reloadOnce = (() => { let done = false; return () => { if (!done) { done = true; win.location.reload(); } }; })();
  const apply = () => { const w = reg.waiting; if (w) w.postMessage({ type: "SKIP_WAITING" }); };
  const toast = () => showUpdateToast(win.document, apply);
  // A controller change after the first install means the new worker took over: reload to use it.
  const hadController = !!win.navigator.serviceWorker.controller;
  win.navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) reloadOnce(); });
  win.navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.type === "UPDATE_AVAILABLE") toast(); });
  if (reg.waiting && win.navigator.serviceWorker.controller) toast();
  return reg;
}
