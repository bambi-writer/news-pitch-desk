# HIG: Materials and Liquid Glass

Source (retrieved 2026-12-10): https://developer.apple.com/design/human-interface-guidelines/materials

- Apple platforms have two kinds of material: **Liquid Glass** and the **standard materials** (ultra-thin, thin, regular, thick).
- Liquid Glass is a **functional layer for controls and navigation** (tab bars, sidebars, toolbars) that floats above the content layer.
- **Don't use Liquid Glass in the content layer.** Cards and story lists are content. They use solid or standard-material surfaces, not glass.
- **Use it sparingly.** On custom controls, reserve it for the most important functional elements.
- It comes in two variants, **regular** and **clear**:
  - Use clear only over visually rich backgrounds.
  - Add a dimming layer behind clear glass when contrast needs it.
- Choose materials by **semantic meaning**, not by the colour they seem to give, because system settings change their appearance.
- Use vibrant or system colours for text on materials. Thicker (more opaque) materials give better contrast for fine text.

## Web translation for News Pitch Desk
- There is no native Liquid Glass on the web. Approximate it:
  - `backdrop-filter: blur() saturate()`
  - a translucent fill
  - a 1px inner highlight
  - a soft shadow
- Apply it **only** to the bottom tab bar, the top toolbar and the Approve sheet's header.
- **Reduce Transparency** (`prefers-reduced-transparency: reduce`) and **Increase Contrast** (`prefers-contrast: more`) swap the glass for a solid fill. So does `@supports not (backdrop-filter: ...)`.
