# Security rules and environment variables

**Question (class assignment):** The deployed app lets agents propose changes to our code from the Agent Console. How do we stop strangers from doing that or spending our API credits? List the rules in order of importance and what each environment variable is for.

**Answered by:** Ruby (security-expert), 2026-12-13. Based on the approved design (docs [05](05-netlify-architecture.md), [06](06-agent-console.md), [07](07-agent-console-security.md), [08](08-long-running-jobs.md), [10 §4](10-sources-and-open-questions.md)). There is no app code yet, so these are design requirements; none has been tested in a running app.

**Updated 2026-12-13 for Supabase Auth** (owner request: sign-in with email + password or Google, a `profiles` table with roles, only `super_admin` can use the app's data and the Agent Console). Edited by Topaz (agent-console-engineer) to match docs [06](06-agent-console.md), [07 §3](07-agent-console-security.md) and [11](11-supabase-auth.md). **Reviewed by Ruby (approve with conditions); her rulings R1-R7 of 2026-12-13 are applied here.**

**Owner decisions taken from this review (2026-12-13):** approvals capped at **10 per month** (was 20 per day); a shared **daily AI budget (first $0.35, raised to about $1.50 on 2026-12-13)** plus a pitch-draft cap; **Deploy Previews off**.

---

## 1. The rules, most important first

1. **One locked front door, and only the admin gets through it.** People sign in with Supabase: email and password, or "Continue with Google". **A new account sees nothing**: it gets the role `user` and only a "no access yet" screen. Right after the owner is set up, **sign-ups are turned off**; the sign-up page stays and says sign-ups are closed. Every data page and every `/api/...` route (stories, faculty, reporters, pitches, digests, AI chat, Approve, Reject) checks on the server, on every request, that the sign-in is valid **and** that the account's role is `super_admin`. Only the sign-in, sign-up, password-reset pages and the footer are public. The owner is made `super_admin` once, by hand in the Supabase dashboard, **after** setting up two-step login (there can only ever be one `super_admin`); the app and the agents can never change a role.
   *Why:* a stranger, or someone who simply signed up, can't see data, chat, approve or spend. Every other rule is a backup.

2. **The admin must use two-step login, and guessing is slowed down.** The `super_admin` account **must** use two-step login with an authenticator app: every admin request needs it, and without it Approve stays switched off. There is no "sign in again instead" option, because a stolen password alone must never be able to approve. Supabase stores the passwords and slows down repeated attempts (about 150 sign-ins per 5 minutes per address, 15 code checks a minute); our server never sees a password or a code. Netlify also limits the re-check before Approve to about 10 tries a minute per IP address, and 5 failed re-checks end the session.
   *Why:* a stolen password alone can't approve a change, or even open the app's data. *(Free plan: Netlify allows 2 rate-limit rules; rule 1 is used here.)*

3. **Sessions are short, and other websites can't act for you.** The app sends its sign-in pass in a request header that browsers never add on their own, and the server also checks that each request comes from our own site. The server ends a session after 30 minutes idle or 12 hours in total (Supabase's own timers need a paid plan, so our server enforces them). Chat, Approve, Reject and Log out also ask Supabase whether the session was signed out. Log out signs you out on every device. The sign-in pass stays in the browser's storage, which is acceptable because the site runs no script except its own (a strict Content Security Policy, decided by Ruby).
   *Why:* a laptop left open is a short window, and a malicious website can't click buttons for you.

4. **Agents only propose. The owner approves and confirms with a fresh code every time.** An agent's change is saved as a pending proposal. Approve shows the full change first. Typing a fresh code from the authenticator app gives a one-time pass that lasts 5 minutes and covers that one proposal. The server then commits exactly the stored, re-checked version, never anything sent by the browser.
   *Why:* nothing goes live without the owner reading it and confirming it with the authenticator app.

5. **Agents can only touch a short list of harmless files.**
   - *Allowed:* docs, settings files and text content (`.md`, `.json`, `.txt`), up to 200 KB, one file per change.
   - *Always refused:* login and server code, build setup, Netlify settings, the service worker, `.claude/`, the Supabase database files (`supabase/**`), the decision docs (05, 06, 07, 10, 11, the roster, the docs index), the how-to guides (`docs/how-to-*.md`), this page (`docs/security-rules-and-env-vars.md`), the sign-in screens (`docs/auth-screens.md`), `docs/test-plans/**`, and key files. Upper or lower case makes no difference.
   - *Checks:* every change is scanned for secrets, and the list is checked both at proposal and at Approve.

   *Why:* even an approval made by mistake can't rewrite security, code or the agents.

6. **Spending has several hard ceilings.**
   - Per IP address: Netlify limits chat to about 20 messages a minute. *(Free plan: rule 2 of 2.)*
   - Per message: a maximum reply length (about 2,000 tokens), capped history, and one chat running at a time.
   - Per day: one shared AI budget of about **$1.50 per Eastern-time day** (was $0.35), plus a pitch-draft cap. The numbers live in server code that agents can't edit.
   - Per month: Anthropic stops all AI at **$10**, and the app shows "AI paused: monthly limit reached". Approvals are capped at **10 a month**, and only changes that go live count.
   - Email: Resend's free plan allows 100 emails a day, and the app only ever emails the owner. Account emails (confirm address, reset password) also go **only to the owner**: they use Supabase's built-in email (2 an hour, and it only delivers to the project's own team members), with **no custom email server**. Sign-ups are turned off right after the owner's account is promoted, and the Google sign-in app stays in testing mode with only the owner allowed.

   *Why:* if everything else failed, the most it could cost is $10 for the month.

7. **The GitHub key can do almost nothing.** It is a fine-grained token for `bambi-writer/news-pitch-desk` only, with Contents read/write and nothing else: no workflows, settings or admin. It expires in 90 days or less.
   *Why:* a leaked key could only touch this repository's files, and it can be revoked in one click.

8. **No secrets in the browser, the repo or the logs.** Keys exist only in Netlify environment variables, used inside server functions. Builds and logs never print them. The Supabase **secret** key is never set anywhere: the server acts only as the signed-in person. The audit log never records passwords, sign-in tokens, codes, email addresses or contact details; it names people by their account ID and role. It also notes how many two-step login devices the account has, and the next digest warns the owner if that number changes.
   *(Free plan: every variable is visible to builds, so "never print env" is a hard rule.)*

9. **News and uploads are treated as untrusted.** Agents that read news can't propose changes. The app has no "send email" or "send pitch" tool; it only drafts, and digests go to the owner only.
   *Why:* a planted article can at worst produce a proposal that the owner sees and rejects.

10. **There is a kill switch, an undo and a record.**
    - *Kill switch:* `CONSOLE_ENABLED=false`, or the instant switch stored in Blobs, turns off console chat and Approve while sign-in and the rest of the app keep working.
    - *Emergency stop:* revoking the GitHub token stops all commits immediately.
    - *Undo:* Netlify's one-click rollback, followed by a revert so the bad change doesn't come back.
    - *Record:* an append-only audit log of re-checks before Approve, approvals, rejections, refused console access and ended sessions (Supabase keeps its own sign-in log), plus `Approved-by: owner` on every commit.

**Also:** turn on two-factor login for the Netlify, GitHub, Anthropic and **Supabase dashboard** accounts, and for the owner's **Google** account if it is used to sign in. Anyone who takes over one of those accounts gets past every rule above (the Supabase dashboard can make any account `super_admin`).

---

## 2. Environment variables

No values are shown. Rotating a variable ends with a new Netlify deploy **[U]**, which costs 15 of the 300 free monthly credits.

| Variable | What it's for | Used by | Secret? | How to rotate |
|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | Pays for all AI: scoring, pitch drafts, console chat | Scoring job, pitch-draft, console-chat | **Yes** | Claude Console → API keys → new key → Netlify → redeploy → delete old key. $10/month cap. |
| `GITHUB_TOKEN` | Lets Approve write one file to the repo | Approve (and the file read when an agent proposes) | **Yes, most sensitive** | GitHub → Settings → Developer settings → Fine-grained tokens → regenerate (same repo, Contents only, ≤90 days) → Netlify → redeploy |
| `GITHUB_REPO` | Which repo: `bambi-writer/news-pitch-desk` | Approve | No | Only if the repo moves |
| `GITHUB_BRANCH` | Which branch: `main` | Approve | No | Don't change |
| `SUPABASE_URL` | The project's address (`https://<ref>.supabase.co`): sign-in, checking sign-in passes, reading the role | Browser (build constant) and every function through `_lib/supabase-auth` | No | Only if the project moves → Netlify → redeploy |
| `SUPABASE_PUBLISHABLE_KEY` | Public key that lets the browser and our functions talk to Supabase **as the signed-in person**; the database rules (RLS) still apply | Browser (build constant) and `_lib/supabase-auth` | No (designed to be public) | Supabase → Project settings → API keys → new publishable key → Netlify → redeploy → disable the old one **[U: menu names]** |
| `SESSION_SECRET` | Signs background-job authorisation (finding M1) and scrambles IP addresses in the audit log (finding L3). No longer used for anti-forgery codes or sessions | Background jobs and their triggers, audit logging | **Yes** | 32 random bytes → Netlify → redeploy. Signing people out is done in Supabase, not with this (see section 3). |
| `CONSOLE_ENABLED` | Console kill switch | Chat, re-check before Approve, Approve, Reject | No | Set to `false` to stop the console. App login keeps working. Must fail closed (on only when exactly `true`). |
| `RESEND_API_KEY` | Sends the digest emails | Digest and wrap-up jobs | **Yes** | Resend → new key → Netlify → redeploy → delete old key |
| `ALERT_EMAIL_TO` | The owner's inbox, the only recipient | Digest jobs | Personal data; keep out of the repo | Edit in Netlify |
| `ALERT_EMAIL_FROM` | Sender on the verified domain | Digest jobs | No | Edit in Netlify |
| `FRED_API_KEY` | Economic release calendar for Sunday push-aheads | Weekly wrap-up | Low-value secret | FRED account → new key → Netlify |
| `OPENALEX_API_KEY` | Optional faculty enrichment | `experts-enrich` | Low-value secret | Leave unset until used |
| `VAPID_PUBLIC_KEY` | Optional push notifications | Push subscribe | No | Rotate with the private key |
| `VAPID_PRIVATE_KEY` | Signs push messages | Push sender | **Yes** | Leave unset while push is off |
| `VAPID_SUBJECT` | Contact address for push services | Push sender | No | Edit |

**Remove if present:** `APP_PASSWORD_HASH` (dropped with Supabase Auth, 2026-12-13), `CONSOLE_PASSWORD_HASH` (dropped 2026-12-13), and any `CALENDLY_*` variables left over from the archived podcast idea.

**Never set:** the Supabase **secret key** (formerly the "service role" key). It bypasses every database rule; no function needs it. After the project switches to ES256 signing keys (wait at least 1 h 15 min), revoke the legacy HS256 JWT secret and disable the legacy `anon` and `service_role` keys; until then our functions refuse every token, because they accept ES256 only.

**Not environment variables by design:** daily AI budget and pitch-draft limits are constants in server code, never in `config/*.json`, because agents can propose edits to config.

---

## 3. If you think someone got in, in this order

1. **Revoke `GITHUB_TOKEN`** in GitHub. This works instantly, with no redeploy, and Approve then fails safely.
2. **Turn off the console:** the instant switch in Blobs, then `CONSOLE_ENABLED=false` in Netlify and redeploy.
3. **Sign everyone out.** Use **Sign out everywhere** (Log out with the "everyone" option; only the `super_admin`, with the authenticator code, can do it). It sets the app's "sign out everyone" time (`auth/not-before` in Blobs), so our functions refuse every session that started earlier, at once, and it signs the owner's account out on every device in Supabase (global sign-out). **Do not run SQL against Supabase's `auth` tables** (for example deleting rows in `auth.sessions`): it is not a supported way to end sessions.
4. **Take away admin rights from any account that shouldn't have them**, with SQL in the Supabase dashboard, for example `update public.profiles set role = 'user' where id = '<account id>';`. Check that only the owner is left: `select id, role from public.profiles where role = 'super_admin';`. The change works on the next request.
5. **Secure the owner's sign-in:** change the owner's password in the app, remove and re-add the authenticator app, and check the Google account if it is used to sign in.
6. **Rotate keys:** `SESSION_SECRET` (redeploy); the Supabase publishable key if it was misused (it is public by design, so this is rarely needed); `ANTHROPIC_API_KEY` and `RESEND_API_KEY` if usage looks odd.
7. **Check usage:** Anthropic (platform.claude.com → Usage), the Resend log, Netlify Team → Usage, and the Supabase Auth logs and user list (look for unexpected sign-ups or sign-ins).
8. **Check what changed.** Read the audit log and the commits on `main`. Roll back in Netlify (Deploys → last good deploy → Publish), then revert the bad commit in GitHub.
9. **Secure the accounts:** change the Netlify, GitHub and Supabase dashboard passwords, turn on two-factor login, and check team members, tokens and deploy keys.
10. When everything is clean, create a new GitHub token, turn the console back on, and record the incident.

---

## 4. Review findings for the builders

The Approve path and the protection against injected text **meet the standard** at design level.

| ID | Severity | Finding | Fix | Status |
|---|---|---|---|---|
| H1 | High | 20 approvals a day could use all 300 free Netlify credits in one day and pause the site for the month | Cap approvals monthly | **Decided: 10/month (owner, 2026-12-13)** |
| H2 | High | Changing the password or `SESSION_SECRET` doesn't end sessions that are already open | Now: Supabase ends sessions on sign-out and password change **[V]**; chat, step-up, Approve and Reject call `getUser()` so they notice at once; other endpoints notice when the access token expires (~10-15 min recommended); the `auth/not-before` time in Blobs signs everyone out of our functions at once (doc 07 §3.2) | **Covered by design (Supabase Auth); needs tests** |
| M1 | Medium | Background job URLs are reachable by anyone | Run only if a `queued` job record exists and the job wins the claim, and require `X-Job-Auth = HMAC(SESSION_SECRET, "job:"+id)` | To do |
| M2 | Medium | The AI budget was per session, with no numbers | One shared daily budget in server code | **Decided: ~$1.50/day (first $0.35, raised 2026-12-13) + pitch-draft cap (owner, 2026-12-13)** |
| M3 | Medium | Deploy Previews share production data and may share keys | Turn off Deploy Previews | **Decided: off (owner, 2026-12-13)** |
| M4 | Medium | The expected site address for the cross-site (Origin) check isn't defined | Hard-code the production address as a constant (plus `http://localhost:8888` in local dev only); never the `Host` header | **Decided in design (doc 07 §3.3); to build** |
| L1 | Low | Docs still say "Functions scope" for env vars, which Free doesn't offer | Change to "all scopes on Free: never print env" | To do |
| L2 | Low | The kill switch needs to fail closed, and the Blobs switch needs a defined control | Off is one click; on needs a fresh step-up (authenticator code) by the `super_admin` | To do |
| L3 | Low | Plain IP hashes can be reversed | `HMAC(SESSION_SECRET, "ip:"+ip)` | To do |
| L4 | Low | Digest recipient must never come from data | Always `to = ALERT_EMAIL_TO`; escape news text; consider a send-only Resend key **[U]** | To do |
| L5 | Low | Leftover variables | Delete leftovers, including `APP_PASSWORD_HASH` (the hash helper is no longer needed) | To do |
| S1 | Medium | supabase-js keeps the sign-in pass (including the long-lived refresh token) in the browser's `localStorage` by default, which one script injection could read | Keep `localStorage` with exactly this CSP: `default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`; no inline, third-party or CDN scripts; lockfile-pinned dependencies; model and news text via `textContent` only; Log out with global scope (doc 07 §3.5) | **Decided: Ruby (R2, 2026-12-13); to build** |
| S2 | Medium | Open sign-up means strangers' email addresses (personal data) are stored in Supabase, even though they see nothing | Turn sign-ups off right after the owner is promoted (the sign-up page stays and says sign-ups are closed); Google sign-in app stays in testing with only the owner as test user; delete any stray `user` accounts | **Decided: Ruby (R6, 2026-12-13); owner flips the setting** |
| S3 | Low | Supabase's built-in email sender allows 2 emails an hour and delivers only to project team members, so confirm and reset emails can be delayed | Keep the built-in sender; **no custom SMTP** (emails go only to the owner, who is a team member); wait an hour if the limit is hit | **Decided: Ruby (R6, 2026-12-13)** |
| S5 | High | A fresh sign-in was accepted as the re-check before Approve when two-step login was off; Google can't force a fresh sign-in, and a stolen password alone could approve | Re-check is TOTP only; every `super_admin` request needs two-step login; no TOTP → Approve off; enrol TOTP before the promotion SQL (doc 07 §3.4) | **Decided: Ruby (R1, 2026-12-13); to build** |
| S6 | Medium | Someone with a stolen session could add their own authenticator device | Audit records the number of verified two-step devices from Supabase's user check **[U: whether it returns them]**; the digest alerts the owner when it changes (doc 07 §9) | **Recommended (C15) [R]; to build** |
| S4 | Medium | Supabase Free projects pause after about 7 days without activity **[U]**; sign-in then fails until the owner restores the project | Sign in at least weekly, or restore from the dashboard; digests keep sending because they need no sign-in | Accept or upgrade: owner |

**Unverified [U]:**
- whether an env change needs a redeploy
- whether Supabase Free projects pause after exactly ~7 days
- whether the `amr` sign-in timestamp survives token refreshes, and whether a new TOTP check refreshes the `totp` timestamp (both matter for doc 07 §3.2 and §3.4)
- whether Supabase's user check (`getUser()`) returns the list of verified two-step devices (finding S6)
- whether forked pull requests get secrets, and whether the repo is public
- Resend key permissions
- Netlify's DDoS protection
