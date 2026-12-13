// Escape-first mini markdown renderer (Ruby B5). Build-time only (scripts/build-pages.mjs).
// Supports: headings, paragraphs, bullet/numbered lists, blockquotes, fenced code, **bold**, *italic*, `code`, links.
// No raw HTML ever passes through: all text is escaped. Link targets: https:, mailto:, or a same-origin path
// starting with exactly one "/". Everything else (javascript:, data:, vbscript:, //host, /\host) becomes plain text.
export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function safeHref(u) {
  const s = String(u).trim();
  if (/[\u0000- \u007f-\u009f\\]/.test(s)) return null;
  if (s.startsWith("/")) return s.startsWith("//") ? null : s;
  try {
    const x = new URL(s);
    if (x.protocol === "https:" || x.protocol === "mailto:") return s;
  } catch { /* not a URL */ }
  return null;
}

const INLINE = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*/g;
export function inline(raw) {
  let out = "", last = 0, m;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(raw))) {
    out += escapeHtml(raw.slice(last, m.index));
    if (m[1] !== undefined) {
      const href = safeHref(m[2]);
      out += href ? `<a href="${escapeHtml(href)}">${escapeHtml(m[1])}</a>` : escapeHtml(m[1]);
    } else if (m[3] !== undefined) out += `<strong>${escapeHtml(m[3])}</strong>`;
    else if (m[4] !== undefined) out += `<code>${escapeHtml(m[4])}</code>`;
    else out += `<em>${escapeHtml(m[5])}</em>`;
    last = m.index + m[0].length;
  }
  return out + escapeHtml(raw.slice(last));
}

export function renderMarkdown(md, { skipFirstH1 = true } = {}) {
  const lines = String(md).replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let para = [], list = null, fence = null, firstH1Skipped = !skipFirstH1;
  const flushPara = () => { if (para.length) { html.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const flushList = () => { if (list) { html.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`); list = null; } };
  for (const line of lines) {
    if (fence !== null) {
      if (/^```/.test(line)) { html.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`); fence = null; } else fence.push(line);
      continue;
    }
    if (/^```/.test(line)) { flushPara(); flushList(); fence = []; continue; }
    const hd = /^(#{1,4})\s+(.*)$/.exec(line);
    if (hd) {
      flushPara(); flushList();
      const lvl = hd[1].length;
      if (lvl === 1 && !firstH1Skipped) { firstH1Skipped = true; continue; }
      html.push(`<h${Math.max(2, lvl)}>${inline(hd[2].trim())}</h${Math.max(2, lvl)}>`);
      continue;
    }
    const ul = /^\s*[-*]\s+(.*)$/.exec(line), ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const tag = ul ? "ul" : "ol";
      if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
      list.items.push((ul || ol)[1]);
      continue;
    }
    const bq = /^>\s?(.*)$/.exec(line);
    if (bq) { flushPara(); flushList(); html.push(`<blockquote><p>${inline(bq[1])}</p></blockquote>`); continue; }
    if (line.trim() === "") { flushPara(); flushList(); continue; }
    flushList();
    para.push(line.trim());
  }
  if (fence !== null) html.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
  flushPara(); flushList();
  return html.join("\n");
}
