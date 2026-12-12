# HIG: icons, motion and SF Symbols (for Saphire)

Sources (retrieved 2026-12-12):
- https://developer.apple.com/design/human-interface-guidelines/icons
- https://developer.apple.com/design/human-interface-guidelines/motion
- https://developer.apple.com/design/human-interface-guidelines/sf-symbols

## Interface icons
- Keep icons recognisable and highly simplified, one concept per icon.
- Keep size, level of detail, stroke weight and perspective consistent across all icons. Match icon weight to the adjacent text.
- Add padding for **optical** centring. Asymmetric icons can look off when centred geometrically.
- Draw a selected-state version only when needed; standard bars and buttons handle selection.
- Use vector formats (**SVG/PDF**).
- **Give every custom icon a text alternative** (an accessibility label).
- Use inclusive, gender-neutral figures. Add text inside an icon only when essential. Don't draw replicas of Apple hardware.
- The standard action symbols include `square.and.pencil` (compose), `trash` (delete), `xmark` (cancel), `checkmark` (done), `paperclip` (attach) and `plus` (add).

## Motion
- Add motion purposefully. Never make it the only way information is conveyed: **make motion optional** (honour Reduce Motion).
- Keep feedback animations brief and precise, and avoid animating frequent interactions.
- Let people cancel or skip motion; don't make them wait for an animation.

## SF Symbols
- Four rendering modes: monochrome, hierarchical, palette and multicolor. Use system colours so symbols adapt to Dark Mode and accessibility settings.
- Apple's terms **prohibit using symbols, or confusingly similar images, in app icons, logos or any trademarked use**.
- **[U] Licensing for the web:** the SF Symbols licence is for Apple platforms, and we could not confirm that it permits shipping symbol glyphs in a web PWA. Until the owner or FAU counsel confirms, **use an open-licence icon set** (for example, one under MIT or Apache) drawn in a similar style. Mention SF Symbol names only as a style reference.

## For News Pitch Desk
- Our icons are SVG with a shared stroke width, in `currentColor` so they follow light and dark tokens. Every icon-only button needs an `aria-label`.
- Glass transitions use `prefers-reduced-motion: reduce`, which turns them into a crossfade or no motion.
