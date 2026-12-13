import { h, replace } from "../components/dom.js";
import { TOOLS, PROJECT, INTRO } from "./resources-data.js";

const group = (title, items) => h("section", { class: "story-section" }, h("h2", null, title),
  h("ul", { class: "stack" }, items.map((i) => h("li", null, h("a", { href: i.href, ...(i.href.startsWith("http") ? { rel: "noopener noreferrer" } : {}) }, i.text)))));

export async function renderResources(ctx) {
  replace(ctx.container, h("div", { class: "page page-resources" },
    h("h1", { class: "page-title", tabindex: "-1" }, "Resources"), h("p", { class: "page-lede" }, INTRO), group("Tools we use", TOOLS), group("Project", PROJECT)));
}
