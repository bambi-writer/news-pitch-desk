# HIG: Loading, Alerts, Sheets

Sources (retrieved 2026-12-10):
- https://developer.apple.com/design/human-interface-guidelines/loading
- https://developer.apple.com/design/human-interface-guidelines/alerts
- https://developer.apple.com/design/human-interface-guidelines/sheets

## Loading
- **Show something as soon as possible.** Use the cached last digest or skeleton cards, never a blank screen.
- Let people do other things while content loads.
- Say clearly that content is loading, and roughly how long it might take, when it takes more than a moment. Example: "Drafting pitch… usually about 10 seconds."

## Alerts
- **Use them sparingly**, only for critical, actionable information.
- Never alert just to inform: use inline text or a banner.
- Don't alert for common, undoable actions.
- **No alert at launch.**
- Copy:
  - Be direct, neutral and non-accusatory.
  - The title describes the situation.
  - Add informative text only if it adds value.
  - Don't explain the buttons.
- **Buttons are one or two words, verbs that describe the result. Avoid "OK"** unless the alert is purely informational.
- Put the likely choice on the trailing side and Cancel on the leading side. Always offer a way to cancel.

## Sheets
- On iOS, sheets can be modal or nonmodal. **Show only one sheet at a time.**
- **Pair Done with Cancel.** Never show Cancel, Done and Back together.
- Resizable sheets show a **grabber** and support medium and large detents. **Swipe down to dismiss**, but confirm first if there are unsaved changes.
- For long or complex flows, use a full-screen modal instead.

## Applied: the Approve sheet
- It is a modal sheet with a large detent showing the full diff.
- Buttons are **Cancel** (leading) and **Approve** (trailing, prominent).
- Swiping down closes it without approving.
- A *destructive-looking* confirm alert is **not** used, because Netlify rollback makes the change undoable. The diff screen is the confirmation.
