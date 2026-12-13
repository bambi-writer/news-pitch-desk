# Security rules and environment variables

**Question (class assignment):** The deployed app lets agents propose changes to our code from the Agent Console. How do we stop strangers from doing that or spending our API credits? List the rules in order of importance and what each environment variable is for.

**Answered by:** Ruby (security-expert), 2026-12-13. Based on the approved design (docs [05](05-netlify-architecture.md), [06](06-agent-console.md), [07](07-agent-console-security.md), [08](08-long-running-jobs.md), [10 §4](10-sources-and-open-questions.md)). There is no app code yet, so these are design requirements; none has been tested in a running app.

**Owner decisions taken from this review (2026-12-13):** approvals capped at **10 per month** (was 20 per day); a shared **daily AI budget of about $0.35** plus a pitch-draft cap; **Deploy Previews off**.

---

## 1. The rules, most important first

1. **One locked front door.** Every page that holds data and every `/api/...` route requires the owner's login: AI chat, pitch drafting, faculty upload, job status, Approve and Reject. Only the login page and footer are public.
   *Why:* someone who can't log in can't chat, draft, approve or spend. Every other rule is a backup.

2. **The password is hard to guess, and guessing is slowed down.** The password is stored only as a slow hash (`APP_PASSWORD_HASH`). One failure counter covers both login and the password re-entry before Approve, with a growing wait of up to 15 minutes. Netlify also limits each IP address to about 10 tries a minute.
   *Why:* an attacker gets only a handful of guesses an hour. *(Free plan: Netlify allows 2 rate-limit rules; rule 1 is used here.)*

3. **Sessions are short and can't be stolen by scripts.** At login the server issues a random 256-bit ID in a `__Host-` cookie that scripts can't read and other sites can't send. The session ends after 30 minutes idle or 12 hours in total. Every request that changes something also needs a matching anti-forgery (CSRF) code.
   *Why:* a laptop left open is a short window, and a malicious website can't click buttons for you.

4. **Agents only propose. The owner approves and re-types the password every time.** An agent's change is saved as a pending proposal. Approve shows the full change first. Re-entering the password gives a one-time pass that lasts 5 minutes and covers that one proposal. The server then commits exactly the stored, re-checked version, never anything sent by the browser.
   *Why:* nothing goes live without the owner reading it and confirming it with the password.

5. **Agents can only touch a short list of harmless files.**
   - *Allowed:* docs, settings files and text content (`.md`, `.json`, `.txt`), up to 200 KB, one file per change.
   - *Always refused:* login and server code, build setup, Netlify settings, the service worker, `.claude/`, the decision docs (05, 06, 07, 10, the roster, the docs index), `docs/test-plans/**`, and key files.
   - *Checks:* every change is scanned for secrets, and the list is checked both at proposal and at Approve.

   *Why:* even an approval made by mistake can't rewrite security, code or the agents.

6. **Spending has several hard ceilings.**
   - Per IP address: Netlify limits chat to about 20 messages a minute. *(Free plan: rule 2 of 2.)*
   - Per message: a maximum reply length (about 2,000 tokens), capped history, and one chat running at a time.
   - Per day: one shared AI budget of about **$0.35 per Eastern-time day**, plus a pitch-draft cap. The numbers live in server code that agents can't edit.
   - Per month: Anthropic stops all AI at **$10**, and the app shows "AI paused: monthly limit reached". Approvals are capped at **10 a month**, and only changes that go live count.
   - Email: Resend's free plan allows 100 emails a day, and the app only ever emails the owner.

   *Why:* if everything else failed, the most it could cost is $10 for the month.

7. **The GitHub key can do almost nothing.** It is a fine-grained token for `bambi-writer/news-pitch-desk` only, with Contents read/write and nothing else: no workflows, settings or admin. It expires in 90 days or less.
   *Why:* a leaked key could only touch this repository's files, and it can be revoked in one click.

8. **No secrets in the browser, the repo or the logs.** Keys exist only in Netlify environment variables, used inside server functions. Builds and logs never print them. The audit log never records passwords, cookies, tokens or contact details.
   *(Free plan: every variable is visible to builds, so "never print env" is a hard rule.)*

9. **News and uploads are treated as untrusted.** Agents that read news can't propose changes. The app has no "send email" or "send pitch" tool; it only drafts, and digests go to the owner only.
   *Why:* a planted article can at worst produce a proposal that the owner sees and rejects.

10. **There is a kill switch, an undo and a record.**
    - *Kill switch:* `CONSOLE_ENABLED=false`, or the instant switch stored in Blobs, turns off console chat and Approve while the rest of the app keeps working.
    - *Emergency stop:* revoking the GitHub token stops all commits immediately.
    - *Undo:* Netlify's one-click rollback, followed by a revert so the bad change doesn't come back.
    - *Record:* an append-only audit log of logins, re-entries, approvals and rejections, plus `Approved-by: owner` on every commit.

**Also:** turn on two-factor login for the Netlify, GitHub and Anthropic accounts. Anyone who takes over one of those accounts gets past every rule above.

---

## 2. Environment variables

No values are shown. Rotating a variable ends with a new Netlify deploy **[U]**, which costs 15 of the 300 free monthly credits.

| Variable | What it's for | Used by | Secret? | How to rotate |
|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | Pays for all AI: scoring, pitch drafts, console chat | Scoring job, pitch-draft, console-chat | **Yes** | Claude Console → API keys → new key → Netlify → redeploy → delete old key. $10/month cap. |
| `GITHUB_TOKEN` | Lets Approve write one file to the repo | Approve (and the file read when an agent proposes) | **Yes, most sensitive** | GitHub → Settings → Developer settings → Fine-grained tokens → regenerate (same repo, Contents only, ≤90 days) → Netlify → redeploy |
| `GITHUB_REPO` | Which repo: `bambi-writer/news-pitch-desk` | Approve | No | Only if the repo moves |
| `GITHUB_BRANCH` | Which branch: `main` | Approve | No | Don't change |
| `APP_PASSWORD_HASH` | Scrambled form of the one owner password, for login and re-entry before Approve | `auth-login.mts` | Treat as secret | Make a new hash on your own computer with a helper script (to be built) → Netlify → redeploy. Never type the password into chat. |
| `SESSION_SECRET` | Signs the anti-forgery code; also used for job authorisation and IP hashing | Every function that changes something | **Yes** | 32 random bytes → Netlify → redeploy. Doesn't log out open sessions on its own (see finding H2). |
| `CONSOLE_ENABLED` | Console kill switch | Chat, re-entry for Approve, Approve, Reject | No | Set to `false` to stop the console. App login keeps working. Must fail closed (on only when exactly `true`). |
| `RESEND_API_KEY` | Sends the digest emails | Digest and wrap-up jobs | **Yes** | Resend → new key → Netlify → redeploy → delete old key |
| `ALERT_EMAIL_TO` | The owner's inbox, the only recipient | Digest jobs | Personal data; keep out of the repo | Edit in Netlify |
| `ALERT_EMAIL_FROM` | Sender on the verified domain | Digest jobs | No | Edit in Netlify |
| `FRED_API_KEY` | Economic release calendar for Sunday push-aheads | Weekly wrap-up | Low-value secret | FRED account → new key → Netlify |
| `OPENALEX_API_KEY` | Optional faculty enrichment | `experts-enrich` | Low-value secret | Leave unset until used |
| `VAPID_PUBLIC_KEY` | Optional push notifications | Push subscribe | No | Rotate with the private key |
| `VAPID_PRIVATE_KEY` | Signs push messages | Push sender | **Yes** | Leave unset while push is off |
| `VAPID_SUBJECT` | Contact address for push services | Push sender | No | Edit |

**Remove if present:** `CONSOLE_PASSWORD_HASH` (dropped 2026-12-13), and any `CALENDLY_*` variables left over from the archived podcast idea.

**Not environment variables by design:** daily AI budget and pitch-draft limits are constants in server code, never in `config/*.json`, because agents can propose edits to config.

---

## 3. If you think someone got in, in this order

1. **Revoke `GITHUB_TOKEN`** in GitHub. This works instantly, with no redeploy, and Approve then fails safely.
2. **Turn off the console:** the instant switch in Blobs, then `CONSOLE_ENABLED=false` in Netlify and redeploy.
3. **Change the password** (new `APP_PASSWORD_HASH`), **rotate `SESSION_SECRET`**, and **delete every saved session** in the Blobs `sessions` store. Then redeploy.
4. **Check usage:** Anthropic (platform.claude.com → Usage; replace the key if anything looks odd), the Resend log, and Netlify Team → Usage.
5. **Check what changed.** Read the audit log and the commits on `main`. Roll back in Netlify (Deploys → last good deploy → Publish), then revert the bad commit in GitHub.
6. **Secure the accounts:** change the Netlify and GitHub passwords, turn on two-factor login, and check team members, tokens and deploy keys.
7. When everything is clean, create a new GitHub token, turn the console back on, and record the incident.

---

## 4. Review findings for the builders

The Approve path and the protection against injected text **meet the standard** at design level.

| ID | Severity | Finding | Fix | Status |
|---|---|---|---|---|
| H1 | High | 20 approvals a day could use all 300 free Netlify credits in one day and pause the site for the month | Cap approvals monthly | **Decided: 10/month (owner, 2026-12-13)** |
| H2 | High | Changing the password or `SESSION_SECRET` doesn't end sessions that are already open | "Sign out everywhere" (delete all session records, or a session-epoch value), triggered automatically on a password change | To do |
| M1 | Medium | Background job URLs are reachable by anyone | Run only if a `queued` job record exists and the job wins the claim, and require `X-Job-Auth = HMAC(SESSION_SECRET, "job:"+id)` | To do |
| M2 | Medium | The AI budget was per session, with no numbers | One shared daily budget in server code | **Decided: ~$0.35/day + pitch-draft cap (owner, 2026-12-13)** |
| M3 | Medium | Deploy Previews share production data and may share keys | Turn off Deploy Previews | **Decided: off (owner, 2026-12-13)** |
| M4 | Medium | The expected site address for the CSRF check isn't defined | Hard-code the production address, or use Netlify's `URL` variable **[U]**; never the `Host` header | To do |
| L1 | Low | Docs still say "Functions scope" for env vars, which Free doesn't offer | Change to "all scopes on Free: never print env" | To do |
| L2 | Low | The kill switch needs to fail closed, and the Blobs switch needs a defined control | Off is one click; on needs password re-entry | To do |
| L3 | Low | Plain IP hashes can be reversed | `HMAC(SESSION_SECRET, "ip:"+ip)` | To do |
| L4 | Low | Digest recipient must never come from data | Always `to = ALERT_EMAIL_TO`; escape news text; consider a send-only Resend key **[U]** | To do |
| L5 | Low | Leftover variables, and no password-hash helper | Delete leftovers; provide a hash helper script | To do |

**Unverified [U]:**
- whether an env change needs a redeploy
- whether Netlify's `URL` variable is available to functions at runtime
- whether forked pull requests get secrets, and whether the repo is public
- Resend key permissions
- Netlify's DDoS protection
