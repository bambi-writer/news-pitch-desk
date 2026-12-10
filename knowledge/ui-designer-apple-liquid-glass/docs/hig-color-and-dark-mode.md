# HIG: Color and Dark Mode

Sources (retrieved 2026-12-10):
- https://developer.apple.com/design/human-interface-guidelines/color
- https://developer.apple.com/design/human-interface-guidelines/dark-mode

## Color
- Make sure every colour works in **light, dark and increased-contrast** contexts.
- Use **semantic** (dynamic) colours, defined by purpose ("label", "separator") rather than by hue. Don't redefine their meaning.
- **Don't rely on colour alone.** People with colour blindness may not tell the difference. Pair colour with text or a symbol, e.g. "Sensitive" plus an icon, not just red.
- **Liquid Glass colour:**
  - Glass has no colour of its own. It picks up the colour of what is behind it.
  - Apply colour sparingly, only for emphasis such as status or the primary action.
  - Avoid similar colours in control labels and content backgrounds.

## Dark Mode
- People expect apps to respect their choice. Use colours that adapt to the appearance.
- **Contrast must be at least 4.5:1** in both appearances. Test with Increase Contrast and Reduce Transparency, separately and together.
- Dark Mode has **base** and **elevated** background sets. Elevated (lighter) surfaces sit above base ones, e.g. the Approve sheet over the list.
- Web: implement with `prefers-color-scheme` and CSS custom properties. Set `color-scheme: light dark` so form controls adapt too.
