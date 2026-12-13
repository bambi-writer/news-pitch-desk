# MFA (TOTP) and reauthentication (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/guides/auth/auth-mfa
- https://supabase.com/docs/guides/auth/auth-mfa/totp
- https://supabase.com/docs/guides/auth/jwt-fields
- https://supabase.com/docs/guides/auth/rate-limits
- https://supabase.com/docs/reference/javascript/auth-reauthentication
- https://supabase.com/docs/reference/javascript/auth-updateuser
- https://supabase.com/docs/guides/auth/password-security

## TOTP on Free: yes

- The TOTP MFA API "is free to use and is enabled on all Supabase projects by default." (Phone MFA pricing: not on these pages **[U]**.)
- APIs: `mfa.enroll({ factorType: 'totp' })` → QR + secret; `mfa.challenge({ factorId })` → challenge id; `mfa.verify({ factorId, challengeId, code })` → session upgraded; `mfa.listFactors()`; `mfa.getAuthenticatorAssuranceLevel()` → `currentLevel` / `nextLevel`. (`challengeAndVerify`, `unenroll` exist in supabase-js but are not described on the TOTP page **[U]**.)
- Dashboard can set "Verification Disabled", which disables challenge and verify.
- Rate limit: MFA challenge and verify **15 requests/minute per IP, burst 30, not customizable**.

## AAL and AMR

- `aal1`: one factor (password, magic link, OTP, phone, social). `aal2`: plus a second factor such as TOTP. Missing `aal` = `aal1`.
- `amr`: array of `{ method, timestamp }`, ordered **most recent first**. After TOTP the newest entry is `{ "method": "totp", "timestamp": <unix s> }`.
- RLS can enforce: `(select auth.jwt()->>'aal') = 'aal2'` in an `as restrictive` policy.

So step-up works on Free: require `aal = 'aal2'` **and** an `amr` entry whose method is exactly `totp` with `now - timestamp <= 300`.

## Project rule (Ruby R1, 2026-12-13): TOTP only

- **Option B (fresh sign-in) is withdrawn.** Google has no documented `prompt=login`, and a stolen password alone must never approve. Fresh `password`, `oauth`, `otp`, `magiclink`, `recovery` entries never count for step-up.
- No TOTP enrolled → Approve stays off. The owner enrolls TOTP **before** the promotion SQL.
- **Every `super_admin` request requires `aal2`**, not only step-up.
- **[U]** Whether a second `mfa.verify` on an already-`aal2` session writes a new `totp` `amr` timestamp. If it does not, the step-up path is: sign out, sign in, TOTP. QA confirms on the live project.

## `reauthenticate()`

- "Sends a reauthentication OTP to the user's email or phone number. Requires the user to be signed-in."
- Password-security guide: with **Secure password change** on, a user who is not "recently logged in" (session created within the last 24 hours) must get a `nonce` via `reauthenticate()` and pass it to `updateUser({ password, nonce })`.
- The docs describe the nonce only for password changes. Whether it changes `amr`, or can be verified for anything else: **not documented [U]**. Conclusion matches the brief: do not use it for Approve step-up. It also costs an email (2/hour on built-in SMTP).

## Password policy (password-security guide)

- Minimum length: "Anything less than 8 characters is not recommended."; strongest option: require digits, lower, upper, symbols.
- **Leaked password protection (HaveIBeenPwned) is Pro Plan and above**, so not on Free.
