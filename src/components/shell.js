import { h, replace } from "./dom.js";
import { icon } from "./icons.js";

const NAV = [
  { id: "today", label: "Today", href: "/", icon: "today" },
  { id: "coming", label: "Coming up", href: "/coming-up", icon: "calendar" },
  { id: "agents", label: "Agents", href: "/agents", icon: "agents" },
  { id: "more", label: "More", href: "/more", icon: "more" },
];

export function navIdFor(path) {
  if (path === "/" || path.startsWith("/stories")) return "today";
  if (path.startsWith("/coming-up")) return "coming";
  if (path.startsWith("/agents")) return "agents";
  return "more"; // /more*, /how-it-works, /resources
}

export function buildShell() {
  const links = { header: {}, tab: {} };
  const mk = (cls, withIcon) => NAV.map((n) => {
    const a = h("a", { class: cls, href: n.href, "data-nav": n.id, hidden: n.id === "agents" }, withIcon ? icon(n.icon) : null, withIcon ? h("span", { class: "tab-bar-label" }, n.label) : n.label);
    (withIcon ? links.tab : links.header)[n.id] = a;
    return a;
  });
  const alertEl = h("div", { class: "visually-hidden", role: "alert", id: "page-alert" });
  const statusEl = h("div", { class: "visually-hidden", role: "status", id: "page-status" });
  const page = h("div", { class: "page-host" });
  const offlineSlot = h("div", { id: "offline-slot" });
  const main = h("main", { id: "main", class: "app-main", tabindex: "-1" }, alertEl, statusEl, offlineSlot, page);
  const footer = h("footer", { class: "app-footer" },
    h("nav", { "aria-label": "Footer", class: "footer-links" },
      h("a", { href: "/how-it-works" }, "How it works"),
      h("a", { href: "/resources" }, "Resources"),
      h("a", { href: "/guide/" }, "Guide"),
      h("a", { href: "https://github.com/bambi-writer/news-pitch-desk", rel: "noopener noreferrer" }, "GitHub repo")),
    h("p", null, "News data from ", h("a", { href: "https://www.gdeltproject.org", rel: "noopener noreferrer" }, "GDELT")),
    h("p", null, "Weather or beach safety? See ", h("a", { href: "https://www.weather.gov", rel: "noopener noreferrer" }, "weather.gov")));
  const root = h("div", { class: "app" },
    h("a", { class: "skip-link", href: "#main" }, "Skip to main content"),
    h("header", { class: "app-header glass glass-bar glass-bar-top" },
      h("div", { class: "app-header-inner" },
        h("a", { class: "app-name", href: "/", "aria-label": "News Pitch Desk, home" }, "News Pitch Desk"),
        h("nav", { class: "app-nav", "aria-label": "Main" }, mk("app-nav-link", false)))),
    main,
    h("nav", { class: "tab-bar glass", "aria-label": "Main" }, mk("tab-bar-link", true)),
    footer);

  root.querySelector(".skip-link").addEventListener("click", (e) => { e.preventDefault(); main.focus(); });

  return {
    root, page, main, offlineSlot,
    alert(msg) { alertEl.textContent = msg || ""; },
    status(msg) { statusEl.textContent = msg || ""; },
    setCurrent(path) {
      const cur = navIdFor(path);
      for (const set of [links.header, links.tab]) for (const [id, a] of Object.entries(set)) { if (id === cur) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    },
    setAgents(visible, waiting = 0) {
      for (const [set, withIcon] of [[links.header, false], [links.tab, true]]) {
        const a = set.agents;
        a.hidden = !visible;
        const n = Number(waiting) || 0;
        a.removeAttribute("aria-label"); // the name comes from the visible text, so it always starts with "Agents" (label-in-name)
        for (const old of a.querySelectorAll(".badge, .visually-hidden.waiting")) old.remove();
        if (n > 0) a.append(h("span", { class: "badge badge-info" }, String(n)), h("span", { class: "visually-hidden waiting" }, " waiting"));
      }
    },
    reset() { replace(page); alertEl.textContent = ""; statusEl.textContent = ""; },
  };
}
