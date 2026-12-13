import { h, replace } from "../components/dom.js";
import { banner, button, linkButton } from "../components/states.js";
import { MAX_BYTES, previewCsv, stripContactColumns } from "../lib/csv-preview.js";

const KINDS = {
  experts: {
    title: "Upload experts", caption: "Faculty list as a CSV file.", label: "Faculty CSV file", endpoint: "/api/experts/import", noun: "Experts",
    columns: "name, title, rank, department, profile_url, email, phone, expertise, beats, media_ready, media_trained, media_bio, notes",
    privacy: "Contact details stay private. They're stored behind your login and are never put in an email.",
    success: "Experts marked media ready can be matched to stories.",
  },
  reporters: {
    title: "Upload reporters", caption: "Names and outlets as a CSV file.", label: "Reporter CSV file", endpoint: "/api/reporters/import", noun: "Reporters",
    columns: "name, outlet, domain, beats, role, notes",
    privacy: "Names and outlets only. The app doesn't collect email addresses or phone numbers.",
    success: "Contact columns were not imported.",
  },
};
// Plain sentences for the server's skipped-row codes (matches netlify/functions/_lib/csv.mts REJECT_MESSAGES).
export const REJECT_TEXT = {
  missing_name: "The name is blank.", bad_name: "The name has no letters.", duplicate: "This person is listed twice. The first row was kept.",
  unknown_beat: "A beat in this row is not one of the 12 beats.", bad_email: "The email address doesn't look right.", bad_url: "The profile link must start with https://.",
  bad_yes_no: "Media ready and media trained must be yes or no.", bad_domain: "The outlet web address doesn't look right.",
};
export const rejectReason = (x) => (typeof x?.message === "string" && x.message) || REJECT_TEXT[x?.code] || "This row was skipped.";
const fmtKb = (n) => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`);

export function describeError(code, extra) {
  return {
    large: "That file is over 1 MB. Split it into smaller files and try again.",
    type: "Choose a CSV file. In Excel, use File > Save As > CSV.",
    "missing-column": `This file is missing a column: ${extra}. Check the column names against the list above.`,
    empty: "That file has no rows.",
    unclosed: "That file has a quote that never closes. Check it and try again.",
  }[code];
}

function makePage(kind) {
  const K = KINDS[kind];
  return async function renderUpload(ctx) {
    const area = h("div", { class: "stack" });
    replace(ctx.container, h("div", { class: "page page-upload" },
      h("p", null, h("a", { href: "/more", "aria-label": "Back to More" }, "‹ More")),
      h("h1", { class: "page-title", tabindex: "-1" }, K.title),
      h("p", { class: "page-lede" }, K.caption),
      kind === "experts" ? h("p", null, "Save Excel files as CSV first. (File > Save As > CSV)") : null,
      h("p", { class: "muted" }, `Columns: ${K.columns}`),
      h("p", { class: "muted" }, K.privacy),
      area));
    let text = "";

    const idle = (msg) => {
      const input = h("input", { type: "file", accept: ".csv,text/csv", id: "csv-file", class: "visually-hidden", tabindex: "-1", onchange: onPick });
      const choose = button("Choose file", () => input.click(), "btn btn-primary");
      replace(area, msg ? banner("error", msg) : null, h("label", { for: "csv-file", class: "visually-hidden" }, K.label), input, h("div", { class: "row" }, choose));
      if (msg) ctx.alert(msg);
    };

    async function onPick(e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > MAX_BYTES) return idle(describeError("large"));
      if (!/\.csv$/i.test(file.name) && !/csv|text\/plain/.test(file.type)) return idle(describeError("type"));
      replace(area, h("p", { role: "status" }, "Reading file…"));
      text = await file.text();
      const p = previewCsv(text, kind);
      if (p.error) return idle(describeError(p.error, p.column));
      const importBtn = button(`Import ${p.good}`, () => doImport(importBtn, p), "btn btn-primary", { "aria-label": `Import ${p.good} rows` });
      if (!p.good) importBtn.disabled = true;
      replace(area,
        h("p", { role: "status" }, `${file.name} · ${fmtKb(file.size)} · ${p.rows} rows`),
        h("p", null, "Check these before you import."),
        p.ignoredContact ? h("p", { class: "muted" }, "Email and phone columns are ignored.") : null,
        h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Preview table" },
          h("table", { class: "table" }, h("caption", { class: "visually-hidden" }, "Preview of the first 10 rows"),
            h("thead", null, h("tr", null, h("th", { scope: "col" }, "Row"), p.headers.map((c) => h("th", { scope: "col" }, c)))),
            h("tbody", null, p.sample.map((r) => h("tr", null, h("td", null, String(r.row)), r.cells.map((c) => h("td", null, c))))))),
        p.problems.length ? h("section", null, h("h2", null, "Needs attention"), h("p", null, `${p.problems.length} rows need attention`), h("ul", null, p.problems.slice(0, 50).map((t) => h("li", null, t)))) : null,
        !p.good ? h("p", { class: "muted" }, "No rows can be imported from this file.") : null,
        h("div", { class: "row" }, button("Cancel", () => { text = ""; idle(); }, "btn btn-secondary"), importBtn));
    }

    async function doImport(btn) {
      btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = "Importing…";
      try {
        const body = kind === "reporters" ? stripContactColumns(text) : text;
        const r = await ctx.api.postText(K.endpoint, body, "text/csv", { signal: ctx.signal });
        const rej = r?.rejected ?? [];
        text = "";
        replace(area,
          h("p", { role: "status" }, `Imported ${r?.imported ?? 0}. ${rej.length} skipped.`),
          h("p", { class: "muted" }, r?.note || K.success),
          Array.isArray(r?.unknownColumns) && r.unknownColumns.length ? h("p", { class: "muted" }, `Columns that were skipped: ${r.unknownColumns.join(", ")}.`) : null,
          rej.length ? h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Skipped rows" }, h("table", { class: "table" }, h("caption", { class: "visually-hidden" }, "Skipped rows"),
            h("thead", null, h("tr", null, h("th", { scope: "col" }, "Row"), h("th", { scope: "col" }, "Reason"))),
            h("tbody", null, rej.map((x) => h("tr", null, h("td", null, String(x.row ?? "")), h("td", null, rejectReason(x))))))) : null,
          h("div", { class: "row" }, button("Upload More", () => idle(), "btn btn-secondary"), linkButton("/", "Open Today", "btn btn-primary")));
      } catch (err) {
        if (err?.name === "AbortError" || err?.handled) return;
        btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = `Import ${previewCsv(text, kind).good}`;
        const off = err?.status === 0 || navigator.onLine === false;
        const m = off ? "You're offline. Connect to import." : "Couldn't import. Nothing was saved. Try again.";
        ctx.alert(m);
        area.prepend(banner(off ? "offline" : "error", m));
      }
    }
    idle();
  };
}
export const renderUploadExperts = makePage("experts");
export const renderUploadReporters = makePage("reporters");
