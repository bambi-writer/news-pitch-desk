// Original line icons (24x24 viewBox, currentColor via CSS class .tab-bar-icon). Decorative: aria-hidden.
const NS = "http://www.w3.org/2000/svg";
const DOTS = { more: [[5.5, 12], [12, 12], [18.5, 12]] }; // three small filled circles
const PATHS = {
  today: ["M5 4h11a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2V4z", "M9 8h6M9 12h6M9 16h3"],
  calendar: ["M4 6h16v14H4z", "M4 10h16M8 3v4M16 3v4"],
  agents: ["M4 5h16v11H9l-5 4V5z", "M8 10h8"],
  more: [],
};
export function icon(name, cls = "tab-bar-icon") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of PATHS[name] || []) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); svg.append(p); }
  for (const [cx, cy] of DOTS[name] || []) { const c = document.createElementNS(NS, "circle"); c.setAttribute("cx", cx); c.setAttribute("cy", cy); c.setAttribute("r", "1.4"); c.setAttribute("fill", "currentColor"); c.setAttribute("stroke", "none"); svg.append(c); }
  return svg;
}
