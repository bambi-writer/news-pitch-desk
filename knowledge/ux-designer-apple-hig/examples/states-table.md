# Example 2: States for "Draft pitch"

Every screen ships with all of its states designed. This is the pattern.

| State | What the owner sees | Microcopy | Notes |
|---|---|---|---|
| Idle | Button "Draft pitch" | — | 44pt, accent fill |
| Loading | Text streams into the draft area. The button becomes "Stop" | "Drafting… usually about 10 seconds" | Show text as it arrives. Announce "Draft ready" once at the end, not per word |
| Success | Draft with subject line, 3-sentence pitch and expert bio line. Actions: **Copy**, **Open Mail**, **Redo** | "Draft ready. Review it, then send it from your own email." | The app **never sends**. "Open Mail" opens a `mailto:` for the owner to edit and send |
| Partial (max_tokens) | Draft plus an inline note | "This draft was cut short. Continue?" with **Continue** | Not an alert. Inline |
| Busy (overloaded) | Inline banner | "Claude is busy right now. Try again in a minute." with **Try Again** | Keep any partial text but mark it incomplete |
| Offline | Inline banner | "You're offline. Drafts need a connection." | Cached Today list stays usable |
| Sensitive story | No Draft button | "Flagged as sensitive. Not for pitching." | Never newsjack tragedy |
