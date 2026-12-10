// WCAG 2.x relative luminance + contrast ratio, and a parser for our tokens.css.
export function luminance(hex) {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
export function readTokens(css) {
  const light = {}, dark = {};
  const darkStart = css.indexOf("prefers-color-scheme: dark");
  for (const m of css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) (m.index > darkStart && darkStart > 0 ? dark : light)[m[1]] = m[2];
  return { light, dark: { ...light, ...dark } };
}
