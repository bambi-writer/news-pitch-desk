# How to set up Supabase sign-in (email, Google, and the one super admin)

Owner decision, 2026-12-13: people sign in with an email and password or with Google, and only the **super admin** (you) can open the Agents page, chat with agents, or press Approve. Design: `docs/11-supabase-auth.md`.

Written by Flint (netlify-engineer). Time needed: about 60-90 minutes, in one sitting if you can.

> **NEVER DO THIS**
> - Never copy the Supabase **secret key** (starts `sb_secret_`) or the old **service_role** key anywhere: not Netlify, not a file, not a chat, not the Agent Console. The app is built to work without it. It would bypass every safety rule on the database.
> - Never paste the Google **Client Secret** anywhere except the Supabase box in Step 5.
> - Never make yourself super admin through the app or by asking an agent. Only the SQL in Step 8, in the Supabase dashboard, after you have set up the authenticator app.
> - Never use `*` or `**` (wildcards) in the redirect list in Step 3.
> - Never turn off "Confirm email" or Row Level Security (RLS) to "make it work". Tell the team instead.
> - Never run SQL you were handed (from class, a website, a chat) until the team has read it (Step 7).
> - Never email or text a password, a code, or a key. If you think one leaked: change it, or delete the key and make a new one.

Wording below was checked against Supabase and Google documentation on 2026-12-13, except anything marked **[U]** (not confirmed: your screen may look a little different). Sources are listed at the end.

In this page, `<ref>` is your project's short code (the part before `.supabase.co`), and `<site>` is the address of the News Pitch Desk site, for example `https://your-site.netlify.app` **[U: use your real address, written exactly as it appears in the browser bar]**.

## Step 1. Create the Supabase project

1. Go to **supabase.com**, sign in (or create an account with your own email and keep that login private), and choose **New project**.
2. Name it `news-pitch-desk`. Choose the **Free** plan. For **Region** choose **US East** (the nearest to Florida) **[U: exact region label, for example "East US (North Virginia)"]**.
3. Set a **database password** and store it in your password manager. The app never needs it.
4. The create screen has three settings. You have already seen them. Keep them like this, and here is why:
   - **Data API: ON.** The app talks to the database through this. It is how the Netlify Functions read your role.
   - **Automatically expose / grant access to new tables: OFF.** A new table is then invisible to the web until the migration (Step 7) says exactly who may touch it. Safer: nothing is open by accident.
   - **Automatically enable Row Level Security: ON.** RLS means "each person only sees their own rows". Every new table starts locked, and a policy has to open it.
   (Wording of these three options is **[U]**: the Supabase docs do not describe them. If a label differs, match the meaning.)
5. Wait until the project says it is ready.

Good to know: Free projects **pause after about a week with no use** **[U: confirm period]**. If sign-in suddenly fails, open the Supabase dashboard and press **Restore project**. Digests keep emailing while it is paused.

## Step 2. Copy two values into Netlify, then redeploy

You need only two values. Neither is secret in the way the Anthropic key is (the "publishable" key is designed to be seen by browsers), but treat them tidily.

1. In the Supabase dashboard open **Project Settings**, then **API Keys** **[U: exact menu name]**. The **Connect** button at the top of the project also shows both values.
2. Copy the **Project URL** (looks like `https://<ref>.supabase.co`).
3. Copy the **Publishable key** (starts `sb_publishable_`). **Do not copy the Secret key** (`sb_secret_`) or anything labelled `service_role`.
4. In **Netlify**, open the News Pitch Desk site, then **Site configuration**, then **Environment variables**, then **Add a variable** **[U: button wording]**.
5. Add `SUPABASE_URL` with the Project URL. Add `SUPABASE_PUBLISHABLE_KEY` with the publishable key. Leave the contexts as they are.
6. Do not turn on "Contains secret values" for these two: the build copies them into the web page, and a "secret" setting could hide them from the build **[U]**.
7. Go to **Deploys**, **Trigger deploy**, **Deploy site**. Wait for **Published**. New values are only picked up after a new deploy **[U: confirm]**. One deploy costs 15 of the 300 free monthly Netlify credits.
8. You can now remove `APP_PASSWORD_HASH` from Netlify (the old single password is replaced). Do this only after the new sign-in works (Step 8), so you are never locked out.

## Step 3. Tell Supabase which addresses are allowed

Supabase only sends people back to addresses on a list. A short, exact list is safer.

1. In Supabase open **Authentication**, then **URL Configuration**.
2. **Site URL:** type `<site>` (your real production address). Supabase's default is `http://localhost:3000`, which must be changed because confirmation and password-reset emails use it.
3. **Redirect URLs:** add exactly these two lines, one at a time:
   - `<site>/auth/callback`
   - `http://localhost:8888/auth/callback` (only for testing on a computer with `netlify dev`)
4. Do **not** add wildcards (`*` or `**`). Deploy Previews are switched off for this site, so no preview patterns are needed.
5. Save.

## Step 4. Create the Google sign-in client (Google Cloud)

1. Go to **console.cloud.google.com**. Create a project (for example `news-pitch-desk`) if you do not have one.
2. Open **Google Auth Platform**. If it asks you to get started, fill the **Branding** (app name `News Pitch Desk`, your support email). For **Audience** choose **External** **[U: pick Internal only if your university's Google Workspace allows it]**.
3. Under **Data Access (Scopes)** make sure `openid`, `userinfo.email` and `userinfo.profile` are there. Add `openid` by hand if it is missing. Do not add any other scope.
4. Open **Clients**, then **Create client** and choose **Web application** as the type.
5. **Authorized JavaScript origins:** add `<site>` (scheme and domain only, no path). For testing on your computer you may add `http://localhost:8888`, and remove it when you finish.
6. **Authorized redirect URIs:** add exactly `https://<ref>.supabase.co/auth/v1/callback` (the Supabase Google page also shows this address, so you can copy it from there).
7. Click **Create**. Google shows a **Client ID** and a **Client Secret**. Keep the window open for Step 5. The secret goes only into Supabase.
8. While the Audience is **Testing**, only people you list as **Test users** can sign in with Google. Add your own address there, and move to **In production** later if you want others to use it **[U: wording]**.

## Step 5. Turn on Google in Supabase

1. In Supabase open **Authentication**, then **Providers** (Sign In / Providers) **[U: menu name]**, then **Google**.
2. Switch it **on**. Paste the **Client ID** and the **Client Secret** from Step 4 **[U: exact box labels]**. Save.
3. Close the Google window. You can read the secret again later in Google Cloud if you must.

## Step 6. Email sign-up safety settings

1. **Confirm email stays ON.** Open **Authentication**, then **Providers**, then **Email** **[U]**. Supabase turns confirmation on by default for hosted projects. Check that it is still on. It means no one can sign up with someone else's email.
2. **Password rules:** if you see a minimum length box, set it to 12 or more **[U: exists in your dashboard?]**.
3. **How long a sign-in stays valid.** Open **Authentication**, then **Sessions** **[U]**, and find **JWT expiry**. The default is 1 hour. Set it to **900 seconds (15 minutes)**. Supabase advises against less than 5 minutes. A shorter time means a banned or demoted person loses access sooner. (The app also enforces its own "30 minutes of no use / 12 hours total" rule. Supabase's own timeout settings are on paid plans only.)
4. **Account emails.** Supabase's built-in email service only delivers to **members of your Supabase project team** (you), and is limited to about **2 emails per hour** **[U: confirm both limits on your plan]**. That is fine, because this app is for you alone. Do **not** set up custom SMTP (your own sending service): it is not needed and not planned. Strangers cannot receive a confirmation email, which is one more reason nobody else can get in. In Google Cloud (Step 4), keep the Audience on **Testing** with **only your own address** as a test user.
5. **Optional CAPTCHA** (a "prove you are human" check). Under **Authentication** (Bot and Abuse Protection) **[U]**, turn on **Enable CAPTCHA protection**, pick hCaptcha or Cloudflare Turnstile, and paste that service's secret key. The web page also needs a matching "site key", so tell the team **before** switching it on, or sign-in will break. Whether CAPTCHA is available on the Free plan is **[U]**.

Note for the team: account emails (confirm, reset) come from Supabase and, with the built-in service, can only reach you. Digests still go only to you.

## Step 6b. Switch to the newer signing keys (do this before the migration)

Why, in plain words: the app checks that each sign-in pass is genuine using a public key list that Supabase publishes. That list is **empty** until you switch to the newer kind of signing key (called ES256). Until then, nobody (including you) can sign in to the app. The old shared secret (HS256) must then be cancelled, because anyone who ever saw it could forge a pass. The old `anon` and `service_role` keys must be switched off for the same reason: otherwise those old keys stay usable and bypass the new rules.

1. In Supabase open **Project Settings**, then **JWT Keys** (or **JWT Signing Keys**) **[U: menu name]**. Create or switch to a new **ES256** (ECC P-256) signing key and make it the current one **[U: button wording]**.
2. **Wait at least 1 hour 15 minutes.** Passes already issued with the old secret stay valid until they expire (your JWT expiry is set in Step 6, and Supabase advises waiting for caches to clear) **[U: exact wait; the team's figure is 1 h 15 min]**. Do other steps meanwhile.
3. After the wait, **revoke the legacy HS256 secret** (on the same page, the previous or legacy key) **[U]**.
4. In **Project Settings**, **API Keys**, open the **Legacy API keys** tab and **disable** the legacy `anon` and `service_role` keys **[U: tab and button wording]**. The new publishable key from Step 2 keeps working.
5. Check: reload the app sign-in page. It must still load. If sign-in fails afterwards, tell the team before changing anything else.

## Step 7. Run the database migration

The migration is a small file of SQL that creates the `profiles` table (one row per person, with a `role` of `user` by default), the locks that stop anyone changing their own role, a rule that allows at most one super admin, and the explicit permissions that Step 1's "auto-grant OFF" requires. The team (Garnet) writes it as `supabase/migrations/20261213000000_profiles.sql`.

1. **Have it checked first.** If your class gives you SQL, or anyone else does, do not paste it yet. Give it to the team. Ruby (security) must read it, and Quartz (testing) must check it, before you run it. Run **only** that file, and only once they say it has passed.
2. Open **SQL Editor** in the Supabase dashboard, create a new query, paste the whole file `supabase/migrations/20261213000000_profiles.sql`, and click **Run** **[U: button wording]**. (Running it as part of the build is not planned, because the build must never hold a database admin login.)
3. Check three things: (a) **Table Editor** shows `profiles` with RLS **enabled**; (b) **Security Advisor** (Advisors) shows nothing for `profiles` **[U: menu name]**; (c) after the sign-up in Step 8, a new row exists with role `user`.
4. Run it once only. If it shows an error, stop and send the exact error text (it contains no secrets) to the team.

## Step 8. Sign up, set up two-step login, then make yourself super admin (once)

Order matters: sign up, then authenticator app, then promotion. Approve is switched off for anyone without the authenticator step, so do not skip it.

1. Open the app and **Sign up** with the email you will always use, or press **Continue with Google**. If you used email, click the link in the confirmation email.
2. You will land on a "no access yet" screen. That is correct: every new person starts as a plain `user`. In Table Editor, `profiles` should now have one row for you with role `user`.
3. **Enroll the authenticator app (TOTP) first.** Install an authenticator app on your phone (for example the one in your phone's password manager, Google Authenticator, or Microsoft Authenticator). In the app open **Account**, then **Set up two-step sign-in** **[U: screen name, set in docs/auth-screens.md]**. Scan the QR code, type the 6-digit code, and save the setup key shown under the QR code in your password manager (not in a project file). Supabase's TOTP is free and on by default.
4. In Supabase open **SQL Editor** and run this, with your own address in the quotes:

```sql
update public.profiles set role = 'super_admin'
where id = (select id from auth.users where email = '<your email>')
returning id, role;
```

5. **Expect exactly 1 row** back, showing `super_admin`. If it returns 0 rows, the address is not spelled exactly as you signed up. If it errors, stop and tell the team (the database allows only one super admin).
6. Sign out and in again; you will be asked for an authenticator code. You should now see the Agents page. Only this dashboard SQL can change a role. The app, the Agent Console and the agents cannot.
7. **Turn off new sign-ups right away.** In Supabase open **Authentication**, then **Sign In / Providers** (User Signups) **[U: menu name]**, and switch off **Allow new users to sign up**. The sign-up screen stays in the app and shows a friendly "sign-ups are closed" message. Your own sign-in is not affected.
8. Keep exactly one super admin. If someone else ever needs access, ask the team first.
9. Now you can remove `APP_PASSWORD_HASH` from Netlify (Step 2, item 8).

## Step 9. Two-step login on your own accounts

Whoever controls your Supabase, Netlify, GitHub or Google account can change this site. Turn on two-step login for all four now:

- **Supabase** (account settings, security) **[U]**
- **Netlify** (User settings, Security) **[U]**
- **GitHub** (Settings, Password and authentication)
- **Google** (myaccount.google.com, Security, 2-Step Verification)

Use an authenticator app or a passkey, and save the recovery codes in your password manager.

## Step 10. How to sign everyone out, or take access away

Pick the smallest action that does the job.

- **Take away someone's super admin (or anyone's role):** in the SQL Editor run the line below. It works on the very next request, because the app re-reads the role every time.

```sql
update public.profiles
set role = 'user'
where id = (select id from auth.users where email = 'THEIR-EMAIL@example.edu');
```

- **Sign one person out everywhere:** in Supabase open **Authentication**, then **Users**, find them, and look for a sign-out or **Delete user** option **[U: which options your screen has]**. Their already-issued sign-in pass keeps working until it expires (up to the 15 minutes from Step 6), but their role (above) is checked every time.
- **Sign everyone out:** use the app's **Sign out everywhere** button (it sets a "not before" time that the app enforces on every request, and only the super admin can use it) **[U until built]**. Then also use Supabase's global sign-out for your own account (Log out, everywhere) so the refresh tokens are cancelled. There is **no SQL against the Supabase `auth` tables** for this: do not run any, even if someone offers it.
- **Stop the Agent Console immediately:** in Netlify set `CONSOLE_ENABLED` to `false` and redeploy, or use the instant Blobs switch the team built. Fastest of all: delete the GitHub token.
- **Lost phone or authenticator:** use the saved setup key (Step 8). If you have none, ask the team before doing anything. Do not delete your account.
- **Suspected break-in:** change your Supabase password, run the sign-out above, then tell the team.

## Sources

- Supabase, Login with Google: https://supabase.com/docs/guides/auth/social-login/auth-google (read 2026-12-13)
- Supabase, Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls (read 2026-12-13)
- Supabase, API keys: https://supabase.com/docs/guides/api/api-keys (read 2026-12-13)
- Supabase, Password-based auth: https://supabase.com/docs/guides/auth/passwords (read 2026-12-13)
- Supabase, User sessions: https://supabase.com/docs/guides/auth/sessions (read 2026-12-13)
- Supabase, CAPTCHA: https://supabase.com/docs/guides/auth/auth-captcha (read 2026-12-13)
- Supabase, TOTP MFA: https://supabase.com/docs/guides/auth/auth-mfa/totp (read 2026-12-13)
- Supabase, `signOut` reference: https://supabase.com/docs/reference/javascript/auth-signout (read 2026-12-13)
- Netlify notes: `knowledge/netlify-engineer/docs/env-vars-and-headers.md`
