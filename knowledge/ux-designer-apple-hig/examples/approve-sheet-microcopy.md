# Example 3: Approve sheet microcopy (Agent Console)

Context: an agent proposed a change to an allow-listed file. The owner reviews the full diff and decides.

- **Sheet title:** Review change
- **Summary line:** "Saphire proposes: Increase card spacing on Today (1 file)"
- **File line:** `src/content/today-copy.md` · 3 lines changed
- **Diff:** full, monospace, red/green **plus** −/+ signs (not colour alone). Scrollable. Supports Dynamic Type.
- **What happens next (footnote):** "Approving commits this change to the live site. You can roll back in Netlify at any time."
- **Buttons:** **Cancel** (leading) · **Approve** (trailing, prominent)
- **Swipe down:** closes without approving. Nothing to save, so no confirmation is needed.

After Approve:
- **Success banner (inline, not an alert):** "Approved. The site will update in about a minute." with a **View commit** link.
- **File changed since proposal:** an alert, because it is actionable.
  - Title: "This file changed"
  - Message: "Someone edited it after the proposal was made. Ask the agent to redo the change."
  - Buttons: **Close** · **Ask Again**
- **Session too old:** the sheet asks for the password again: "For safety, enter your password to approve."

Lint: `node --test microcopy.test.mjs` checks the button rules in this file.
