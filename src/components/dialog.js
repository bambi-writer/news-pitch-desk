import { h, replace } from "./dom.js";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Modal sheet / alert dialog. Traps focus, closes on Escape, restores focus to the opener, makes the app inert behind it.
// build(body, footer, api) fills the sheet; api = {close, labelledBy}. `initialFocus` is a selector inside the sheet.
export function openDialog({ title, role = "dialog", build, initialFocus, onClose }) {
  const opener = document.activeElement;
  const appRoot = document.querySelector(".app");
  const titleId = "dlg-title-" + Math.random().toString(36).slice(2, 8);
  const body = h("div", { class: "sheet-body stack" });
  const footer = h("div", { class: "sheet-footer" });
  const sheet = h("div", { class: "sheet", role, "aria-modal": "true", "aria-labelledby": titleId },
    h("div", { class: "sheet-grabber", "aria-hidden": "true" }),
    h("div", { class: "sheet-header glass" }, h("h2", { id: titleId, tabindex: "-1" }, title)), body, footer);
  const scrim = h("div", { class: "sheet-scrim" });
  const wrap = h("div", { class: "sheet-layer" }, scrim, sheet);
  let closed = false;
  const close = (result) => {
    if (closed) return; closed = true;
    document.removeEventListener("keydown", onKey, true);
    wrap.remove();
    if (appRoot) appRoot.removeAttribute("inert");
    if (opener && opener.isConnected && opener.focus) opener.focus();
    if (onClose) onClose(result);
  };
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); close("cancel"); return; }
    if (e.key !== "Tab") return;
    const els = [...sheet.querySelectorAll(FOCUSABLE)].filter((x) => !x.hidden && x.offsetParent !== null || x === document.activeElement);
    if (!els.length) { e.preventDefault(); return; }
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!sheet.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  }
  scrim.addEventListener("click", () => close("cancel"));
  document.addEventListener("keydown", onKey, true);
  document.body.append(wrap);
  if (appRoot) appRoot.setAttribute("inert", "");
  build(body, footer, { close });
  const target = (initialFocus && sheet.querySelector(initialFocus)) || sheet.querySelector(FOCUSABLE);
  if (target) target.focus();
  return { close, sheet, body, footer };
}
export { replace };
