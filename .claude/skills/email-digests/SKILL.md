---
name: email-digests
description: "Building and sending the twice-daily email digests and the Sunday Wrap-up through Resend to the owner's university inbox. Use for digest content, layout, scheduling and delivery."
user-invocable: false
---

# Email digests

- **Schedule:** every day ~7:30 am and ~2:30 pm ET; Sunday afternoon slot replaced by the **Wrap-up at ~5:00 pm ET**. Cron runs at both DST candidate UTC times; the function checks `America/New_York` and claims `digest/<date>-<slot>` with `onlyIfNew` so each slot sends once.
- **Recipient:** only `ALERT_EMAIL_TO` (owner's university email). Never email reporters or faculty.
- **Sender:** Resend free plan (3,000/month, 100/day) [V]. Create the Resend account with the university address; the test sender reportedly delivers only to the account's own address **[U]**. Ask IT to allowlist the sender; send a test on day one.
- **Content:** subject like `News Pitch Desk · Afternoon · 5 opportunities (Ports, Housing, Inflation)`; items grouped by beat: headline + outlet, angle, why now, top expert, 2-3 reporters (*Cultivating*/*New*), link to the story in the app. Empty → one-line "quiet so far" (or skip per setting).
- **Privacy:** no reporter notes, no faculty phone/email, no secrets in emails.
- **Accessible email:** real text, headings, ≥ 4.5:1 contrast, descriptive links, plain-text part, no blur effects.
- Optional instant breaking email: off by default; score ≥ 90 + spike, max 3/day, quiet hours.
- Mirror every digest in the in-app inbox.
