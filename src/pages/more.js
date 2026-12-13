import { h, replace } from "../components/dom.js";
import { button } from "../components/states.js";
import { isStandalone } from "../pwa/install-hint.js";
import { hasUnsaved } from "../lib/unsaved.js";

// One control per <li>. Rows use .list-row (block, no underline, >= 44 px); the Install row is a real button.
const link = (href, label, caption) => h("li", null, h("a", { class: "list-row card", href }, h("span", { class: "card-title" }, label), caption ? h("span", { class: "muted" }, ` ${caption}`) : null));

export async function renderMore(ctx) {
  const stepStatus = h("span", { class: "muted" }, "Checking\u2026");
  const stepLink = h("a", { class: "list-row card", href: "/two-step", "aria-label": "Two-step login, Checking" }, h("span", { class: "card-title" }, "Two-step login"), " ", stepStatus);
  const installHost = h("div", { id: "more-install" });
  const emailLine = h("p", { class: "muted" });
  const signOutBtn = button("Sign out", () => ctx.confirmAndSignOut(signOutBtn, { unsaved: hasUnsaved() }), "btn btn-danger");
  const consoleHost = h("div", { class: "stack" });

  replace(ctx.container, h("div", { class: "page page-more" },
    h("h1", { class: "page-title", tabindex: "-1" }, "More"),
    h("section", { class: "story-section" }, h("h2", null, "Setup"),
      h("ul", { class: "card-list" }, link("/more/experts", "Upload experts", "Faculty list as a CSV file"), link("/more/reporters", "Upload reporters", "Names and outlets as a CSV file"))),
    h("section", { class: "story-section" }, h("h2", null, "Account"),
      h("ul", { class: "card-list" }, h("li", null, stepLink),
        isStandalone() ? null : h("li", null, h("button", { type: "button", class: "list-row", onclick: () => ctx.mountInstall?.(installHost, { force: true }) }, h("span", { class: "card-title" }, "Install on your phone"))))),
    installHost,
    ctx.consoleSwitch ? h("section", { class: "story-section" }, h("h2", null, "Agent Console"), consoleHost) : null,
    h("section", { class: "story-section" }, h("h2", null, "Help"),
      h("ul", { class: "card-list" }, link("/how-it-works", "How it works"), link("/resources", "Resources"), h("li", null, h("a", { class: "list-row card", href: "/guide/" }, h("span", { class: "card-title" }, "Guide")))),
      h("p", { class: "muted" }, "Digests arrive at 7:30 a.m. and 2:30 p.m. ET, and a Sunday 5 p.m. wrap-up.")),
    emailLine, h("div", { class: "row" }, signOutBtn)));

  if (ctx.consoleSwitch) drawConsole(ctx, consoleHost);

  try {
    const st = await ctx.getTwoStepStatus();
    if (ctx.signal.aborted) return;
    const label = st === "on" ? "On" : st === "off" ? "Not set up" : "Can't check";
    stepStatus.textContent = label;
    stepLink.setAttribute("aria-label", `Two-step login, ${label}`);
  } catch { stepStatus.textContent = "Can't check"; stepLink.setAttribute("aria-label", "Two-step login, Can't check"); }
  try { const email = await ctx.getEmail(); if (email && !ctx.signal.aborted) emailLine.textContent = `You're signed in as ${email}`; } catch { /* caption only */ }
}

// Kill switch (Ruby L2): turning it off is one click; turning it on needs a fresh 6-digit code (a step-up).
function drawConsole(ctx, host) {
  let state = ctx.consoleState?.() ?? "unknown"; // "on" | "off" | "unknown" until the switch is read
  let envOff = false;
  const status = h("p", { role: "status" });
  Promise.resolve(ctx.getConsoleSwitch?.()).then((r) => { if (!r || ctx.signal.aborted) return; envOff = r.envEnabled === false; state = r.enabled === false || r.effective === false ? "off" : "on"; draw(); }).catch(() => {});
  const draw = () => {
    const label = state === "on" ? "On" : state === "off" ? "Off" : "Unknown";
    const input = h("input", { id: "console-code", class: "input", type: "text", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]*", maxlength: "6", "aria-describedby": "console-code-hint" });
    const err = h("p", { class: "field-error", role: "alert", hidden: true });
    const fail = (e) => { err.textContent = e?.message || "Couldn't change the Agent Console. Try again."; err.hidden = false; };
    const turnOff = button("Turn off", async (ev) => {
      ev.currentTarget.disabled = true;
      try { const r = await ctx.consoleSwitch(false); state = "off"; status.textContent = "The Agent Console is turned off."; ctx.setAgentsVisible?.(false); draw(); }
      catch (e) { if (!e?.handled) fail(e); ev.currentTarget.disabled = false; }
    }, "btn btn-danger");
    const turnOn = button("Turn on", async (ev) => {
      if (input.value.length !== 6) { fail({ message: "Enter the 6-digit code from your authenticator app." }); return; }
      ev.currentTarget.disabled = true; err.hidden = true;
      try { const r = await ctx.consoleSwitch(true, input.value); state = r?.effective === false ? "off" : "on"; status.textContent = state === "on" ? "The Agent Console is turned on." : "The Agent Console is still off. It also needs the site setting CONSOLE_ENABLED."; ctx.reprobe?.(); draw(); }
      catch (e) { if (!e?.handled) fail(e); ev.currentTarget.disabled = false; }
    }, "btn btn-primary");
    input.addEventListener("input", () => { input.value = input.value.replace(/\D/g, "").slice(0, 6); });
    replace(host, h("p", null, `Agent Console: ${label}`),
      envOff ? h("p", { class: "muted" }, "The Agent Console also needs the CONSOLE_ENABLED setting turned on in Netlify.") : null,
      state === "off" ? h("div", { class: "field" }, h("label", { class: "field-label", for: "console-code" }, "6-digit code"), h("p", { class: "field-hint", id: "console-code-hint" }, "Enter the 6-digit code from your authenticator app to turn it on."), input, err) : null,
      h("div", { class: "row" }, state === "off" ? turnOn : turnOff), status);
  };
  draw();
}
