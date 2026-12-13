// Which install help to show (pure, unit-tested) plus the small DOM wiring.
// CSP: no inline script/style; text via textContent; styling comes from app.css classes.
export function installHint({ userAgent, standalone, hasDeferredPrompt }) {
  if (standalone) return "none";
  if (hasDeferredPrompt) return "button";
  const iOS = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent));
  if (iOS) {
    if (/FBAN|FBAV|Instagram|LinkedInApp|GSA\//.test(userAgent)) return "open-in-safari";
    return "ios-share-add-to-home";
  }
  return "none";
}

export const COPY = {
  "button": "Install News Pitch Desk",
  "ios-share-add-to-home": "To install: tap Share, then Add to Home Screen.",
  "open-in-safari": "Open this page in Safari to install it.",
};

const DISMISS_KEY = "npd.installHint.dismissed"; // a UI flag only, no user data

export function isStandalone(win = window) {
  return (win.matchMedia && win.matchMedia("(display-mode: standalone)").matches) || win.navigator.standalone === true;
}

// Mounts the hint into `container` (e.g. a div in the page shell). Returns a cleanup function.
export function initInstallHint(container, win = window) {
  let deferred = null;
  const render = () => {
    container.textContent = "";
    let dismissed = false;
    try { dismissed = win.localStorage.getItem(DISMISS_KEY) === "1"; } catch (e) { /* private mode */ }
    const kind = dismissed ? "none" : installHint({ userAgent: win.navigator.userAgent, standalone: isStandalone(win), hasDeferredPrompt: !!deferred });
    if (kind === "none") return;
    const box = win.document.createElement("div");
    box.className = "banner install-hint";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "Install this app");
    const p = win.document.createElement("p");
    p.textContent = COPY[kind];
    box.append(p);
    if (kind === "button") {
      const b = win.document.createElement("button");
      b.type = "button"; b.className = "btn btn-primary"; b.textContent = COPY.button;
      b.addEventListener("click", async () => {
        const ev = deferred; deferred = null;
        if (ev) { await ev.prompt(); await ev.userChoice.catch(() => {}); }
        render();
      });
      box.append(b);
    }
    const x = win.document.createElement("button");
    x.type = "button"; x.className = "btn"; x.textContent = "Not now";
    x.setAttribute("aria-label", "Dismiss install hint");
    x.addEventListener("click", () => { try { win.localStorage.setItem(DISMISS_KEY, "1"); } catch (e) { /* ignore */ } render(); });
    box.append(x);
    container.append(box);
  };
  const onPrompt = (e) => { e.preventDefault(); deferred = e; render(); };
  const onInstalled = () => { deferred = null; render(); };
  win.addEventListener("beforeinstallprompt", onPrompt);
  win.addEventListener("appinstalled", onInstalled);
  render();
  return () => { win.removeEventListener("beforeinstallprompt", onPrompt); win.removeEventListener("appinstalled", onInstalled); container.textContent = ""; };
}
