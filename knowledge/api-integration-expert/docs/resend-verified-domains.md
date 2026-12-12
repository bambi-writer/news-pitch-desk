# Resend: verified sending domains (for Jade)

Source (retrieved 2026-12-12): https://resend.com/docs/dashboard/domains/introduction

- Resend sends only from a domain you own and have **added and verified**. Shared or public domains are not allowed.
- Verification uses DNS records (SPF and DKIM) that Resend shows in the dashboard. Optional extras:
  - a custom Return-Path subdomain;
  - **DMARC**, which builds trust and improves inbox placement;
  - BIMI.
- Resend recommends a **subdomain** (e.g. `updates.example.com`) rather than the root domain. A subdomain isolates sending reputation and makes intent clear. Look-alike domains (`example-alerts.com`) look suspicious to spam filters.
- Each subdomain is added and verified separately.
- If an address already has a good sending reputation, keep using it and follow Resend's warm-up plan.

## For News Pitch Desk
- **Owner confirmed (2026-12-12):** the digest must not land in spam, so a verified domain with SPF, DKIM and DMARC is required, not optional.
- The digest goes to **one recipient**, the owner's university inbox. University mail filters are strict, so:
  1. Send from a subdomain the owner controls, such as `digest.<owner-domain>`, never from an fau.edu address without FAU IT's approval [U: which domain the owner can use; FAU IT must approve any fau.edu DNS change].
  2. Ask FAU IT to allow-list the sender if digests land in quarantine.
- `RESEND_API_KEY` lives only in Netlify env vars. Every send sets an `Idempotency-Key` (see `resend-send-email.md`).
