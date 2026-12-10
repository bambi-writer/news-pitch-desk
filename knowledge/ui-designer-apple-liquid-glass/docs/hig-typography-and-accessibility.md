# HIG: Typography and Accessibility (visual parts)

Sources (retrieved 2026-12-10):
- https://developer.apple.com/design/human-interface-guidelines/typography
- https://developer.apple.com/design/human-interface-guidelines/accessibility

- **iOS text sizes: default 17 pt, minimum 11 pt.**
- Use the built-in text styles so the hierarchy is consistent and **Dynamic Type** works.
- Keep truncation to a minimum at large sizes. Let people enlarge text **at least 200%**.
- Contrast minimums (from the accessibility table):

  | Text size | Weight | Minimum ratio |
  |---|---|---|
  | up to 17 pt | all | **4.5:1** |
  | 18 pt and up | all | **3:1** |
  | any | bold | 3:1 |

  If the defaults can't meet these, provide a higher-contrast scheme when Increase Contrast is on.
- **Control size on iOS: default 44×44 pt, minimum 28×28 pt.** We use 44 everywhere.
- Motion: be cautious with fast or blinking animation. Honour **Reduce Motion** by removing parallax and bounce, using fades, and tightening springs.

## Web translation
- Body text is `font: 17px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif` in `rem` units, so browser zoom and iOS text-size settings scale it.
- Our floor is 12px; nothing smaller ships.
- Touch targets are at least 44×44 CSS px (which also meets WCAG 2.2 2.5.8).
- `@media (prefers-reduced-motion: reduce)` turns transitions into opacity fades.
