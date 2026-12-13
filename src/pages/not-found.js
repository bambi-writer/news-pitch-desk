import { h, replace } from "../components/dom.js";
import { stateBlock, linkButton } from "../components/states.js";
export async function renderNotFound(ctx) {
  replace(ctx.container, h("div", { class: "page" }, h("h1", { class: "page-title", tabindex: "-1" }, "Page not found"),
    stateBlock("That page doesn't exist.", "Check the address, or go back to Today.", linkButton("/", "Open Today", "btn btn-primary"))));
}
