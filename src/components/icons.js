// Original line icons (24x24 viewBox, currentColor via CSS class .tab-bar-icon). Decorative: aria-hidden.
const NS = "http://www.w3.org/2000/svg";
const PATHS = {
  today: ["M5 4h11a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2V4z", "M9 8h6M9 12h6M9 16h3"],
  calendar: ["M4 6h16v14H4z", "M4 10h16M8 3v4M16 3v4"],
  agents: ["M4 5h16v11H9l-5 4V5z", "M8 10h8"],
  more: ["M5 12h.01M12 12h.01M19 12h.01"],
};
export function icon(name, cls = "tab-bar-icon") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of PATHS[name] || []) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); svg.append(p); }
  return svg;
}
