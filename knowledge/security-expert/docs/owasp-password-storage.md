# OWASP password storage (for Ruby)

> **Update 2026-12-13:** login and sessions now use Supabase Auth (accounts and roles), not a self-made password and cookie: see `docs/11-supabase-auth.md`. The advice below still applies to anything we store ourselves.

Source (retrieved 2026-12-12): https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

- Never store passwords in plain text or with fast hashes (SHA-256, MD5). Use a slow, salted password hash:
  1. **Argon2id**, at least m=19 MiB, t=2, p=1 (or an equivalent row, such as 46 MiB with t=1).
  2. If Argon2id is not available, **scrypt**, at least **N=2^17 (128 MiB), r=8, p=1**. Equivalent rows: 2^16 with p=2, 2^15 with p=3, and so on.
  3. **bcrypt** only for legacy systems: cost at least 10, with a 72-byte input limit.
  4. **PBKDF2-HMAC-SHA256** with at least 600,000 iterations when FIPS-140 is required.
- Every hash needs a unique random salt. Good libraries generate it.
- An optional **pepper** is a secret kept outside the database, in a vault or env var. Changing it means resetting every password.
- Pick work factors so one hash takes **under 1 second**. Store the algorithm and parameters with the hash (e.g. PHC format) so you can raise them later.
- Accept any Unicode and long passphrases.

## For News Pitch Desk (HISTORICAL)

> **Historical, superseded 2026-12-13 by `docs/11-supabase-auth.md`.** The section below describes the old design (owner password hash). The OWASP summary above this section is still valid.
- There is **one** password hash, `APP_PASSWORD_HASH`, used by `auth-login.mts` for login and for the step-up re-entry before Approve (owner decision 2026-12-13; `CONSOLE_PASSWORD_HASH` was dropped). It uses **scrypt via Node's built-in `crypto`**, so we add no dependency.
- Check the shared failed-attempt counter **before** running scrypt, so a flood of guesses can't burn CPU (docs/07 §3, condition C2).
- Node's default scrypt cost (N=16384) is **below** OWASP's minimum. Pass `N: 2**17, r: 8, p: 1`, and raise `maxmem`, because 128·N·r = 128 MiB is above Node's 32 MiB default.
- Store the hash as `scrypt$N$r$p$salt$hash` and compare with `timingSafeEqual`.
- Tested example: `examples/password-hash.mjs`.
