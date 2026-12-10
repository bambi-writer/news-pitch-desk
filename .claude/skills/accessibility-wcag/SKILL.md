---
name: accessibility-wcag
description: "WCAG 2.1/2.2 AA requirements for this app and its emails, including ADA Title II context. Use when designing, building, testing or reviewing any UI or email."
user-invocable: false
---

# Accessibility (WCAG AA)

- **Legal baseline:** ADA Title II rule → WCAG 2.1 AA; DOJ extended compliance to **April 26, 2027** for large public entities [V]. Build to **WCAG 2.2 AA**.
- Semantic HTML first (landmarks, headings in order, lists, buttons vs links); ARIA only when needed.
- Keyboard: everything reachable and operable; visible focus (not hidden by sticky glass bars, 2.4.11); logical order; no traps (dialogs/sheets trap and restore focus correctly).
- Contrast: text 4.5:1, large text and UI components 3:1, **measured over glass backgrounds** in light and dark.
- Targets ≥ 24×24 CSS px (2.5.8); this app aims for 44×44.
- Respect `prefers-reduced-motion` and `prefers-reduced-transparency`; no flashing.
- Colour never the only signal (badges have text: *New*, *Cultivating*, sensitivity).
- Streaming chat: `aria-live="polite"` region, announce completion, don't announce every token.
- Forms (login, upload, settings): labels, error text tied with `aria-describedby`, error summary.
- Diffs in the Agent Console: show added/removed with text markers, not colour alone.
- **Emails:** real text (not images), headings, sufficient contrast, descriptive link text, plain-text alternative part.
- Tools: axe in CI, manual VoiceOver (iPhone) and TalkBack (Android) passes (doc 09).
