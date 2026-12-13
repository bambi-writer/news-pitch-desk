// Generates the static pages public/how-it-works/index.html and public/resources/index.html.
// Markdown is rendered by the escape-first renderer (src/lib/markdown.js): no raw HTML, safe link targets only.
// Each page is a full document (CSP-clean: no inline script/style) that loads /app.js, which takes over the route.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderMarkdown, escapeHtml } from "../src/lib/markdown.js";
import { TOOLS, PROJECT, INTRO } from "../src/pages/resources-data.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function pageHtml({ title, h1, bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f2f2f7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · News Pitch Desk</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="stylesheet" href="/app.css">
</head>
<body>
<div id="app">
<main class="app-main"><div class="page"><h1 class="page-title">${escapeHtml(h1)}</h1>
<article id="static-prose" class="prose">
${bodyHtml}
</article></div></main>
</div>
<script type="module" src="/app.js"></script>
</body>
</html>
`;
}

const list = (items) => `<ul>${items.map((i) => `<li><a href="${escapeHtml(i.href)}">${escapeHtml(i.text)}</a></li>`).join("")}</ul>`;

export function buildPages() {
  const md = readFileSync(join(root, "src/content/how-it-works.md"), "utf8");
  const pages = {
    "how-it-works": pageHtml({ title: "How it works", h1: "How it works", bodyHtml: renderMarkdown(md) }),
    "resources": pageHtml({ title: "Resources", h1: "Resources", bodyHtml: `<p>${escapeHtml(INTRO)}</p>\n<h2>Tools we use</h2>${list(TOOLS)}\n<h2>Project</h2>${list(PROJECT)}` }),
  };
  for (const [dir, html] of Object.entries(pages)) {
    mkdirSync(join(root, "public", dir), { recursive: true });
    writeFileSync(join(root, "public", dir, "index.html"), html);
  }
  return Object.keys(pages);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log("build-pages: wrote", buildPages().map((d) => `public/${d}/index.html`).join(", "));
