# Example 1: Today screen (annotated wireframe)

Follows: tab bars (navigation only), layout (importance order, progressive disclosure), loading (show something now).

```
┌──────────────────────────────────────────┐
│ Today                    ⟳  ⚙︎            │ ← toolbar (glass). Refresh, Settings. 44pt targets
│ Updated 7:31 AM · 9 angles               │ ← footnote; live region announces "9 angles"
├──────────────────────────────────────────┤
│ ▌PORTS & SHIPPING · Score 86             │ ← beat label + score (text, not colour only)
│ Ports front-load imports ahead of        │
│ tariff deadline                          │ ← headline, 17pt, wraps (no truncation)
│ Angle: what holiday shoppers will pay    │
│ Expert: Dr. A. Rivera (supply chain)     │ ← best match only; more in detail view
│ [ Draft pitch ]          Reporters (4) › │ ← primary action in content, not tab bar
├──────────────────────────────────────────┤
│ ⚠︎ SENSITIVE · Supply chain               │ ← icon + word + colour
│ Deadly warehouse fire halts deliveries   │
│ Flagged: not for pitching                │ ← no Draft button; explains why
├──────────────────────────────────────────┤
│ … (skeleton cards while loading)         │
└──────────────────────────────────────────┘
 ┌────────────────────────────────────────┐
 │  Today   Experts   Reporters  Console②│ ← floating glass tab bar; labels; badge = proposals
 └────────────────────────────────────────┘
```

Decisions:
- Cards are **content layer**: solid surface, not glass.
- Sort by score, then recency. Sensitive stories stay visible (so the owner knows about them) but can't be pitched.
- Empty state: "No strong angles yet. The next scan runs at 2:30 PM." Never hide the tab.
