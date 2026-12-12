# OWASP logging: what to log and never log (for Ruby)

Source (retrieved 2026-12-12): https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html

- **Log security events:**
  - login success and failure;
  - authorization failures;
  - input validation failures;
  - session problems;
  - use of high-risk functions;
  - configuration changes.
- Each entry records when, where, who (as a non-sensitive identifier) and what happened.
- **Do not record directly** (remove, mask, hash or encrypt instead):
  - session IDs (hash them if you need to correlate);
  - access tokens;
  - passwords;
  - encryption keys and other primary secrets;
  - database connection strings;
  - sensitive personal data / PII;
  - source code;
  - sensitive URL query values;
  - sensitive form-field values.
- Never log data you aren't legally allowed to collect.
- **Sanitise** event data against log injection: strip CR/LF and delimiter characters.
- Protect logs from tampering and unauthorised access. They may hold personal data, so set a retention and disposal rule.
- It must not be possible to switch off logging of required security events.

## For News Pitch Desk
- The `audit` Blobs store holds login attempts (with hashed IP), proposals, Approve/Reject decisions with commit SHA and file list, and digest sends (status only).
- **Never log:**
  - the password or session cookie;
  - the GitHub, Claude, Resend or FRED keys;
  - faculty or reporter emails and phone numbers;
  - prompt or response bodies.
- Claude errors log only `request_id` and the status.
- Netlify function logs are visible in the dashboard, so the same rules apply to `console.log`.
