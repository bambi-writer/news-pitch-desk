# Auth emails, rate limits, CAPTCHA, Free pausing (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/guides/auth/rate-limits
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/auth-captcha
- https://supabase.com/docs/guides/platform/free-plan-pausing
- https://supabase.com/docs/guides/platform/billing-faq

## Built-in email: almost unusable for real users

- **2 emails per hour, per project, on every plan**; upgrading doesn't raise it.
- Without custom SMTP, Supabase "will refuse to deliver messages to addresses that are not part of the project's team" → `Email address not authorized`. So confirm/reset emails to anyone but team members **fail**.
- Best effort, no SLA, for non-production.

## Project rule (Ruby R6, 2026-12-13)

Owner-only accounts: built-in Supabase email (2/hour, delivers only to project team members), **no custom SMTP**. Sign-ups are turned **off** right after the owner's promotion; the sign-up screen stays and says sign-ups are closed. The Resend notes below are background only.

## Custom SMTP (Resend) — not used

- Fields: host, port, user, password, From address, sender name (Dashboard → Authentication, or Management API `smtp_*`).
- Resend is in Supabase's list of SMTP services that work.
- Enabling custom SMTP **in the Dashboard** raises the email limit to **30/hour**; via Management API it stays 2/hour until `rate_limit_email_sent` is set. Adjustable.
- With Resend SMTP these account emails go to the account holder: the one exception to "app emails only the owner" (owner to confirm, brief §11). The Resend SMTP password is a secret that lives only in Supabase.

## Auth rate limits (defaults; 429 when exceeded)

| Operation | Scope | Default |
|---|---|---|
| Emails sent | project | 2/h built-in (30/h after Dashboard custom SMTP) |
| `/signup`, `/recover`, `/resend`, `/magiclink`, `/otp`, `/user` | IP | 30 per 5 min, burst 30 |
| OTP / magic link, signup confirmation, password reset | user | 60 s between requests |
| `/verify` | IP | 30 per 5 min |
| `/token` (password sign-in, refresh, PKCE exchange) | IP | 150 per 5 min, burst 30 |
| MFA challenge + verify | IP | 15/min, burst 30, **not customizable** |
| Anonymous sign-ins | IP | 30/h |

Note `/user` is in the 30-per-5-min bucket: if every chat/Approve call does `getUser()`, a busy console could hit it **[U: whether GET /user counts; the table lists the path without method]**. Keep `getUser()` to chat, step-up, approve, reject and logout (Ruby R3).

## CAPTCHA

- Providers: hCaptcha and Cloudflare Turnstile. Enable in Dashboard → Auth protection → "Enable CAPTCHA protection".
- Docs say "sign-in, sign-up, and password reset forms"; only `signUp({ options: { captchaToken } })` is shown **[U for other methods]**. Free-plan availability not stated **[U]**.
- CSP impact: needs the provider's script/frame origins; conflicts with `script-src 'self'` (Ruby). Not mentioned in Supabase docs.

## Free plan pausing

- Free projects are paused after "low activity over a 7-day period". "A few user requests to the database each day over the previous week is enough"; dashboard visits and API calls count.
- Owner gets a warning email ~1 week before and a confirmation once paused.
- Restore within **1 year**; data and config come back.
- Paused = sign-in and role lookups fail → our Functions must fail closed (503 "sign-in is unavailable"), digests keep sending.
- Two active Free projects per org owner/admin; paused projects don't count.
