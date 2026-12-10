# Knowledge: ui-designer-apple-liquid-glass

Apple HIG materials (Liquid Glass), color, dark mode, typography, accessibility, translated to CSS.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/ui-designer-apple-liquid-glass.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/hig-color-and-dark-mode.md`](docs/hig-color-and-dark-mode.md): HIG: Color and Dark Mode
- [`docs/hig-materials-liquid-glass.md`](docs/hig-materials-liquid-glass.md): HIG: Materials and Liquid Glass
- [`docs/hig-typography-and-accessibility.md`](docs/hig-typography-and-accessibility.md): HIG: Typography and Accessibility (visual parts)

## examples/

- [`examples/contrast.mjs`](examples/contrast.mjs): WCAG 2.x relative luminance + contrast ratio, and a parser for our tokens.css.
- [`examples/contrast.test.mjs`](examples/contrast.test.mjs): contrast.test.mjs
- [`examples/glass.css`](examples/glass.css): Liquid-Glass-style surface for the functional layer ONLY (tab bar, toolbar, sheet header).
- [`examples/tokens.css`](examples/tokens.css): News Pitch Desk design tokens (Saphire). Semantic names; values adapt to light/dark/contrast.

## Run the examples

From the repository root:

```bash
node --test knowledge/ui-designer-apple-liquid-glass/examples/contrast.test.mjs
```
