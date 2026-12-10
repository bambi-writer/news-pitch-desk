---
name: liquid-glass-visual-design
description: "Apple-style Liquid Glass visual language implemented with CSS design tokens: materials, type, colour, icons, motion. Use for visual design and styling work."
user-invocable: false
---

# Liquid Glass visual design (web implementation)

- **Materials:** translucent layers for bars, sheets and floating controls using `backdrop-filter: blur() saturate()` over a solid fallback (`@supports not (backdrop-filter: …)`). Content surfaces stay **opaque** for readability; glass is for chrome, not body text.
- **Tokens** in `src/styles/tokens.css`: colour (light/dark via `prefers-color-scheme`), glass tint/blur levels, radii (continuous, large), spacing (4-pt grid), elevation, motion durations.
- **Type:** system font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`); clear hierarchy (large title, headline, body, caption); rem units.
- **Colour:** one accent; beat colours as small tags only, never the sole signal (add text labels). Check contrast **on top of glass in both modes**: text ≥ 4.5:1, large text/UI ≥ 3:1.
- **Motion:** short, physical spring-like transitions; honour `prefers-reduced-motion` and `prefers-reduced-transparency` (switch glass to opaque).
- **Icons:** simple line icons with text labels in the tab bar; app icon and maskable variants for the manifest.
- **Email digests** use a simple, opaque, high-contrast layout (no blur in email).
- Do not copy Apple's trademarks, SF Symbols artwork or screenshots; evoke the style with original assets.
