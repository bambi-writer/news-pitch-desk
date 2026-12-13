# Example 3: Approve sheet microcopy (Agent Console)

Context: an agent proposed a change to an allow-listed file. The owner reviews the full diff and decides.

- **Sheet title:** Review change
Order (security condition C11 note, 2026-12-13): the **diff comes first**; the agent's own words come after it and are labelled as such.
- **File line:** `src/content/today-copy.md` · 1.2 KB · 3 lines added, 1 removed
- **Diff:** full, monospace, plain text built on the server, red/green plus −/+ signs (not colour alone). Scrollable. Supports Dynamic Type.
- **Agent's description (not checked):** "Saphire says: Tighten the Today intro copy (1 file)". The label makes clear this is the agent's claim, not a fact.
- **What happens next (footnote):** "Approving commits this change to the live site. If something goes wrong, roll back in Netlify, then ask an agent to undo the file so the change doesn't come back."
- **Code field:** label "6-digit code", helper "Enter the 6-digit code from your authenticator app." Shown every time (one fresh code per Approve; no "sign in again" fallback). `inputmode=numeric`, `autocomplete=one-time-code`; allow paste (WCAG 3.3.8). Source: `docs/auth-screens.md` §10.
- **Buttons:** **Cancel** (leading) · **Approve** (trailing, prominent; disabled while the request is in flight)
- **Swipe down:** closes without approving. Nothing to save, so no confirmation is needed.

After Approve:
- **Success banner (inline, not an alert):** "Approved. The site will update in about a minute." with a **View commit** link.
- **File changed since proposal:** an alert, because it is actionable.
  - Title: "This file changed"
  - Message: "Someone edited it after the proposal was made. Ask the agent to redo the change."
  - Buttons: **Close** · **Ask Again**
- **Wrong or expired code:** inline under the field: "That code didn't work. Wait for a new code and try again." (same wording for every failure; clear the field, keep focus). After 5 refused tries the session ends and the login screen appears.
- **Already in progress:** "This change is already being approved." (second tap or second tab).
- **AI paused:** in chat, "AI paused: monthly limit reached." No retry button.

Lint: `node --test microcopy.test.mjs` checks the button rules in this file.
