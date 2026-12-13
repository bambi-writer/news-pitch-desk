# News Pitch Desk: presentation outline (about 8 slides, 5 to 7 minutes)

Screenshots are in `presentation/screens/` (iPhone 15 size, light mode; dark versions exist in the test shots). They show fictional demo data from the automated tests, not real faculty. Say so on the slide: "Demo data".

## Slide 1. The problem
- I run media relations for a business college. Good news angles come and go in hours.
- Pitching a national reporter takes: spotting the story, finding the right expert, finding the right reporter, writing it.
- Goal this year: more national media hits, and reporters who pick up the phone.

## Slide 2. What I built: News Pitch Desk
- A phone app (installable, works offline for the basics) that watches business news on 12 beats.
- Scores each story as a newsjacking opportunity and says why.
- Matches it to a faculty expert and suggests reporters, including ones I haven't loaded (WSJ first).
- Drafts the pitch. **It never sends anything. I send every pitch from my own email.**
- Emails me a digest twice a day, plus a Sunday Wrap-up.

## Slide 3. Screens (use the screenshots)
- Today (`final-iphone15-light-today.png`): stories with score and reasons.
- Story (`...-story.png`): angle, expert, reporters.
- Draft pitch (`...-draft.png`): draft only.
- Agents (`...-agents.png`): the team I built.
- More (`...-more.png`) and Resources (`...-resources.png`).

## Slide 4. Judgment built in
- Tragedy is flagged "Not for pitching" and never drafted.
- "Tone check" badge: data or policy angle only.
- Experts not cleared for media: warning, my call.
- Faculty contact details and reporter notes stay behind the login, never in the code.

## Slide 5. How I built it: a team of AI agents
- 13 specialist agents (a planner, architect, security reviewer, tester, designers, API, news strategist and more).
- The planner ran experts in parallel and routed all handoffs. Experts reviewed each other's work.
- Real examples where review caught problems:
  - The news check was never scheduled (found by the Netlify engineer).
  - A missing storage area would have broken every data screen (found by the auth engineer).
  - A cost estimate: scoring headlines one at a time would have used about 318 of 300 free monthly credits (found by the architect, fixed by scoring four at a time).
  - Security review: no secrets in code, all fixes closed before release.

## Slide 6. Safety and control
- Login with Supabase (email and password, Google). Only the owner role sees data.
- Agents can only propose changes. I read the full diff and enter an authenticator code. Cap of 10 approvals a month.
- API keys live only in Netlify settings, never in the browser or the repo.
- $10 monthly AI spending cap and automatic pause.

## Slide 7. Results
- Built and deployed: https://news-pitch-desk.netlify.app
- 537 unit tests pass; 273 browser tests pass on iPhone and Android sizes, light and dark; 0 serious accessibility issues.
- Security review: approved with minor conditions, all closed.
- Cost: about $10 a month for AI; $0 hosting on Netlify Free.

## Slide 8. What I learned and what's next
- Directing a team of AI agents is a management skill: clear briefs, review gates, owner approval.
- Next: real faculty list upload, a week of live news, tune scoring, phone checks on real devices.
- Honest limits: real Safari, screen readers and live two-step login still need hands-on checks.

## If asked "does it work live?"
Say: "It is deployed and the server side responds. I am finishing first sign-in setup." Do not claim more than that unless you have logged in successfully.
