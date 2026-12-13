# Adding Login to News Pitch Desk: What a Team of AI Agents Taught Me About Security

*Class paper for the News Pitch Desk assignment, December 13, 2026*

## The goal

News Pitch Desk is a tool for one person: me. It watches business news, matches story angles to our faculty experts and drafts pitches I send from my own email. It also holds faculty contact details, reporter notes and an Agent Console where AI agents can propose changes to the site itself.

That last feature is why a single-user tool still needs real login. If a stranger reached the console, they could burn through our AI budget or try to change the live site. So this assignment asked for sign-up, log in, log out and forgot password with email, plus Continue with Google. It also asked for a `profiles` table with a role column. Only the `super_admin` role may open the Agents page, chat with agents or press Approve, and every Netlify Function must check the login token and the role on every request. We were told not to build the app yet. This round produced design, documents, a new agent and tested examples.

## How the team worked

I followed my own team guide. Our orchestrator, Jasper, split the work into tasks and ran independent experts at the same time. Only real dependencies waited: design, then review, then my approval.

The first wave ran in parallel. Opal, the meta-agent, created a thirteenth team member, Garnet, the `supabase-auth-engineer`, with two new skills (`supabase-auth` and `supabase-rls`) and a personality: a careful gatekeeper who checks the token and the role on every request. Garnet runs on the strongest model because an auth mistake opens every door. Garnet also got a knowledge folder of seven notes summarizing official Supabase and Google documentation, each with source links and a retrieval date. It holds worked examples too: the `profiles` migration, a token verifier, and a browser snippet. In that folder, 40 automated tests pass. They use a local database emulator and mocked network calls, so no live keys were involved.

At the same time, Onyx wrote the design (doc 11), Topaz updated the console security docs, Diamond designed the login screens, Quartz wrote the test plan and Flint wrote my setup steps. Then Ruby, our security expert, reviewed everything. Experts never talk to each other directly; Jasper routes every handoff. That kept me able to see who decided what.

## What we designed

- **Sign-in:** email and password, or Continue with Google, both through Supabase Auth. The browser uses only the project URL and the publishable key. The secret key is never created, so a leak can't bypass the database rules.
- **Roles:** every new account gets the role `user`. The `profiles` table links to Supabase's account table. Row level security lets each person read only their own row, and the database grants no one permission to change a role through the app. I promote myself to `super_admin` once, with SQL in the Supabase dashboard.
- **The gate:** every Function checks the access token and then reads the role fresh, so a demotion works on the next click. A plain `user` sees a "no access yet" screen and no data.
- **What stays where:** Supabase holds accounts and roles only. Faculty, reporters and pitches stay in Netlify Blobs.

## What the reviews changed

This was the most interesting part. Ruby pushed back on several things my first designs allowed.

**Approve needs an authenticator-app code.** The first draft let me re-enter my password before approving a change. Ruby pointed out that Google sign-in can't be forced to ask for a password again. A stolen password, or a stolen open session, could then approve a change. Approve now requires a fresh six-digit code from an authenticator app, within five minutes, tied to that one proposal. Without an authenticator app, Approve stays off. I enroll the app before I'm promoted.

**Functions verify tokens themselves.** There is a convenient library shortcut, but our own notes record that it skips the issuer and audience checks. Our Functions verify the signature (ES256 only), the issuer, the audience and the expiry. That also means I must switch my Supabase project to asymmetric signing keys before go-live, or nobody can sign in.

**The app is owner-only.** Sign-up stays because the assignment requires it, but I turn new sign-ups off right after I'm promoted. Supabase's built-in email, limited to about two an hour, reaches only project team members, which is enough for one person, so we skipped a custom email service. The Google app stays in Testing with me as the only test user.

**Agents can't touch the security files.** The console's deny list now blocks edits to the `supabase/` folder, the decision docs including doc 11, and the test plans. An AI agent can propose a lot, but it can't rewrite its own gate. The design also calls for a database rule allowing only one `super_admin`, though that SQL isn't written yet.

## What's left and what I learned

Nothing is built or tested live. `supabase/migrations/` doesn't exist yet. The 40 passing tests run against emulators, not my real Supabase project. Many claims are still marked **[U]**, for unverified. They include whether a repeat authenticator check refreshes the timestamp we depend on, whether the sign-in time survives token refreshes, and whether Google links to an existing password account. Quartz's test plan lists them as work for the build. The Google documentation site also couldn't be reached from the agents' environment, so Google details are unverified.

My biggest lesson is that AI agents are fast at drafting, and drafts feel finished. Ruby's reviews found real weaknesses in work that looked complete. Judgment stayed with me: I decided the app is owner-only, I accepted the authenticator-app requirement, and I'll run the SQL myself. As a media relations director, I'd compare it to a good newsroom desk. Writers move quickly, editors catch the problems, and the person whose name is on the work signs off. Marking uncertain claims **[U]** has been the habit I'll keep, because it tells me exactly what I still need to check.
