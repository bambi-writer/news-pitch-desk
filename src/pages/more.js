import { h, replace } from "../components/dom.js";
import { button } from "../components/states.js";
import { isStandalone } from "../pwa/install-hint.js";

const row = (href, label, caption, extra) => h("li", null, h("a", { class: "card", href, ...(extra || {}) }, h("span", { class: "card-title" }, label), caption ? h("span", { class: "muted" }, caption) : null));

export async function renderMore(ctx) {
  const stepStatus = h("span", { class: "muted" }, "Checking…");
  const stepLink = h("a", { class: "card", href: "/two-step", "aria-label": "Two-step login, Checking" }, h("span", { class: "card-title" }, "Two-step login"), stepStatus);
  const installHost = h("div", { id: "more-install" });
  const emailLine = h("p", { class: "muted" });
  const signOutBtn = button("Sign out", () => ctx.confirmAndSignOut(signOutBtn, { unsaved: false }), "btn btn-danger");

  replace(ctx.container, h("div", { class: "page page-more" },
    h("h1", { class: "page-title", tabindex: "-1" }, "More"),
    h("section", { class: "story-section" }, h("h2", null, "Setup"),
      h("ul", { class: "card-list" }, row("/more/experts", "Upload experts", "Faculty list as a CSV file"), row("/more/reporters", "Upload reporters", "Names and outlets as a CSV file"))),
    h("section", { class: "story-section" }, h("h2", null, "Account"),
      h("ul", { class: "card-list" }, h("li", null, stepLink),
        isStandalone() ? null : h("li", null, h("button", { type: "button", class: "card", onclick: () => ctx.mountInstall?.(installHost, { force: true }) }, h("span", { class: "card-title" }, "Install on your phone"))))),
    installHost,
    h("section", { class: "story-section" }, h("h2", null, "Help"),
      h("ul", { class: "card-list" }, row("/how-it-works", "How it works"), row("/resources", "Resources"), h("li", null, h("a", { class: "card", href: "/guide/" }, h("span", { class: "card-title" }, "Guide")))),
      h("p", { class: "muted" }, "Digests arrive at 7:30 a.m. and 2:30 p.m. ET, and a Sunday 5 p.m. wrap-up.")),
    emailLine, h("div", { class: "row" }, signOutBtn)));

  try {
    const st = await ctx.getTwoStepStatus();
    if (ctx.signal.aborted) return;
    const label = st === "on" ? "On" : st === "off" ? "Not set up" : "Can't check";
    stepStatus.textContent = label;
    stepLink.setAttribute("aria-label", `Two-step login, ${label}`);
  } catch { stepStatus.textContent = "Can't check"; stepLink.setAttribute("aria-label", "Two-step login, Can't check"); }
  try { const email = await ctx.getEmail(); if (email && !ctx.signal.aborted) emailLine.textContent = `You're signed in as ${email}`; } catch { /* caption only */ }
}
