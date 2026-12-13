# Status

Kept by Jasper (orchestrator). Plain language; newest first. Last updated **2026-12-13**.

## Done

- **Public demo page built (2026-12-13), waiting for security and testing review, then your OK to go to `main`.** Anyone can open `/demo/` without signing in and click through Today, a story and a draft pitch. Everything in it is made up (marked "(fictional)", persona "Maria"), every screen says "Demo with made-up data. Nothing here is real or sent.", and it cannot reach your real data or spend AI money: it makes no server or Supabase calls at all. Linked from the Log in screen ("See a demo"), the Guide and How it works. Security rules and the content security policy are unchanged. Tests: 554 of 554 unit tests pass; browser tests 129 pass, 0 fail (2 not written yet) on iPhone 15 and Pixel 7, including 7 new demo tests; secret scan clean. Details: [demo-page.md](demo-page.md). Still to do: Ruby's security review and Quartz's sign-off (independent reviewers), then your approval.

- **Full v1 build finished and checked (2026-12-13), waiting for the owner's OK to go to `main`.** All screens, the news checks, drafting, the Agent Console, login and the install-on-phone setup are built on branch `claude/magical-wozniak-7eq0bt`. Ruby (security): APPROVE WITH CONDITIONS, low items only, all closed. Quartz (testing): PASS. 537 of 537 unit tests, 273 browser tests pass (0 fail, 5 not written yet), 0 serious accessibility problems, secret scan clean. Not testable here and left for the first deploy and your phone: real Safari and iPhone install, screen readers, live Supabase two-step behaviour, Netlify's real header and redirect order. Details: [build-notes-v1.md](build-notes-v1.md).

- **Security follow-up on the one-login design (2026-12-13; login part now being replaced by Supabase Auth).** The research docs now match the owner's decisions and the security expert's 11 conditions:
  - one login for the app and the Agent Console, with the password typed again before every Approve;
  - sessions end after 30 minutes idle or 12 hours;
  - agents can only propose text files (no images), and can't touch the decision docs;
  - at most 10 approved changes a month (changed 2026-12-13 from 20 a day, because each site update uses 15 of the 300 free monthly Netlify credits); only changes that go live count;
  - an approved change is saved only if nobody changed the file since the owner looked at it, and never twice;
  - the console off-switch no longer locks the owner out of the app;
  - when the $10 monthly AI limit is reached, the app says "AI paused: monthly limit reached" instead of retrying.
  Updated: docs 05, 06, 07, 10, the docs index, the team's knowledge notes and worked examples, and five shared skills. Example tests: 138 run, 137 pass, 0 fail, 1 skipped (the axe check, which needs `AXE_PATH`).
- **Test plan written:** [test-plans/console-approve-security.md](test-plans/console-approve-security.md), the checklist the build must pass before the console goes live.
- Owner decisions of 2026-12-13 recorded in doc 10 §4 (news feed delayed, one login, $10 cap, console safety settings).

## In progress

- **Supabase Auth design: done (2026-12-13).** Accounts with email/password and Google, `profiles.role` (`user` / `super_admin`), only `super_admin` reaches data and the console, Functions check token and role on every request, publishable key only. New agent Garnet (supabase-auth-engineer) with 2 skills and a knowledge folder; docs 05/06/07/09/11, security rules, auth screens, test plans and owner how-to updated. Ruby: APPROVE. Quartz: PASS on the migration. Example tests: 208 (207 pass, 1 axe skip). Pushed to `main`. No app code is built.
  - Build-time items for Garnet when writing `_lib/supabase-auth.mts` (Ruby L1–L5, low): one session field name (`failedStepUps`); stale step-up answers 403; docs list the same sign-in methods as the verifier; logout skips the aal2 check; one written rule for when the session record is created and what idle is measured from.
  - Pearl at build time: put the R2 CSP in `netlify.toml` (C10).

## Blocked / needs checking

- **Security expert's final re-review: done (2026-12-13), approve with conditions.** All six follow-ups applied by Topaz; test plan completed and passed by Quartz. Approve cap (now 10 a month): only changes that go live count (owner 2026-12-13); Topaz added the release logic and Opal synced the skills and notes. Example tests: 137 pass, 1 skipped (axe).
- **[U] Netlify rate-limit question:** whether one rate-limit rule can cover the three login paths. The Netlify documentation site could not be reached from this session. A five-minute test on a preview site settles it, and there is a fallback (one login address) that works either way.
- **[U] GitHub detail:** the exact error GitHub returns when an agent proposes a new file that someone else created first (probably 422). Checked once against a scratch repository during build.

## Needs the owner

**Netlify site:** ✅ `https://news-pitch-desk.netlify.app` is live with the Coming soon placeholder (confirmed 2026-12-13). Next: set Supabase Authentication → URL Configuration (Site URL = that address; redirect URLs `https://news-pitch-desk.netlify.app/auth/callback` and `http://localhost:8888/auth/callback`).

**Supabase setup, in this order** (steps in [how-to-set-up-supabase-auth.md](how-to-set-up-supabase-auth.md)):
1. ✅ Done: Supabase project created.
2. Switch the project to the newer ES256 signing keys; after about 1 h 15 min, revoke the old secret and turn off the legacy keys.
3. ✅ Done 2026-12-13: ran `supabase/migrations/20261213000000_profiles.sql`. A second Run gave `42P07 relation "profiles" already exists` (expected; the file refuses re-runs). Live check passed: a user added in the dashboard created a `profiles` row with role `user`, so the sign-up trigger works under Supabase's auth role (TRG-4 / MIG-6). That user is unconfirmed (Auto Confirm not ticked); confirm by email link later.
4. Sign up with your own account, then set up an authenticator app (two-step login).
5. Run the one-line promotion SQL (expect exactly 1 row), then switch off new sign-ups.
6. Turn on two-step login for your Supabase, Netlify, GitHub and Google accounts.

- Nothing new to decide. Optional: tell us whether the Claude Console offers a spend-alert email (see how-to-set-anthropic-spend-cap.md, step 6).
