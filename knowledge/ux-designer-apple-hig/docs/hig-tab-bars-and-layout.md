# HIG: Tab bars and Layout

Sources (retrieved 2026-12-10):
- https://developer.apple.com/design/human-interface-guidelines/tab-bars
- https://developer.apple.com/design/human-interface-guidelines/layout

## Tab bars
- Tab bars are **for navigation, not actions.** "Draft pitch" or "Approve" never go in the tab bar.
- Keep the tab bar visible across sections. Hide it only for modal views, e.g. the Approve sheet.
- Use the right number of tabs and **avoid overflow ("More") tabs**.
- **Don't disable or hide tab buttons** when their content is empty. Show an empty state instead.
- Give every tab a **label**, and use familiar, scalable icons.
- **Badges** mark critical information only, e.g. a count of proposals awaiting approval.
- On iOS the tab bar floats at the bottom on Liquid Glass, with content peeking through.
- Prefer a monochrome tab bar when the content is colourful.

## Layout
- **Order content by importance**, in reading order: the top story angle goes first.
- Align elements and indent to show hierarchy. **Group** related items with space, containers or separators.
- **Progressive disclosure:**
  - The card shows the angle, beat, score and the best-matched expert.
  - The detail view shows the reporters, why it matched, and the draft.
- **Differentiate controls from content.** Glass goes on controls, never on story cards.
- Adapt to **size classes, not devices**. Be ready for Dynamic Type and larger text. Respect safe areas.

## Our tabs (4)
**Today** · **Experts** · **Reporters** · **Console**

Settings sits in a toolbar button on Today. The Console badge shows the number of proposals awaiting the owner.
