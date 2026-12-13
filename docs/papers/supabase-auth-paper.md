# Building News Pitch Desk with a Team of AI Agents

*Class paper, December 13, 2026*

## What the app is

News Pitch Desk is an installable web app, built for one user: me, the director of media relations for a college of business. It does the part of my job that never stops, which is watching the news for a reason to call a reporter.

About every half hour by day (hourly overnight) it checks business news on 12 beats, including supply chain, housing, banking and tourism. It scores each story for newsjacking potential, matches the best ones to faculty experts from our college, and suggests reporters, including ones I never loaded. It emails me a digest at 7:30 a.m. and 2:30 p.m. every day, plus a Sunday Wrap-up with ways to still use angles I missed. When I want a pitch, it drafts one in AP style. The app never sends a pitch. I send every pitch from my own email, and sensitive stories are flagged rather than pitched.

A password-protected Agent Console lets me chat with the team that built it. An agent can only propose a change to a short list of safe files. Nothing goes live until I read the full change, type a fresh code from my authenticator app and click Approve.

## How I built it

I did not write the code. I ran a team of 13 Claude Code agents, each with a name, a job, its own skills and a knowledge folder built from official documentation. Jasper, the orchestrator, planned the work and ran independent experts at the same time. Onyx designed the system, Garnet handled login, Topaz built the console, Jade handled the news data, Pearl and Saphire and Diamond handled the phone app and design, Charlene handled newsroom judgment, and Flint handled Netlify. Experts never talked to each other directly; Jasper routed every handoff, so I could see who decided what.

The build ran in waves. Design and research came first, then the foundations, then the features. Then two gates ran: Ruby, our security expert, reviewed the work, and Quartz tested it. I approved the decisions that mattered, including the monthly spending cap, the authenticator-app requirement and the rule that the app is owner-only.

The result is a static front end, 14 Netlify Functions, Netlify Blobs for data and Supabase for accounts and roles only. Login uses email and password or Google. Every function checks the sign-in token and my role on every request, and the app never uses Supabase's secret key. At the final check, 537 unit tests and 273 browser tests passed, and automated scans found no serious accessibility problems and no secrets in the public files.

## Bugs and problems we had to fix

**The design reviews caught problems before any code existed.** Ruby ruled that Approve needs an authenticator code, because Google sign-in can't be forced to ask for a password again. She also required our Functions to verify tokens themselves instead of using a shortcut that skips the issuer check. And she kept agents from editing the database files, security docs and my setup guides.

**Browser tests found problems the unit tests missed.** Links in the footer and "Back" links were too small to tap reliably on a phone, so we enlarged them to the 44-pixel minimum. The "AI paused: monthly limit reached" message wasn't announced to screen readers until we put it in a live region.

**Netlify behaved differently than the notes suggested.** A background function that had a custom web address returned a 404 at its default address, so those functions now have no custom address. In our test environment, the local Netlify server couldn't start, so we built a stand-in with three pieces.

**Cost forced a redesign.** Scoring each headline one at a time makes every news check slow, and slow runs eat the Free plan's 300 monthly credits. Our build notes estimate about 130 credits a month as built, against about 81 if scoring ran four at a time, so that fix is on the list for the next version.

**The live sign-in problem.** After deploy, the app's check of my account answered 401 and showed me as signed out, even though login itself worked. To find out why without exposing anything private, we added a diagnostic that logs and shows only a fixed one-word reason, never a token or an email. Ruby approved that approach. The cause turned out to be a Netlify setting, not our code: the site was not set to public, so requests were blocked before they reached our functions. Once I made the site public, sign-in worked. The app's own login and role checks still protect the data, so a public site is not an open one. The temporary diagnostics are marked for removal.

## What I learned

First, agents draft quickly and drafts look finished. The review gates found real problems in work that looked complete, so the gates mattered more than the drafting.

Second, tests only prove what they cover. Mocked tests can't show that Supabase, Netlify or an iPhone behaves the same way, and the live sign-in problem proved it, because the fault sat in a Netlify setting no test could see. Still untested are real iPhone installation, screen readers and the live two-step login. I'll check those myself.

Third, plain rules beat clever features. "The app never sends a pitch," "agents only propose" and "one admin" are easy to explain and to test.

I also learned to write down what we chose not to fix. Our build notes list the accepted risks, such as old data that is never pruned, so they are decisions and not surprises.

Finally, judgment stayed with me. The agents did the typing, but I decided what the app should refuse to do. As a media relations director, I'd compare it to a good newsroom desk. Writers move fast, editors catch the problems, and the person whose name is on the work signs off.
