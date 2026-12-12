# What's new in WCAG 2.2 (for Quartz)

Source (retrieved 2026-12-12): https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/

- WCAG 2.2 became a W3C Recommendation on 5 October 2023. It adds 9 success criteria and removes **4.1.1 Parsing** (obsolete).
- New at levels **A and AA** (our target is AA):
  - **2.4.11 Focus Not Obscured (Minimum), AA:** a focused component is not entirely hidden by author content, such as sticky headers, footers or banners.
  - **2.5.7 Dragging Movements, AA:** anything done by dragging also works with a single pointer without dragging.
  - **2.5.8 Target Size (Minimum), AA:** pointer targets are at least **24×24 CSS px**. Exceptions: enough spacing, an equivalent control, inline links, user-agent controls, or essential.
  - **3.2.6 Consistent Help, A:** help links or contact appear in the same relative order on every page.
  - **3.3.7 Redundant Entry, A:** don't make people re-enter information already given in the same process. Auto-fill it or let them select it.
  - **3.3.8 Accessible Authentication (Minimum), AA:** no cognitive test (remembering or transcribing) to log in, unless there's help. **Allowing password managers and paste counts.**
- AAA only, for reference: 2.4.12 Focus Not Obscured (Enhanced), 2.4.13 Focus Appearance, 3.3.9 Accessible Authentication (Enhanced).

## Checks for News Pitch Desk
- The glass tab bar and any sticky header must not cover the focused item. Add `scroll-padding` and test by tabbing through Today.
- All buttons and chips are ≥24×24 px; we aim for 44×44 per the HIG.
- **Reordering beats or reporters:** provide Move up / Move down buttons as well as drag.
- **Login:** `autocomplete="current-password"`, paste allowed, and no CAPTCHA.
- **Pitch drafting:** the story and expert chosen on the previous screen carry over; never ask again.
- axe-core covers only some of these; 2.4.11 and 3.3.7 need manual or scripted checks.
