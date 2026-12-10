---
name: apple-hig-ux
description: "Apple Human Interface Guidelines applied to this app's flows, navigation and layouts. Use when designing or reviewing screens, flows and interaction."
user-invocable: false
---

# Apple HIG UX for News Pitch Desk

- **Navigation:** bottom tab bar (Today, Reporters, Experts, Inbox, More → Beats, Alerts, Agent Console). Large titles; back navigation by edge swipe and a visible back button.
- **Primary flow:** Today card → Story detail → experts + reporters → **Draft pitch** → copy / open in mail app (the owner sends). Two taps to a draft.
- **Cards:** headline + outlet, beat, newsjack score, why-now, angle, top expert, 2-3 reporters with *Cultivating* / *New* badges. Swipe actions: Mark pitched, Not a fit.
- **Touch targets ≥ 44×44 pt**; safe areas (`env(safe-area-inset-*)`); Dynamic Type friendly (rem-based type, no fixed heights).
- **States:** design loading (skeletons), empty ("Quiet so far"), error ("News feed delayed — retrying at 3:30 pm"), offline, and permission-denied states for every screen.
- **Agent Console:** list of agents (name, model, personality) → chat; proposal sheet shows path, summary, full diff and **Approve / Reject**; Approve warns that it goes live immediately.
- **Upload flow (Experts):** file pick → preview table with errors → confirm.
- Write plain-language microcopy; no jargon; confirmations for anything irreversible.
- Hand visual specs to Saphire (`liquid-glass-visual-design`); check every flow against `accessibility-wcag`.
