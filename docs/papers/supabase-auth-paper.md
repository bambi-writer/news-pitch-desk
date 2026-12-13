# Amber Bonefont Final Project Paper

## News Pitch Desk: An AI-Built Tool for Faster, Smarter Media Pitches

*Class paper, December 13, 2026*

## The problem

Media relations is at a crossroads. Newsrooms are shrinking, so reporters get more pitches and have less time to read them. A pitch that arrives late, or that has nothing to do with what the reporter covers, gets deleted. Meanwhile, the people who write those pitches are juggling several clients or departments, often while leading integrated communications too. That leaves little time for the most important part of the job: watching the news, spotting the story where our experts can add something useful, and getting to the right reporter while the story is still fresh. PR people call this newsjacking.

I am the director of media relations for a college of business at a public university in Florida. News Pitch Desk is built for my job, and it would suit any small communications office that has experts to offer and not enough hours to watch the news. It takes the news-watching off my plate so I can spend my time on what a person does best: improving and personalizing each pitch.

## What the app does

Every half hour during the day (hourly overnight), the app pulls the latest business headlines from GDELT, a free public news database. It watches 12 beats, including supply chain, ports and shipping, housing, banking, tourism and inflation. Each headline is scored by Claude, Anthropic's AI model, for how good a newsjacking opportunity it is. Stories about tragedies are flagged and never pitched.

For the best stories, the app does four things:

1. **Finds the angle.** It explains why our college has something to say, such as a housing professor commenting on a mortgage-rate story.
2. **Matches an expert.** I upload our faculty list, and the app picks the professor whose research fits. It respects university rules, such as which ranks may speak to the media and whether someone is media trained.
3. **Suggests reporters.** It reads the bylines on matching stories and builds a list of reporters who cover the topic, including ones I never loaded. It flags priority outlets, such as The Wall Street Journal.
4. **Drafts the pitch.** When I tap a story, it writes a pitch in AP style, which I edit.

The app never sends a pitch. I send every one from my own email, so the relationships stay mine. It emails me a digest at 7:30 a.m. and 2:30 p.m. every day, plus a Sunday Wrap-up. The Wrap-up lists "push-aheads," which are ways to still use angles I missed, such as a follow-up or a local angle.

It is a web app I can install on my iPhone like a regular app. It runs on Netlify, with Netlify Blobs storing data. Supabase handles sign-in, and Claude does the scoring and drafting. The whole thing is built to cost a few dollars a month, and a hard $10 monthly cap stops the AI if something goes wrong.

## How I built it: a team of 13 AI agents

I did not write the code. I ran a team of 13 Claude Code agents, each with a name, a job, its own skills and a "knowledge folder" of notes from official documentation. The team's work was organized by Jasper, the orchestrator, who planned each round and ran independent experts at the same time:

- **Onyx** designed the system, **Flint** handled Netlify, and **Garnet** handled login.
- **Jade** built the news-data connections and **Topaz** built the Agent Console.
- **Pearl**, **Saphire** and **Diamond** built and designed the phone app.
- **Charlene** supplied newsroom judgment: the beats, the scoring rules and the pitch style.
- **Ruby** reviewed security and **Quartz** tested everything.

Experts never talk to each other directly. Jasper routes every handoff, so I could see who decided what. Nothing was built until the design had passed review, and nothing was finished until Ruby and Quartz had signed off.

The Agent Console is where I can chat with this same team inside the app. An agent can only propose a change to a short list of safe text files. Nothing goes live until I read the full change, type a fresh code from my authenticator app and click Approve.

Access is locked down. People can sign up with email or Google, but a new account sees nothing. Only my account has the `super_admin` role, which I granted once, by hand. Every server function checks the sign-in and the role on every request.

## Bugs and problems we had to fix

**Design reviews caught problems before any code existed.** Ruby ruled that Approve needs an authenticator code, because Google sign-in can't be forced to ask for a password again. She required our functions to verify sign-in tokens themselves instead of using a shortcut that skips an important check. She also kept agents from editing the database files, security docs and my setup guides.

**Testing found what reviews missed.** Footer and "Back" links were too small to tap on a phone, so we enlarged them. The "AI paused" message wasn't announced to screen readers until we put it in a live region. Netlify's background functions returned a 404 when given a custom address.

**The sign-in problem.** After the first deploy, the app showed me as signed out even though login worked. We added a temporary diagnostic that revealed only a one-word reason, never a token or email. The cause was a Netlify setting: the site wasn't public, so requests were blocked before reaching our code. Making the site public fixed it. My own login and role checks still protect the data.

## What I learned

Agents draft quickly, and drafts look finished. The review gates found real problems in work that looked complete, so the gates mattered more than the drafting.

Tests only prove what they cover. Mocked tests can't show how Supabase, Netlify or an iPhone behave, and the sign-in problem proved it. I still need to check iPhone installation, screen readers and the live two-step login myself.

Plain rules beat clever features. "The app never sends a pitch" and "agents only propose" are easy to explain and easy to test.

Finally, judgment stayed with me. The agents did the typing, but I decided what the app should refuse to do. It works like a good newsroom desk: writers move fast, editors catch the problems, and the person whose name is on the work signs off.
