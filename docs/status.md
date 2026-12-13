# Status

Kept by Jasper (orchestrator). Plain language; newest first. Last updated **2026-12-13**.

## Done

- **Security follow-up on the one-login design (2026-12-13).** The research docs now match the owner's decisions and the security expert's 11 conditions:
  - one login for the app and the Agent Console, with the password typed again before every Approve;
  - sessions end after 30 minutes idle or 12 hours;
  - agents can only propose text files (no images), and can't touch the decision docs;
  - at most 20 approved changes a day;
  - an approved change is saved only if nobody changed the file since the owner looked at it, and never twice;
  - the console off-switch no longer locks the owner out of the app;
  - when the $10 monthly AI limit is reached, the app says "AI paused: monthly limit reached" instead of retrying.
  Updated: docs 05, 06, 07, 10, the docs index, the team's knowledge notes and worked examples, and five shared skills. Example tests: 125 run, 124 pass, 0 fail, 1 skipped (the axe check, which needs `AXE_PATH`).
- **Test plan written:** [test-plans/console-approve-security.md](test-plans/console-approve-security.md), the checklist the build must pass before the console goes live.
- Owner decisions of 2026-12-13 recorded in doc 10 §4 (news feed delayed, one login, $10 cap, console safety settings).

## In progress

- Nothing running. No app code exists yet.

## Blocked / needs checking

- **Security expert's final re-review: done (2026-12-13), approve with conditions.** All six follow-ups applied by Topaz; test plan completed and passed by Quartz. Still open: one inconsistency on whether a daily-cap slot is released when an approve fails (test plan says released, Topaz's example keeps it); Opal to sync the `github-commits` and `web-app-security` skills and `github-rest-rate-limits.md` with the new reconcile rule and lock order.
- **[U] Netlify rate-limit question:** whether one rate-limit rule can cover the three login paths. The Netlify documentation site could not be reached from this session. A five-minute test on a preview site settles it, and there is a fallback (one login address) that works either way.
- **[U] GitHub detail:** the exact error GitHub returns when an agent proposes a new file that someone else created first (probably 422). Checked once against a scratch repository during build.

## Needs the owner

- Nothing new to decide. Optional: tell us whether the Claude Console offers a spend-alert email (see how-to-set-anthropic-spend-cap.md, step 6).
