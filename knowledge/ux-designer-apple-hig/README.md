# Knowledge: ux-designer-apple-hig

Apple HIG tab bars, layout, loading, alerts, sheets, applied to our screens and microcopy.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/ux-designer-apple-hig.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/hig-loading-alerts-sheets.md`](docs/hig-loading-alerts-sheets.md): HIG: Loading, Alerts, Sheets
- [`docs/hig-tab-bars-and-layout.md`](docs/hig-tab-bars-and-layout.md): HIG: Tab bars and Layout
- [`docs/hig-writing-onboarding-text-fields.md`](docs/hig-writing-onboarding-text-fields.md): HIG: writing, onboarding and text fields (for Diamond)

## examples/

- [`examples/approve-sheet-microcopy.md`](examples/approve-sheet-microcopy.md): Example 3: Approve sheet microcopy (Agent Console)
- [`examples/microcopy.test.mjs`](examples/microcopy.test.mjs): Lints example microcopy against HIG alert/sheet rules: button titles are 1–2 words, never "OK";
- [`examples/states-table.md`](examples/states-table.md): Example 2: States for "Draft pitch"
- [`examples/today-screen-wireframe.md`](examples/today-screen-wireframe.md): Example 1: Today screen (annotated wireframe)

## Run the examples

From the repository root:

```bash
node --test knowledge/ux-designer-apple-hig/examples/microcopy.test.mjs
```
