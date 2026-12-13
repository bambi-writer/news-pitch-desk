# News Pitch Desk: SaaS pitch, built to the professor's deck ("The Art of the SaaS Pitch: From Vision to Victory")

The professor's deck has 10 slides and one rule: **you are not selling software, you are selling transformation.** Start with pain, show the after-picture, show a real demo, then prove it is a business. This outline follows those 10 slides in the same order.

Numbers marked **[YOU FILL IN]** or **[U]** are not verified. Do not say them out loud as facts until you have checked them. Numbers marked **(real)** come from this build.

The persona "Maria" below is a made-up composite of a college media relations director. Say so, or swap in your own real story.

---

## Slide 1. Title: transformation, not software
**News Pitch Desk: turn today's headlines into tomorrow's national media hits.**
Tagline: "You're not buying software. You're buying a reporter who picks up the phone."

## Slide 2. Hook with pain, not features (first 2 minutes)
Open with the pain. Do not open with "it uses AI".
- "A national reporter writes about a jobs report at 9 a.m. By noon, 30 other PR people have pitched them. Your expert was available. You found out at 4 p.m."
- Pain first, then relief. Features come last.

## Slide 3. Think like an entrepreneur: the 5 boxes
| Box | Your answer |
|---|---|
| WHO are your customers? | Media relations and communications directors at colleges and universities, starting with business schools. |
| WHAT value do you provide? | Spots newsjacking chances within hours, matches your own faculty expert, names the right reporter, drafts the pitch. |
| HOW do you reach them? | Higher-ed communications networks and conferences, LinkedIn, referrals from peers. **[YOU FILL IN which you will really use]** |
| HOW do you make money? | Monthly subscription per communications office (see Slide 8). |
| WHAT does it cost? | **(real)** about $10 a month in AI use at the capped level, $0 hosting on Netlify Free, $0 Supabase, Resend, GDELT, FRED on free tiers. |
Closing line: "Investors don't fund apps. They fund businesses."

## Slide 4. Paint the pain: make it visceral (Maria)
Abstract is weak: "Media relations is hard." Visceral is strong:
- Maria, director of media relations at a regional university, 3-person team.
- She checks news by hand and loses about **2 hours a day** **[U: confirm with your own week]**.
- A national outlet runs a story on her college's exact topic. She sees it a day late. **The chance is gone.**
- Her dean asks: "Why aren't we in the Journal?"
Keep it to one person and one moment.

## Slide 5. The transformation: show the after-picture first
**BEFORE (Maria):** scrolling 12 news feeds, guessing which story matters, hunting for the right professor, blank page.
**AFTER (Maria):** opens the app, sees ranked stories, taps one, sees the expert and the reporter, edits a draft, sends it from her own email. About **30 seconds to a drafted pitch** (real design goal; time it yourself before you say it).
3-step flow to say aloud: paint the after-picture, connect to emotion ("she is the person the dean calls first"), then explain the how.

## Slide 6. Show, don't tell: the demo
- Use the screenshots in `presentation/screens/`: Today, Story, Draft pitch, Agents, More, Resources. They show fictional demo data. Say "demo data".
- Live site: https://news-pitch-desk.netlify.app (the login page loads, and the server answers).
- **Backup if sign-in is not working in time:** the screenshots, plus a phone screen recording from the test build if you can get one. Do not promise a live login you have not tested.
- Say what is real: 537 unit tests and 273 browser tests pass, 0 serious accessibility problems, security review approved.
- Point out the safety design: the app only drafts. **It never sends a pitch. You send every pitch from your own email.** Tragedy stories are flagged "Not for pitching."

## Slide 7. From data to story: the market
Data without context is noise. Build the funnel like the professor's slide:
- **How many?** Number of US degree-granting colleges and universities (about 4,000 per the federal education data **[U: look up NCES and cite the year]**) → the share you could reach in year one **[YOU FILL IN, e.g. 1%]**.
- **The cost?** Hours lost per office per week **[YOU FILL IN: ask 3 PR people or use your own]** × offices × an hourly cost **[YOU FILL IN]** = the size of the problem.
- **The opportunity?** Price × customers = revenue. Show the arithmetic on the slide.
Do not copy the professor's example numbers ($44 billion, 33M businesses). They belong to a different business.

## Slide 8. How we win: unit economics
Illustrative assumptions. **Label them "assumptions" on the slide.** Change them to what you believe.
- **Revenue model (example):** Basic $99/month (one office, one user), Pro $299/month (team, more drafts), Enterprise custom.
- **Cost to serve (real):** about $10-15 a month per office in AI and hosting at current limits. That gives a high gross margin at $99+.
- **CAC and LTV:** **[YOU FILL IN]**. Method: CAC = what it costs to win one office (your time, conference, ads). LTV = monthly price × months an office stays. Show the ratio. The professor's example is 12:1, but yours should be your own honest estimate.
- **Path to profit:** Month 3 working version (this build is already live), Month 6 first paying offices, Month 18 profitable **[YOU FILL IN]**.
Closing line: "You're pitching a business, not just an app."

## Slide 9. Why we win: obsessive focus beats generalists
Expect "Yes, Cision and Muck Rack exist." **[U: confirm current features and prices before you name them]**
| THEM (general PR suites) | US (specialist) |
|---|---|
| Big media databases, broad tools | Built for **higher-ed business schools** and their own faculty experts |
| Reporter lists you search yourself | Watches the news, scores it, and tells you the angle and expert in time |
| Pitches sent from the tool | **Never sends.** You keep control and your own voice |
| Generic data | Judgment built in: tragedy never pitched, tone check, expert policy status |
Path: dominate the niche (business schools), expand (other colleges), then move upmarket (whole universities).

## Slide 10. The ask: be part of something that matters
For a class pitch, name the ask clearly:
- **The ask:** funding amount **[YOU FILL IN, e.g. $500K seed in the professor's example]**, or "a pilot with 3 college communications offices" if this is not a funding pitch.
- **Use of funds** (split of your choice, e.g. Product, Growth, Operations): **[YOU FILL IN percentages]**.
- **Milestones:** Month 3, Month 18.
- Close on the transformation: "We help communications teams become the first call a reporter makes."

---

## Presentation tips that match the professor's deck
- First 2 minutes decide it: pain first, no feature list.
- One person, one moment (Maria), not a statistic.
- Show a real demo, not only slides.
- Every number needs a source or the word "assumption".
- End on the transformation, not on the tech.

## What not to say
- Do not say "it sends pitches". It does not.
- Do not say it is fully tested on real iPhones. It was tested on simulated iPhone and Android sizes, not real devices.
- Do not say the live login works until you have logged in successfully.
