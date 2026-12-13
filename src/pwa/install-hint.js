// Which install help to show (pure, unit-tested) plus the small DOM wiring.
// CSP: no inline script/style; text via textContent; styling comes from app.css classes.
export function installHint({ userAgent, standalone, hasDeferredPrompt }) {
  if (standalone) return "none";
  if (hasDeferredPrompt) return "button";
  const android = /Android/.test(userAgent);
  const iOS = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent));
  if (iOS) {
    if (/FBAN|FBAV|Instagram|LinkedInApp|GSA\//.test(userAgent)) return "open-in-safari";
    return "ios-share-add-to-home";
  }
  if (android) return "android-menu"; // Chrome without a captured prompt (or another browser): point at the menu
  return "none";
}

export const COPY = {
  "button": "Install Pitch Desk for one-tap access.",
  "ios-share-add-to-home": "Put Pitch Desk on your Home Screen. Tap Share, then Add to Home Screen.",
  "open-in-safari": "Open this page in Safari to install it.",
  "android-menu": "Open the browser menu and choose Install app or Add to Home screen.",
  "button-desktop": "Install Pitch Desk as an app.",
};

const DISMISS_KEY = "npd.installHint.dismissedAt"; // a UI flag only, no user data
const WEEK_MS = 7 * 24 * 3600 * 1000;

export function isStandalone(win = window) {
  return (win.matchMedia && win.matchMedia("(display-mode: standalone)").matches) || win.navigator.standalone === true;
}

export function dismissedRecently(win = window, now = Date.now()) {
  try { const t = Number(win.localStorage.getItem(DISMISS_KEY)); return Number.isFinite(t) && t > 0 && now - t < WEEK_MS; } catch { return false; }
}

// Capture beforeinstallprompt once, as early as possible (call from app.js); hints subscribe to changes.
let deferred = null;
const subs = new Set();
export function watchInstallPrompt(win = window) {
  win.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; subs.forEach((f) => f()); });
  win.addEventListener("appinstalled", () => { deferred = null; subs.forEach((f) => f()); });
}

// Mounts the hint into `container`. `force` (More row) ignores the weekly dismissal. Returns a cleanup function.
export function initInstallHint(container, win = window, { force = false } = {}) {
  const status = win.document.createElement("p");
  status.setAttribute("role", "status"); status.className = "visually-hidden";
  const render = () => {
    container.textContent = "";
    const kind = (!force && dismissedRecently(win)) ? "none" : installHint({ userAgent: win.navigator.userAgent, standalone: isStandalone(win), hasDeferredPrompt: !!deferred });
    if (kind === "none") { container.append(status); return; }
    const mk = (tag, cls, text) => { const el = win.document.createElement(tag); if (cls) el.className = cls; if (text) el.textContent = text; return el; };
    const box = mk("div", "banner install-hint");
    box.setAttribute("role", "region"); box.setAttribute("aria-label", "Install");
    const desktop = kind === "button" && !/Android|Mobile/.test(win.navigator.userAgent);
    box.append(mk("p", "", COPY[desktop ? "button-desktop" : kind]));
    const actions = mk("div", "card-actions");
    if (kind === "button") {
      const b = mk("button", "btn btn-primary", "Install"); b.type = "button";
      b.addEventListener("click", async () => { const ev = deferred; deferred = null; if (ev) { await ev.prompt(); await ev.userChoice.catch(() => {}); } render(); });
      actions.append(b);
    }
    if (kind === "open-in-safari") {
      const c = mk("button", "btn btn-secondary", "Copy link"); c.type = "button";
      c.addEventListener("click", async () => { try { await win.navigator.clipboard.writeText(win.location.origin + "/"); status.textContent = "Link copied. Paste it in Safari."; } catch { status.textContent = "Couldn't copy. Open this page in Safari yourself."; } });
      actions.append(c);
    }
    const x = mk("button", "btn btn-plain", "Dismiss"); x.type = "button";
    x.addEventListener("click", () => { try { win.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ } force = false; render(); });
    actions.append(x);
    box.append(actions, status);
    container.append(box);
  };
  subs.add(render);
  render();
  return () => { subs.delete(render); container.textContent = ""; };
}
