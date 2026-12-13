import { h, replace } from "../components/dom.js";
import { stateBlock, linkButton } from "../components/states.js";

// The article is rendered at build time by scripts/build-pages.mjs (escape-first renderer) into
// /how-it-works/index.html. We fetch that same-origin static file and import its #static-prose node (no HTML-string sinks).
export async function renderHowItWorks(ctx) {
  const host = h("div", { class: "prose" });
  replace(ctx.container, h("div", { class: "page page-how" }, h("h1", { class: "page-title", tabindex: "-1" }, "How it works"), host));
  try {
    const res = await fetch("/how-it-works/", { headers: { accept: "text/html" }, credentials: "same-origin", signal: ctx.signal });
    if (!res.ok) throw new Error("missing");
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const prose = doc.getElementById("static-prose");
    if (!prose) throw new Error("missing");
    for (const n of [...prose.childNodes]) host.append(document.importNode(n, true));
  } catch (e) {
    if (e?.name === "AbortError") return;
    replace(host, stateBlock("This page isn't ready yet.", "", linkButton("/", "Open Today", "btn btn-primary")));
  }
}
