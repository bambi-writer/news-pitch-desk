# Resend: send email (digests only, to the owner only)

Source (retrieved 2026-12-10): https://resend.com/docs/api-reference/emails/send-email
Endpoint: `POST https://api.resend.com/emails`, header `Authorization: Bearer $RESEND_API_KEY`.

## Body fields we use
- `from` (required): a sender on a **verified domain**, e.g. `"News Pitch Desk <digest@yourdomain>"`. `onboarding@resend.dev` works only for testing.
- `to` (required): a string or array, **max 50** recipients. We send to exactly one: `ALERT_EMAIL_TO`, the owner's university inbox (doc 05 §5).
- `subject` (required).
- `html` and `text`. Send both: the text part helps deliverability and accessibility.
- Optional: `reply_to`, `headers`, `tags`, `scheduled_at`. Attachments are capped at 40 MB after Base64; we don't use them.
- **`Idempotency-Key` header** prevents duplicate emails when a request is retried. We use `digest:<slot>:<YYYY-MM-DD>`, so a background-function retry can't send twice.
- The response is `{ "id": "..." }`.

## Limits (free plan)
- 3,000 emails a month and **100 a day**. We send about 14 a week.

## Rules
- The app emails **only the owner**. It never emails reporters or faculty. Pitches are drafted for the owner to send from their own mailbox.
- Never put faculty phone numbers or reporter notes in a digest. Link to the app, which is behind the login.
