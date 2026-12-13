// Maps the real app's in-page links onto the demo's own paths, so a click in the demo stays in the demo.
// "/" -> "/demo/", "/stories/x[/draft][?q]" -> "/demo/stories/x[/draft][?q]". Anything else is left alone.
export function toDemoPath(href) {
  if (typeof href !== "string") return href;
  if (href === "/") return "/demo/";
  if (/^\/stories\/[^/?#]+(\/draft)?\/?([?#].*)?$/.test(href)) return `/demo${href}`;
  return href;
}
export const isDemoPath = (p) => typeof p === "string" && /^\/demo(\/|$|\?)/.test(p);
