// TOTP setup QR under the strict CSP (Ruby B1). Supabase returns `data:image/svg+xml;utf-8,<svg …>` (goqrsvg:
// one <rect style="fill:black;stroke:none"> or white per module). We NEVER put that into <img src>, inner-HTML,
// adjacent-HTML insertion, node import or appendChild. We parse it with DOMParser, read only rect geometry under exact
// rules, and draw a NEW svg with createElementNS. Anything unexpected → null → "Enter this key instead."
// No QR encoder dependency.

export const QR_PREFIX = "data:image/svg+xml;utf-8,";
export const QR_MAX_BYTES = 200 * 1024;
export const QR_MAX_RECTS = 10000;
export const QR_ALT = "QR code for your authenticator app";
const INT = /^\d{1,4}$/;
const STYLE = /^fill:(black|white);stroke:none$/;
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * @param {string} dataUrl  data.totp.qr_code from supabase.auth.mfa.enroll
 * @param {(text: string) => Document} parse  e.g. (t) => new DOMParser().parseFromString(t, "image/svg+xml")
 * @returns {{width:number, height:number, module:number, blocks:Array<{x:number,y:number}>}|null}
 */
export function parseQrSvg(dataUrl, parse) {
  try {
    if (typeof dataUrl !== "string" || !dataUrl.startsWith(QR_PREFIX)) return null;
    const text = dataUrl.slice(QR_PREFIX.length);
    if (text.length === 0 || text.length > QR_MAX_BYTES) return null;
    const doc = parse(text);
    if (!doc || !doc.documentElement) return null;
    if (doc.getElementsByTagName("parsererror").length > 0) return null;
    const root = doc.documentElement;
    if ((root.localName ?? root.tagName) !== "svg") return null;
    const all = root.getElementsByTagName("*");
    if (all.length > QR_MAX_RECTS) return null;
    const blocks = [];
    let width = 0, height = 0, module = null;
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if ((el.localName ?? el.tagName) !== "rect") return null;          // script, image, foreignObject, g, style, a … → refuse
      const v = ["x", "y", "width", "height"].map((a) => el.getAttribute(a));
      if (!v.every((s) => typeof s === "string" && INT.test(s))) return null;
      const [x, y, w, hgt] = v.map(Number);
      if ([x, y, w, hgt].some((n) => n < 0 || n > 2000) || w === 0 || hgt === 0) return null;
      const m = STYLE.exec(el.getAttribute("style") ?? "");
      if (!m) return null;
      width = Math.max(width, x + w); height = Math.max(height, y + hgt);
      if (width > 2000 || height > 2000) return null;
      if (m[1] === "black") {
        if (w !== hgt) return null;
        if (module === null) module = w; else if (module !== w) return null;
        blocks.push({ x, y });
      }
    }
    if (module === null || blocks.length === 0) return null;
    return { width, height, module, blocks };
  } catch { return null; }
}

/** Draw a fresh SVG (dark on light always, 4-module quiet zone). Sized by the CSS class `totp-qr`. */
export function buildQrSvg(doc, model, alt = QR_ALT) {
  const q = 4 * model.module;
  const W = model.width + 2 * q, H = model.height + 2 * q;
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "totp-qr");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", alt);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("focusable", "false");
  const bg = doc.createElementNS(SVG_NS, "rect");
  for (const [k, v] of [["x", "0"], ["y", "0"], ["width", String(W)], ["height", String(H)], ["fill", "#fff"]]) bg.setAttribute(k, v);
  svg.appendChild(bg);
  for (const b of model.blocks) {
    const r = doc.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(b.x + q)); r.setAttribute("y", String(b.y + q));
    r.setAttribute("width", String(model.module)); r.setAttribute("height", String(model.module));
    r.setAttribute("fill", "#000");
    svg.appendChild(r);
  }
  return svg;
}

/**
 * The "Add to an authenticator on this phone" link target, or null to hide the link (Ruby B1): only if
 * new URL(uri) parses, protocol otpauth:, host totp, and the secret parameter equals the enrolled secret.
 */
export function safeOtpauthUri(uri, secret) {
  try {
    if (typeof uri !== "string" || typeof secret !== "string" || !secret) return null;
    const u = new URL(uri);
    if (u.protocol !== "otpauth:" || u.host !== "totp") return null;
    if (u.searchParams.get("secret") !== secret) return null;
    return u.href;
  } catch { return null; }
}

/** "ABCDEFGHIJKL" → "ABCD EFGH IJKL" (display only; Copy key copies the plain secret). */
export function groupSecret(secret) {
  return String(secret ?? "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
}
