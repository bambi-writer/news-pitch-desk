# Auth screens: flows, states and microcopy

Author: Diamond (ux-designer-apple-hig) · 2026-12-13 · Status: draft for Saphire (visuals), Pearl (build), Quartz (tests), Ruby (review).
Backs the Supabase Auth plan (owner request 2026-12-13). Technical design lives in `docs/11-supabase-auth.md`; this file is screens only.
Wave 3 (2026-12-13, Ruby's rulings R1, R6): Approve needs the 6-digit authenticator code, with no "sign in again" fallback and no `prompt=login`; two-step login enrolment screens added (10b to 10d); the app is owner-only, so sign-ups close after the owner is promoted; account emails never reveal who has an account; accessibility fixes from Quartz.

Wave 4 (2026-12-13): email-confirmation links end on Log in with "Email confirmed. Log in to continue." (sections 5 and 8). Wave 3 review fixes (Resend offline text, visible "Still no access" line, no `aria-label` on the setup key) are tracked in the Wave 3 findings, not restated here.

Evidence tags: **[V]** verified in our knowledge folder, **[R]** recommendation, **[U]** unverified. The Google docs host (developers.google.com) did not resolve from this session, so every Google rule below is **[U]**. To verify, open Google's Sign in with Google branding guidelines and OAuth 2.0 policies pages, and update this file.

## 1. Principles

- One screen, one job. Fewest taps: a returning owner on a phone with a password manager or Google gets in with one or two taps.
- **Continue with Google and email + password are equal.** Google first on Log in and Create account. Same width, same height, same 44-pt minimum.
- Buttons are one or two words, verb first, never "OK" [V]. Sentence case. AP style in all copy (numerals for 6-digit, "a.m."/"p.m." in body text, no exclamation marks).
- Errors sit next to the problem, don't blame, say what to do [V].
- **Never reveal whether an account exists** (Log in, Create account, Forgot password). Same words, same screen, same timing whenever possible.
- No alert at launch [V]. Alerts only for sign out and nothing else here. Everything else is inline text or a full screen.
- The app never sends pitches. **Owner-only reality (R6):** one person uses this app. Supabase's built-in email (about 2 an hour **[U]**) delivers only to Supabase team members, so the only account emails that ever arrive are the owner's own (reset, and confirm during setup). No custom email service. Sign-ups are switched off right after the owner is promoted; the Create account screen stays and shows friendly "sign-ups are closed" copy (section 5).
- **Account emails never reveal who has an account.** Whether a send worked, failed or was skipped because the address isn't a team member, the person sees the same screen (sections 5 and 6a).
- Auth screens show no story, faculty, reporter or pitch data, ever, including from cache (see "Cached data" in section 10).

## 2. Screen map

```
Log in ──► (Google) ──► Google consent ──► /auth/callback ──► role check
  │                                              │               ├─ super_admin ─► Today
  ├─ Forgot password? ─► Reset sent ─► (email link) ─► Set new password ─► Today / Log in
  └─ Create account ─► Check your email ─► (email link) ─► /auth/callback ─► role check
                                                                  └─ user ─► No access yet
Anywhere: Session expired ─► Log in (return to where you were)
Log in / callback ─► (two-step login set up?) ─► Enter your code ─► role check
No access yet / More ─► Set up two-step login ─► scan or key ─► confirm code ─► success
Console: Approve ─► code on the sheet ─► or "Approve needs two-step login" ─► Set up two-step login
More: Sign out ─► confirm
```

Role check outcome:

| Role | Lands on |
|---|---|
| `super_admin`, code entered (two-step login satisfied) | Today (or the page they were on) |
| `super_admin`, no authenticator set up | "Set up two-step login" (section 10b), required before any data loads |
| `super_admin`, code needed this session | "Enter your code" (section 10c) first |
| `user` | **No access yet** (section 7) |
| Role lookup fails | "Can't check your access" (section 6, error row), never guess |

## 3. Shared pieces

### Layout (all auth screens)
- Single column, max width about 420 pt on larger screens, centered. Respect safe areas (`env(safe-area-inset-*)`). No tab bar (not signed in).
- App name "News Pitch Desk" as a large title or wordmark. Screen title is an `h1`.
- Fields stacked vertically, 16-pt gaps, each at least 44 pt tall, label always visible above the field (placeholder is a hint, never the label) [V].
- Primary button full width, 44 pt minimum (aim 50). Secondary actions are text links in a 44-pt-tall hit area.
- Keyboard does not cover the primary button: scroll the field into view when focused; `scroll-padding-bottom`.
- No fixed heights, rem-based type, Dynamic Type safe.

### Field specs

| Field | Label | Hint (placeholder) | Attributes |
|---|---|---|---|
| Email | Email | name@fau.edu | `type=email`, `autocomplete=username` (Log in) or `email` (Create account), `inputmode=email`, `autocapitalize=none`, `autocorrect=off`, `spellcheck=false` |
| Password (log in) | Password | none | `type=password`, `autocomplete=current-password`, paste allowed, **Show** toggle |
| Password (create / reset) | Password | At least 12 characters | `type=password`, `autocomplete=new-password`, paste allowed, **Show** toggle |
| Code (step-up) | 6-digit code | 123456 | `inputmode=numeric`, `autocomplete=one-time-code`, `pattern=[0-9]*`, `maxlength=6`, paste allowed |

- **Show / Hide** is a button inside the field, `aria-pressed`, VoiceOver label "Show password" / "Hide password", 44-pt target. Paste is never blocked (WCAG 2.2 3.3.8 [V]).
- Clear (x) button on the email field on iOS style [V]; label "Clear email".
- Validation timing: validate on submit, and on blur only for format (email shape). Never show an error while the person is still typing the first time.

### Google button (branding) **[U]**
- Label: "Continue with Google". Google's guidelines allow "Sign in with Google", "Sign up with Google", "Continue with Google" **[U]**. Use "Continue with Google" on both Log in and Create account because it works for both.
- Use Google's own "G" logo asset and Google's approved button themes (light, dark, neutral) **[U]**. Do not recolor the logo, redraw it, or put it on a busy background. We may not substitute an SF Symbol or our own "G".
- Keep it the same height as our primary button. Do not make it smaller or dimmer than email sign-in **[U]** (guidelines expect equal prominence).
- Saphire: the button is a content-layer control, opaque, with a 1-pt border in light mode; it does not use glass. Check the Google asset against dark mode.
- Accessible name is the visible text: "Continue with Google". The logo is decorative (`alt=""`, `aria-hidden`).

### Divider
- Between Google and email form: a line with the word "or" (real text). Screen readers read "or" once; mark the lines `aria-hidden`.

### Banners (inline, not alerts)
- Appear above the form and include an icon and text, not colour alone. Info and success banners are `role="status"`.
- **Exactly one `role="alert"` region per page** (a persistent empty container, text swapped in), so nothing is announced twice. Rules:
  - An error that moves focus (failed submit) puts its summary in a container with `tabindex="-1"` and **no** role; focus lands on it and the screen reader reads it once. Inline field errors are plain text tied by `aria-describedby`, never `role="alert"`.
  - An error that appears while focus stays where it is (rate limit, offline, a failed Approve code) is written into the single alert region.
  - Never do both for the same message.
- Offline banner on every auth screen: "You're offline. Connect to sign in." Buttons that need the network stay enabled but, when tapped offline, show the same banner (written into the alert region; focus stays on the button). [R]

## 4. Log in

Route: `/` when signed out, or `/login`.

```
┌──────────────────────────────────────┐
│ News Pitch Desk                      │
│ Log in                               │  h1
│                                      │
│ [G  Continue with Google          ]  │  44+ pt
│                                      │
│ ───────────── or ─────────────       │
│                                      │
│ Email                                │
│ [ name@fau.edu                    ]  │
│ Password                             │
│ [ ••••••••••••            Show ]     │
│                                      │
│ [ Log in                          ]  │  primary
│                                      │
│ Forgot password?                     │  link, 44 pt
│ New here? Create account             │  link, 44 pt
└──────────────────────────────────────┘
```

Order and focus: heading, Google, email, password, Log in, Forgot password?, Create account. Initial focus on the heading for screen readers; do not auto-open the keyboard (avoids a jump on phones) [R].

### States

| State | What the owner sees | Copy | Notes |
|---|---|---|---|
| Idle | Form as above | Title "Log in" | |
| Submitting | Log in button shows spinner, disabled, fields stay editable-looking but read-only | Button: "Logging in…" | `aria-busy`; announce nothing extra |
| Wrong email or password, or no such account | Inline error under the form (not per field) | **"Email or password didn't work. Check them and try again."** | Exactly the same text for unknown email, wrong password, and Google-only account. Focus moves to the error. Password field cleared, email kept. Don't say which is wrong |
| Email not confirmed | Same screen | **"Email or password didn't work. Check them and try again."** plus below it: "Haven't confirmed your email? Check your inbox." | Supabase returns a distinct "email not confirmed" error **[U]**. We deliberately show the same main text. The extra line is generic and shown for every failure, so it doesn't reveal anything [R] |
| Too many tries | Inline error, button disabled for the wait | **"Too many tries. Wait a minute, then try again."** | Supabase rate limits sign-ins **[U]**. Not an account-specific message |
| Invalid email format | Inline, under the Email field | "Enter an email like name@fau.edu." | Format only. `aria-invalid`, `aria-describedby` |
| Empty field | Inline, under the field | "Enter your email." / "Enter your password." | |
| Offline | Offline banner | "You're offline. Connect to sign in." | |
| Service down or paused | Inline error | **"Can't reach sign-in right now. Try again in a few minutes."** | Free Supabase projects pause after about 7 days idle **[U]**; login then fails until restored. Digests still send. Don't mention Supabase to the owner on this screen. Admin hint is in the how-to doc, not here |
| Already signed in | Redirect | none | Go to Today or the saved page |
| Returned after Session expired | Info banner | "You were signed out. Log in to continue." | See section 9 |
| Came from a reset | Success banner | "Password updated. Log in with your new password." | See section 6 |

### Accessibility
- VoiceOver labels: Google button "Continue with Google, button". Email "Email, text field". Password "Password, secure text field". Show toggle "Show password, toggle button, off". Log in "Log in, button". Links "Forgot password?, link" and "Create account, link".
- Error text is tied to the form with `aria-describedby` on both fields, and the error summary (`tabindex="-1"`, no `role="alert"`, see Banners) receives focus on failed submit and is read once (WCAG 3.3.1) [V].
- All targets 44 × 44 pt minimum, including links and the Show toggle (WCAG 2.5.8 needs 24; we aim for 44) [V].
- Autofill and password managers must work: correct `autocomplete` values, a real `<form>`, real `<button type=submit>`; Enter submits.
- Contrast 4.5:1 for text, 3:1 for field borders, checked in light and dark.
- Respect `prefers-reduced-motion`; spinner has a text equivalent.

## 5. Create account

Route: `/signup`.

**Two modes (R6).** The form below exists only for the short setup window, before the owner is promoted. Right after promotion the owner switches Supabase sign-ups OFF. From then on the route `/signup` and the "Create account" link stay, but the screen shows the closed state and no form.

### 5a. Sign-ups closed (the normal state)

```
Create account                      h1
Sign-ups are closed.
This app is private to one person in FAU media relations,
so there's nothing to sign up for.
[ Log in                           ]
```

- Body copy: **"Sign-ups are closed. This app is private to one person in FAU media relations."** Button **Log in**. No Google button and no form on this screen. No mention of approval, owners or who has access.
- The screen is a plain page (no network call needed to show it), so it works offline and never depends on Supabase. The app learns "closed" from a build-time flag the owner flips after promotion; if the flag is stale and Supabase refuses the sign-up (`signup_disabled` **[U]**), show the same screen.
- Google on Log in with an account that isn't allowed (sign-ups off, no existing user) ends on the callback error screen "Couldn't sign in with Google" (section 8), never on "sign-ups are closed" and never on "no such account".
- Accessibility: one `h1`, focus on the heading on arrival, Log in is a link styled as a button, 44 pt.

### 5b. Create account form (setup window only)

Copy rule: new accounts get **no access** until the owner promotes them. Say so up front so nobody is surprised. Wording is plain: "This app is for FAU media relations. New accounts need approval before they can see anything." **[R]**

```
Create account                      h1
[G  Continue with Google           ]
────────── or ──────────
Email
[                                  ]
Password           (At least 12 characters)
[ ••••••••••••••         Show ]
  ✓ 12 or more characters           ← live checklist, text + icon
[ Create account                   ]
Already have an account? Log in
Footnote: New accounts need approval before they can see anything.
```

### Password rules **[R]** (confirm against Supabase settings)
- Minimum 12 characters. Maximum 64 or more; don't truncate. Allow spaces, paste and password managers.
- No forced mix of symbols or capitals. Supabase's default minimum is 6 and extra requirements are configurable **[U]**; set the Supabase minimum to match this screen so the server and the screen never disagree.
- Optional: block known-leaked passwords. Supabase offers leaked-password protection on paid plans **[U]**; not required in v1.
- Show the rule before typing (hint and a one-line checklist), not only after failure. The checklist has a single item, "12 or more characters", with a check icon and the words "Met" or "Not yet" (not colour alone).
- One password field plus **Show** (no "confirm password" field). A visible reveal does the same job with fewer taps [R].

### States

| State | What the owner sees | Copy | Notes |
|---|---|---|---|
| Idle | Form | Title "Create account" | |
| Submitting | Button spinner | "Creating…" | |
| **Success, same screen for any email** | Full-screen confirmation | Title **"Check your email"**. Body: **"If this email can be used, we sent a link to name@fau.edu. Open it on this device to finish."** Buttons: **Resend email** (disabled 60 seconds, shows "Resend in 0:42"), **Use another** (back to the form) | Identical whether the email is new, already registered, or already confirmed. Supabase hides existing users when confirmation is on **[U]**; verify in test. Body line 2: "Can't find it? Check spam." |
| Resent | Inline status | "Sent again." | `role=status`. Respect the cooldown |
| Weak password | Inline under Password | "Use at least 12 characters." | |
| Invalid email | Inline under Email | "Enter an email like name@fau.edu." | |
| Email already used | **Not shown.** Falls into the Success state | none | Never say "already registered". Optional: Supabase can email that person a "you already have an account" note **[U]**, owner to decide |
| Too many tries / email limit | Inline error (single alert region) | "Too many tries. Wait a minute, then try again." | Shown only for a real rate-limit response (HTTP 429 / over email rate limit **[U]**). Built-in Supabase email is about 2 an hour **[U]**; no custom email service (R6). The limit is project-wide, not per address, so this reveals nothing about any account |
| Email couldn't be sent (any other send failure) | **Same "Check your email" screen as success** | Identical title, body, buttons and timing as the Success row | Built-in email reaches only Supabase team members, so a send to anyone else fails. Showing "We couldn't send the email" would reveal who is on the team, so **that message is never used for account emails**. Only a network failure ("You're offline") or an unreachable service ("Can't reach sign-in right now") may show an error, and those are the same for every address |
| Offline | Offline banner | "You're offline. Connect to create an account." | |
| Link opened (confirm) | Callback screen, then Log in | Section 8 | Wave 4 (owner default 2026-12-13): email-link sessions are not app sessions. The callback signs out locally and shows Log in with the info banner **"Email confirmed. Log in to continue."** (confirmed by Diamond, Wave 3). The banner appears only after a valid link, so it reveals nothing about who has an account. Log in then lands on **No access yet** for role `user`, or on the code step for `super_admin` |
| Link expired or used | Full screen | Title "Link expired". Body "Links work once and expire. Log in, or ask for a new one." Buttons **Log in**, **Resend email** | Generic, no account info |

### Email copy (Supabase templates, Flint sets them) **[R]**
- Subject: "Confirm your News Pitch Desk email"
- Body (plain text first, then simple HTML): "Tap the link to confirm your email for News Pitch Desk. If you didn't ask for this, ignore this message." Link text "Confirm email" (descriptive, not "click here"). Real text, not an image; plain-text alternative included.
- The link must open in the same browser where the person started. On iPhone, mail apps may open it in an in-app browser; see section 11.

### Accessibility
- Focus moves to the "Check your email" heading on success. Heading announces once. The cooldown counter is not a live region (don't announce every second); announce "You can resend now" when it ends via `role=status`.
- VoiceOver for checklist item: "12 or more characters, met" / "not yet".
- Autocomplete `new-password` so managers offer a generated password.

## 6. Forgot password and Set new password

### 6a. Forgot password (route `/forgot`)

```
Forgot password                     h1
Enter your email. We'll send a link to reset it.
Email
[                                  ]
[ Send link                        ]
Back to log in
```

| State | Copy | Notes |
|---|---|---|
| Idle | Title "Forgot password" | Email prefilled from Log in if typed |
| Submitting | Button "Sending…" | |
| **Success, always the same** | Title **"Check your email"**. Body **"If that email has an account, we sent a link to reset your password."** Buttons **Resend email** (60-second cooldown), **Back** | Shown for unknown emails too. Response time should look the same; Supabase's recover endpoint returns success either way **[U]** |
| Invalid email | "Enter an email like name@fau.edu." | Format only |
| Too many tries | "Too many tries. Wait a minute, then try again." | Real rate-limit response only (project-wide, so it reveals nothing) |
| Email couldn't be sent (any other failure) | **Same "Check your email" success screen** | **Never show "We couldn't send the email."** Built-in email delivers only to Supabase team members, so a send to anyone else fails; an error here would reveal who is on the team. Same screen, same wording, same timing for unknown addresses, non-members and failures |
| Offline | "You're offline. Connect to reset your password." | Network failure only |

Because the app is owner-only, the only person who ever gets this email is the owner. The screen still says "If that email has an account" so the wording never confirms anything.

Email copy **[R]**: Subject "Reset your News Pitch Desk password". Body "Tap the link to choose a new password. It works once and expires soon. If you didn't ask for this, ignore this message; your password stays the same." Link text "Reset password".

Google-only accounts: the reset email still arrives and lets them set a password (adds email sign-in) **[U]**. No special copy; never say "you signed up with Google".

### 6b. Set new password (route `/reset`, reached from the email link)

The link signs the person into a temporary recovery session, then they must set a password **[U]** (Supabase fires `PASSWORD_RECOVERY`, then `updateUser({ password })`).

```
Set new password                    h1
New password      (At least 12 characters)
[ ••••••••••••••         Show ]
  ✓ 12 or more characters
[ Save password                    ]
```

| State | Copy | Notes |
|---|---|---|
| Verifying link | Full-screen spinner, "Checking your link…" | Max about 5 seconds, then error row below. Same loading screen as the callback (section 8) |
| Idle | Title "Set new password" | |
| Saving | Button "Saving…" | |
| Success | Banner on Log in: "Password updated. Log in with your new password." | After saving, **sign out of the recovery session** so the person logs in fresh. Also a good moment to end other sessions **[U]**. Role `super_admin` goes to Today after logging in; `user` sees No access yet |
| Weak password | "Use at least 12 characters." | |
| Same as old password | "Choose a password you haven't used here." **[U]** | Supabase may reject reuse of the current password; wording is generic |
| Link expired or already used | Title "Link expired". Body "Reset links work once and expire. Ask for a new one." Button **Send new link** | Goes to 6a |
| Offline | "You're offline. Connect to save your password." | Keep the typed text |
| Error saving | "We couldn't save your password. Try again." | Keep field contents |
| Role lookup fails | See callback errors, section 8 | |

Accessibility: heading focus on arrival, `autocomplete=new-password`, Show toggle, error with `aria-describedby`, success banner `role=status`. 44-pt targets.

## 7. No access yet (role `user`)

Shown to any signed-in person whose role is not `super_admin`. **No data, no navigation, no tab bar.** The client doesn't request any data endpoints for this role; Functions refuse them anyway.

```
┌──────────────────────────────────────┐
│ (lock icon)                          │
│ No access yet                        │  h1
│ You're signed in as name@fau.edu,    │
│ but this account hasn't been         │
│ approved. Ask the site owner to      │
│ turn on access.                      │
│ [ Sign out                        ]  │  primary
│ [ Check again                     ]  │  secondary
│ Set up two-step login                │  text link, 44 pt
└──────────────────────────────────────┘
```

**Set up two-step login** is here on purpose: the owner sets up the authenticator app **before** being promoted (R1), while the account is still role `user`. It opens section 10b and returns here. It touches only the person's own sign-in, never any data.

| State | Copy | Notes |
|---|---|---|
| Default | As above | Shows the person's own email only (from their session). Never shows other users, role names, or who the owner is |
| Checking again | Button "Checking…" | Re-reads their `profiles` row. If role is now `super_admin`, go to Today |
| Still no access | Inline status: "Still no access. Try again later." | |
| Access granted | Navigate to Today, no banner | |
| Role lookup fails | Title "Can't check your access". Body "Something went wrong. Try again." Buttons **Try Again**, **Sign out** | Fail closed: do not show app content. No raw error text |
| Offline | Banner "You're offline." | Both buttons still work; Sign out clears the local session without network (server-side revoke is attempted when online) **[R]** |
| Session expired while here | Section 9 | |

- **Sign out** has no confirmation here (nothing to lose, easily reversed). Tap, then Log in screen with no banner.
- Don't show the app's 12 beats, counts, previews, Console badge or any teaser. Nothing about the product beyond its name.
- Accessibility: heading receives focus. VoiceOver reads "No access yet. You're signed in as name at fau dot edu, but this account hasn't been approved..." Email shown as text, not an image. Both buttons 44 pt. The lock icon is `aria-hidden`.

## 8. Google callback (`/auth/callback`)

This page also handles the email confirmation link. It never shows tokens, codes or URLs. Clear the `code` and any params from the address bar once exchanged (`history.replaceState`) **[R]**.

| State | What the owner sees | Copy | Notes |
|---|---|---|---|
| Loading | Centered spinner on a plain screen, no chrome | **"Signing you in…"** | `role=status`, `aria-busy`. Shows immediately. Normal wait about 1 to 3 seconds |
| Slow (over 8 seconds) | Same screen plus text under the spinner | "Still working. This is taking longer than usual." and button **Cancel** | Cancel returns to Log in. Don't alert |
| Success, `super_admin` | "Enter your code" (10c), or "Set up two-step login" (10b) if none; then saved page or Today | none | Replace history entry so Back doesn't return to the callback. No data loads until the code is accepted |
| Success, `user` | No access yet | | |
| Success, email-confirmation link (session has no password or Google sign-in) | Log in with info banner | **"Email confirmed. Log in to continue."** | Wave 4. Sign out locally first, so a link alone never opens the app. `role=status`, plain sentence, no exclamation mark. Same screen as a normal Log in, so nothing new to learn |
| Cancelled at Google (user taps Cancel or closes) | Log in screen with inline info banner | **"Sign-in was cancelled. You can try again."** | Provider returns `error=access_denied` **[U]**. Not an error tone |
| Google or provider error | Full screen | Title **"Couldn't sign in with Google"**. Body "Something went wrong. Try again, or log in with your email." Buttons **Try Again**, **Log in** | No technical text. Log details to the console only, never to screen |
| Blocked in an in-app browser (Google `disallowed_useragent`) | Full screen | Title **"Open in Safari to sign in"**. Body "Google doesn't allow sign-in inside some apps. Open this page in your browser." Buttons **Copy link**, **Open Browser** | See section 11 **[U]** |
| Invalid, expired or reused code | Full screen | Title "Link expired". Body "This sign-in link has expired or was already used." Button **Log in** | Includes PKCE code verifier missing (link opened in another browser) **[U]**: add "Open the link in the same browser where you started." |
| Role lookup fails | Full screen | Title "Can't check your access". Body "Something went wrong. Try again." Buttons **Try Again**, **Sign out** | Fail closed |
| Service paused or unreachable | Full screen | Title "Can't reach sign-in". Body "Try again in a few minutes." Button **Try Again** | |
| Offline | Banner | "You're offline. Connect to sign in." | Keep the code in memory only if still valid |
| Already signed in | Skip to Today | | |
| Hash/query params with no code | Treated as expired | "Link expired" | |

- A Google account that isn't the owner's (sign-ups off) gets the "Couldn't sign in with Google" screen above, with no hint about why.
- Account linking: if the Google email matches an existing email account, Supabase links them when the email is verified **[U]**. Nothing to show; do not tell the person "this email already exists".
- Accessibility: focus on the status text; announce "Signing you in" once (polite). When it finishes, focus lands on the next screen's heading. Buttons 44 pt. Spinner replaced by static text under `prefers-reduced-motion`.
- Google's consent screen is Google's UI; we don't style it.

## 9. Session expired

Triggers (all enforced in Functions, so the screen must be ready for a 401 on any request) **[R]**:
- 30 minutes with no activity (idle), or 12 hours since sign-in (absolute).
- Access token invalid or revoked, or a Function returns 401.

Behavior:
- On the first 401, stop all requests, keep the page the person was on (route and scroll) in memory, and show the screen below. Do not loop or retry.
- Don't wipe unsent text the person is typing (for example a pitch draft being edited, or chat input) until they have logged in again; keep it in memory only, never in storage that outlives the tab **[R]**. Faculty and reporter data are dropped from memory on sign-out.

Two presentations:

| Case | Presentation | Copy |
|---|---|---|
| Person is looking at the screen (active use, 401 returned) | Full-screen takeover on the Log in form, or a full-screen modal | Title **"You were signed out"**. Body "For your security, sessions end after 30 minutes of no activity." Buttons **Log in** (primary), **Sign out** is not shown |
| App opened after being away | Log in screen with info banner | **"You were signed out. Log in to continue."** |
| Absolute 12-hour limit | Same as the first row | Body "For your security, sessions end after 12 hours." |

- After Log in (or Continue with Google), return to the page they were on. Google flow keeps the return path in `sessionStorage` or in the OAuth `redirectTo` state, not in a query string readable by other sites **[R]**.
- If the person's role is no longer `super_admin` at that time, show No access yet.
- The idle limit doesn't count background tabs sleeping if the person is truly active elsewhere; the lastSeen update comes from requests only **[R]**.
- In-flight Approve: if the session ends while the Approve sheet is open, close the sheet and show this screen. Nothing was approved. After login, reopen the proposal (the agent proposal still exists) and show a status line "Nothing was approved." **[R]**.
- Offline: if offline when the session ends, show the Offline banner and wait. Don't call it expired just because there is no network.

Accessibility: `role="alertdialog"` is not needed; use a full page with heading focus. VoiceOver announces "You were signed out". Buttons 44 pt. Time limits (WCAG 2.2.1): the idle limit is a security exception, but add a warning: 2 minutes before idle sign-out, show a non-modal banner "Signing out in 2 minutes for inactivity." with **Stay Signed In**. [R]
- **It never steals focus.** The banner is `role=status` (announced once, politely, not repeated) and focus stays exactly where the person was, including inside the Approve sheet or the code field. No countdown digits are read aloud.
- **Stay Signed In is keyboard reachable.** It is a real `<button>`, placed first inside `<main>` (right after the skip link) so the first Tab from the top reaches it. When a sheet or dialog is open, a copy of the banner shows inside that dialog (focus is trapped there, so the page-level banner would be unreachable). Visible focus ring, not covered by sticky bars (2.4.11).
- Any tap, key press or request also counts as activity and clears the warning, so typing or scrolling is enough; the button is the explicit way to say yes. After Stay Signed In, focus stays where it was.
- The time to respond is at least 2 minutes (WCAG 2.2.1). It does not apply to the code field itself (section 10).

## 10. Two-step login and Approve

Replaces the old "Enter your password to approve" field in `knowledge/ux-designer-apple-hig/examples/approve-sheet-microcopy.md`. Everything else in that example stays: diff first, agent's words labelled, the line that it goes live immediately, Cancel leading, Approve trailing.

**One path only (R1).** Approve needs the 6-digit code from an authenticator app (TOTP). There is no "sign in again to approve" option and no `prompt=login`: a stolen password alone must never approve. If no authenticator is set up, **Approve is unavailable**; the sheet says why and links to the setup screens (10b). Nothing here is a countdown: nobody is rushed when typing a code.

### 10a. Approve with a code

The Approve sheet shows the diff, then the footnote, then the code field **at the bottom of the sheet**, then buttons. The code field is shown only after the person reads the diff area; it is always present on the sheet (no hidden step) so the whole review is on one screen.

```
Review change                         (title)
 [ diff, full, scrollable ]
 Agent says (not checked): "..."
 Approving puts this change on the live site right away.
 You can undo it with a Netlify rollback.
 6-digit code
 [ 123456 ]
 Enter the 6-digit code from your authenticator app.
 [Cancel]                      [Approve]
```

| State | Copy | Notes |
|---|---|---|
| Idle | Label "6-digit code". Helper **"Enter the 6-digit code from your authenticator app."** | Approve disabled until 6 digits. **No timer, no "expires in" text, no auto-clear** on the code field: the person can take as long as they need to read and type it |
| Code complete | Approve enabled | Don't auto-submit; Approve is deliberate |
| Checking | Button "Approving…", field read-only | Prevent a second tap (the server also guards) |
| Wrong or expired code | Inline under field: **"That code didn't work. Enter the current code from your app."** | Same wording for every failure. Clear the field, keep focus there. Written into the single alert region (focus stays in the field, so it is read once). No countdown |
| Too many tries | "Too many tries. Wait a minute, then try again." | Step-up endpoint is rate limited (about 10 per minute per IP); Supabase limits code checks to 15 a minute |
| Session ended after 5 refused tries | Session ends, Log in screen with banner "You were signed out. Log in to continue." | Five refused step-ups end the session (R5) |
| Needs a fresh code **[U]** | Inline: **"For your security, log out and log in again, then approve."** with a **Log out** button | Only if testing shows a second code check on an already verified session does not count as fresh (R1 [U]). Fallback is sign out, sign in, enter the code at log in (10c). Never offered as a way around the code |
| Success | Sheet closes; inline success banner "Approved. The site will update in about a minute." with **View commit** [V] | Unchanged from the example |
| **No authenticator set up** | **Approve is unavailable.** The code field is replaced by: **"Approve needs two-step login. Set up an authenticator app first."** and a link-button **Set Up** to section 10b. The Approve button stays visible but disabled, with `aria-describedby` pointing at that sentence | The owner can still read the full diff and Cancel. Returning from setup lands back on the same proposal. This state is rare because log in already requires setup (10c) |
| Offline | Banner in sheet "You're offline. Connect to approve." | Approve disabled |
| Session expired | Section 9 | |

Every Approve asks for a code, even right after log in **[R]**, like the password rule before. Labels: Cancel (leading) and Approve (trailing), no "Done" or "Back" on the sheet [V].

### 10b. Set up two-step login (enrolment)

Route `/two-step`. Reached from: No access yet (section 7), the "Set up two-step login" required screen after log in (10c), the Approve sheet **Set Up** link, and More → Two-step login. It is a short, linear flow with a visible step label ("Step 1 of 3"). Keep the same step names throughout [V].

**Step 1 of 3: Add to your app**

```
Set up two-step login               h1
Step 1 of 3
Open an authenticator app on your phone and add News Pitch Desk.
[ QR code ]   alt: "QR code for your authenticator app"
Can't scan? Enter this key instead:
ABCD EFGH IJKL MNOP   [ Copy key ]
Save this key in your password manager. It lets you set up a new phone.
[ Next ]
[ Cancel ]
```

- The QR code and the **manual key are both always on screen** (the key is the full equivalent, not hidden behind a disclosure). The key is selectable text in groups of four, `overflow-wrap: anywhere`, with a **Copy key** button (44 pt; "Key copied" in `role=status`). Never shown in a page title, URL, log or screenshot-friendly toast.
- The QR has the alt text above only; the key is the accessible route. Instruction text names no specific app brand **[R]**; "any authenticator app".
- The secret exists only in memory on this screen. Leaving the screen discards it; coming back starts a new key. Cancel returns to where the person came from, with nothing changed.

**Step 2 of 3: Confirm**

```
Confirm the code                    h1 (or step heading)
Step 2 of 3
Enter the 6-digit code now showing in your app.
6-digit code
[ 123456 ]
[ Confirm ]    [ Back ]
```

| State | Copy | Notes |
|---|---|---|
| Idle | Label "6-digit code", helper "Enter the 6-digit code now showing in your app." | Same field attributes as the Approve code (section 3): numeric, `autocomplete=one-time-code`, paste allowed. **No countdown, no expiry text, no auto-clear** |
| Checking | Button "Confirming…", field read-only | |
| Wrong code | Inline: **"That code didn't work. Enter the current code from your app."** | Field cleared, focus stays in it; message in the single alert region. Common cause is a clock mismatch, so no blame wording |
| Too many tries | "Too many tries. Wait a minute, then try again." | Supabase limits code checks to 15 a minute |
| Offline | "You're offline. Connect to finish setup." | Keep what was typed. The key stays on Step 1 |
| Error enrolling | "We couldn't finish setup. Try again." | Offers **Back** (starts over with a new key) |

**Step 3 of 3: Done**

```
Two-step login is on                h1
Step 3 of 3
From now on, log in asks for a 6-digit code, and so does Approve.
[ Continue ]
```

- Focus moves to the heading; the heading announces once. **Continue** goes back to where the person came from: the Approve sheet and its proposal, Log in's next step, or No access yet. A `user` who finishes here still sees No access yet (the owner then runs the promotion step outside the app).
- If the person already has an authenticator, More → Two-step login shows "Two-step login is on" and no remove button. Removing it is not possible from the app (section 10d).

Accessibility: one `h1` per step with focus on arrival; the QR is not the only route (key is text); no time limit on any step; targets 44 pt; the step label is real text, not colour or a progress bar alone.

### 10c. Enter your code (at log in)

Every `super_admin` request needs the code-verified session (R1), so the code comes right after a correct email and password, or after Google returns.

```
Enter your code                     h1
Open your authenticator app and enter the 6-digit code.
6-digit code
[ 123456 ]
[ Continue ]
Lost your phone?   (link to 10d)
```

- Same field and wrong-code copy as 10a. Button label **Continue**. No timer, no "code expires in" text, no auto-submit.
- Can't be reached by guessing: the screen appears only after a first step succeeded, and its wrong-code message is the same for every failure.
- If the person has no authenticator yet and the role is `super_admin`, they see 10b first ("Set up two-step login", with the line "Two-step login is required to continue.") and never reach any data.
- Offline and too-many-tries use the same lines as above. Session expiry mid-screen goes to section 9.
- Focus lands on the heading, then Tab goes to the field.

### 10d. Lost phone or authenticator app

A link, **Lost your phone?**, on the Enter your code screen and in More → Two-step login opens a short static page. No account lookup, no email sent from the app.

```
Lost your phone?                    h1
Two-step login can't be reset from this app.
The site owner removes the old authenticator in the Supabase dashboard,
then you set up a new one. The setup guide has the steps.
Tip: if you saved your setup key in a password manager, you can add it to a new phone and log in right away.
[ Back ]
```

- Recovery is done by the owner in the Supabase dashboard **[U]**: the exact dashboard route for removing a user's authenticator (and whether any recovery codes exist) is not verified. Garnet and Flint to confirm and put the steps in the how-to doc; the app page does not link to it (that doc is not public).
- Because the owner is the only user, "site owner" and "you" are the same person; the copy stays generic so it never says who the owner is.

### Accessibility (step-up)
- Code field label "6-digit code", `inputmode=numeric`, `autocomplete=one-time-code`, helper text linked with `aria-describedby`, error linked and announced through the **single** `role=alert` region (focus stays in the field, so no second announcement).
- No time pressure on the field: no visible or spoken countdown, no automatic clearing, no submission on a timer (WCAG 2.2.1 and 3.3.8 spirit). Paste and password managers must work.
- **Redundant entry (WCAG 2.2 3.3.7) [R, confirm against the W3C text]:** asking for a fresh code at Approve falls under the exception for re-entry that is required to ensure the security of the content (re-authentication). It is not a design shortcut. Everything else is prefilled where we already have it (email on Forgot password).
- VoiceOver on Approve: "Approve, button, dimmed" while disabled. Add `aria-describedby` pointing to the footnote that says it goes live right away.
- Focus order: sheet title, diff region (labelled "Changes to review", focusable and scrollable), agent description, footnote, code field, Cancel, Approve. Trap focus in the sheet; restore focus to the Approve trigger on close [V].
- Diff uses −/+ markers, not colour alone [V].
- Code field never shown in a place where it can be read aloud unexpectedly: it is a numeric field, not a secure field, so the person can check it; don't log it.

## 11. Sign out

Where: More (or the Settings toolbar button) has a **Sign out** row at the bottom with the signed-in email as a caption above it. Not in the tab bar [V].

HIG says to avoid alerts for common undoable actions [V]. Signing out is easily undone by signing in, but an accidental tap on a phone while reaching for More is common, and the owner asked for a confirmation, so use a **light confirmation as an action sheet** anchored to the button (not a full alert) **[R]**.

```
Sign out of News Pitch Desk?
You'll be signed out on all your devices. Drafts you haven't copied will be lost.
[Sign out]  (destructive style, trailing)
[Cancel]    (leading)
```

| State | Copy / behavior | Notes |
|---|---|---|
| Idle | Row "Sign out" with the email caption | |
| Confirm | Title "Sign out?" Message "You'll be signed out on all your devices." Buttons **Cancel**, **Sign out** | Keep the message short. Add "Drafts you haven't copied will be lost." only if an unsaved draft or chat input exists **[R]** |
| Signing out | Row shows spinner; screen goes dim | |
| Success | Log in screen. No banner | Clear all in-memory data, caches of authenticated data, and in-flight requests. Don't leave data in the DOM or service worker cache (the SW never caches `/api/*` [V]) |
| Server revoke fails or offline | Still sign out locally and show Log in. No error | The session also times out by itself (30 minutes idle) **[R]**. Add one line under the Log in banner only if offline: "Signed out on this device." |
| Signed out in another tab | Log in screen with the "You were signed out" banner | Listen for `SIGNED_OUT` across tabs **[U]** |

- Sign out always uses global scope (R2): it ends every session for this account, so there is no separate "Sign out everywhere" option. The confirmation says so.
- Accessibility: VoiceOver reads "Sign out, button". The confirmation is an `alertdialog` with focus on Cancel (the safe choice), Escape cancels, focus returns to the row on cancel. Buttons 44 pt. The destructive Sign out button has text, so colour isn't the signal.

## 12. In-app browsers

The owner opens digests in Gmail and Outlook. Their links open in **in-app browsers** (embedded web views) on iPhone and Android.

Facts and unknowns:
- Google blocks OAuth sign-in in embedded web views. Using a web view for Google sign-in can return the error `disallowed_useragent` **[U]** (Google OAuth policies; couldn't verify this session).
- Our own pages, email and password sign-in, and email links work in an in-app browser, but storage and cookies in it are separate from Safari or Chrome **[U]**. A person signed in in Safari may appear signed out in the Gmail browser, and the PKCE code verifier is stored in the browser that started the flow, so **confirm-email and reset-password links must be opened in the same browser where the person started** or they'll fail **[U]**.
- iPhone install ("Add to Home Screen") isn't available from many in-app browsers (pwa-install-and-push) [V].

Design rules **[R]**:
1. **Detect** known in-app browsers from the user agent (Gmail, Outlook, Facebook, Instagram, LinkedIn) as best effort **[U]**; detection will miss some, so also handle the `disallowed_useragent` failure and the missing code verifier.
2. On Log in and Create account, when an in-app browser is detected:
   - Show a banner at the top: **"Open this page in Safari to sign in with Google."** (use "your browser" on Android) with **Open Browser** and **Copy link**.
   - Keep the Google button visible, in the same order and equal size. Tapping it in a detected in-app browser doesn't start OAuth (it would fail); it scrolls the banner into view (not hidden under a sticky bar, 2.4.11) and **moves focus to the banner container** (`tabindex="-1"`, with a visible heading line "Open in your browser"), so a screen reader reads the instruction first; the next Tab reaches **Open Browser**, then **Copy link**. The Google button gets `aria-describedby` pointing at the banner text so VoiceOver reads the reason on that button too. Email and password still work in place.
3. If the app can't open the system browser by a link (many in-app browsers ignore it), the fallback is **Copy link**: copies the app address and shows "Link copied. Paste it in Safari."
4. **Digest emails:** link to the app home page (one stable address, no tokens in digest links). Put a plain line in the digest footer: "Trouble signing in? Open this link in Safari or Chrome." Charlene and the email builder keep this line short.
5. After sign-in in the real browser, offer the usual install hint (Safari: Share, then Add to Home Screen) [V].
6. Do not use `target=_blank` tricks, user-agent spoofing, or hide the Google button. Don't try to get around Google's block; that breaks Google's policy **[U]**.
7. Account emails (confirm, reset): keep the instruction in the body: "Open this link in the same browser you used to sign up." One short line.

| State | Copy |
|---|---|
| In-app browser detected | "Open this page in Safari to sign in with Google." Buttons **Open Browser**, **Copy link** |
| Link copied | "Link copied. Paste it in Safari." (`role=status`) |
| Google blocked despite detection miss | Callback error row "Open in Safari to sign in" (section 8) |
| Code verifier missing (link opened in different browser) | "Link expired" with line "Open the link in the same browser where you started." |

Accessibility: the banner is static content with a focus target (above), not an extra `role=alert`; only "Link copied" uses `role=status`; Open Browser is a link or button with visible text; Copy link announces "Link copied" through the live region; no content hidden from keyboard users.

## 13. Cross-cutting state table

| Condition | Where it appears | Copy | Notes |
|---|---|---|---|
| Offline | Banner on all auth screens | "You're offline. Connect to sign in." (verb varies: create an account, reset your password, approve) | Keep typed text |
| Loading | Spinner plus text | "Signing you in…" / "Checking your link…" / "Checking…" | Under 1 second, no spinner |
| Permission denied (role `user`) | No access yet | Section 7 | |
| Service paused or down | Inline or full screen | "Can't reach sign-in right now. Try again in a few minutes." | **[U]** about 7 days idle pause on Supabase Free |
| Rate limited | Inline | "Too many tries. Wait a minute, then try again." | Generic |
| Sensitive | n/a | Sensitive-story rules don't apply here | |
| Cached data after sign out | none | Nothing authenticated is shown from cache | Service worker never caches `/api/*` [V]; clear in-memory stores on sign out |

## 14. Accessibility checklist (all auth screens)

- One `h1` per screen; focus moves to it (or the error summary) on each change. Landmarks: `main`; forms use `<form>` with `<button type=submit>`.
- Labels always visible; errors use `aria-invalid`, `aria-describedby`, and are not colour alone (icon plus words).
- All targets 44 × 44 pt (links get padding), visible focus ring not hidden by sticky bars, logical tab order, no keyboard traps. Sheet and dialog focus trapped and restored.
- WCAG 2.2: 3.3.8 accessible authentication, so paste and password managers allowed, no puzzle, the 6-digit code can be pasted [V]; 3.3.7 redundant entry, with the re-authentication exception noted in section 10 [R]; 2.5.8 target size; 2.4.11 focus not obscured; 2.2.1 timing, so the 2-minute inactivity warning that never steals focus, and no countdown on the code field.
- **One `role="alert"` region per page** (see Banners). Focus-moving errors use a `tabindex="-1"` summary with no role; everything else goes through the single region. Quartz: test that VoiceOver and TalkBack read each error once.
- Contrast 4.5:1 text, 3:1 UI, measured on light and dark. **[U] for Saphire:** Google's approved button themes must be measured for text 4.5:1 and border/logo edge 3:1 in light and dark. Pick the approved theme that passes in each mode (light or neutral on light, dark on dark); do not recolour the logo or text. If no approved theme passes, escalate to the owner rather than altering it. Not verified this session (Google's page was not reachable).
- `prefers-reduced-motion` and `prefers-reduced-transparency`: auth pages are opaque by default (no glass under forms).
- Dynamic Type: rem-based, no fixed heights, long email addresses wrap or scroll (`overflow-wrap: anywhere`).
- VoiceOver labels summary:

| Control | Label read aloud |
|---|---|
| Google button | "Continue with Google, button" |
| Email field | "Email, text field" |
| Password field | "Password, secure text field" |
| Show toggle | "Show password, toggle button, off" |
| Primary | "Log in, button" / "Create account, button" / "Send link, button" / "Save password, button" |
| Resend (cooling down) | "Resend email, button, dimmed. Available in 42 seconds." (update on focus, not every second) |
| Code field | "6-digit code, text field. Enter the 6-digit code from your authenticator app." |
| Approve | "Approve, button. This change goes live right away." |
| Sign out | "Sign out, button" then "Sign out of News Pitch Desk, alert. Cancel, button. Sign out, button" |
| Spinner screens | "Signing you in, busy" |
| Error summary | Focus lands on it and it is read once: "Email or password didn't work. Check them and try again." (no separate "Alert" announcement) |
| Two-step code | "6-digit code, text field. Enter the 6-digit code from your authenticator app." |
| Set up key | "Setup key, ABCD EFGH IJKL MNOP. Copy key, button." |

## 15. Handoffs and open questions

For Saphire: Google button asset and equal prominence, opaque forms, success/error banner styles, lock icon, spinner screens, dark mode.
For Pearl: routes `/login`, `/signup`, `/forgot`, `/reset`, `/auth/callback`; in-app browser detection; return-to-page memory; no auth-screen caching.
For Topaz and Ruby: step-up sheet replaces the password field and is code-only; Approve unavailable without an authenticator; Approve closing on session expiry; whether a second code check on a verified session counts as fresh **[U]** (row "Needs a fresh code" in 10a).
For Garnet and Flint: enrolment screens are in 10b to 10d; confirm the dashboard steps for removing a lost authenticator **[U]**; confirm Supabase messages that vary (email not confirmed, existing user on signup, send failure for non-members, signup disabled error code).
For Pearl: `/two-step` route, the build-time "sign-ups closed" flag, one persistent `role="alert"` container, Stay Signed In placement.
For Quartz: test that unknown email, wrong password and Google-only account give identical text; same for Create account and Forgot password.

Open questions for the owner:
1. Password minimum 12 characters OK?
2. Will you save the two-step setup key in a password manager when you set it up? It is the only way to restore your login quickly on a new phone, and the app can't reset it for you **[U]** pending Supabase dashboard check.
(Settled by Ruby's rulings: owner-only with sign-ups closed, code-only Approve, sign out ends all sessions.)

Risks:
- All Google rules (button naming, logo assets and theme contrast, `disallowed_useragent`, linking) are **[U]** until verified on Google's pages.
- Lock-out: with code-only Approve and a code required at log in, a lost phone with no saved key means the owner cannot get in until the Supabase dashboard step is done **[U]**.
- "We couldn't send the email" is deliberately absent; if a developer adds it back, it leaks team membership. Quartz tests that a team member and a non-member see identical screens and timing.
- Supabase error behavior for unconfirmed email and existing-user signup is **[U]**; if it differs, the "same text for every failure" rule is enforced in our own client code, not by Supabase.
- Built-in Supabase email limits can make Create account and Forgot password silently fail for the owner on a busy day **[U]**.
- Idle-timeout warning, in-app browser detection and Open Browser links are best effort.
- Existing doc `knowledge/ux-designer-apple-hig/examples/approve-sheet-microcopy.md` still says "Enter your password to approve"; its wrong-password lines are superseded by section 10. Opal or Diamond should update the example later.
