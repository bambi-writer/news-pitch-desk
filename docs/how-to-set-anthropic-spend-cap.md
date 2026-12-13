# How to set the $10 monthly Anthropic spend cap and add the key to Netlify

Owner decision, 2026-12-13: the AI features may spend at most **$10 per month**. Expected use is about $4-7 a month **[U]**.

Written by Flint (netlify-engineer). Time needed: about 20 minutes.

> **NEVER DO THIS WITH THE KEY**
> - Never email it, text it, or paste it into a chat (including the Agent Console chat).
> - Never put it in a document, a note, a screenshot, or any file in the project.
> - Never paste it anywhere except the Netlify "Value" box in Step 2.
> - If you think it leaked, go to the API keys page, delete that key, and make a new one (Step 2).

Menu names below were checked against Anthropic's documentation on 2026-12-13, except those marked **[U]** (not confirmed: the screens may look slightly different). Anthropic's console now lives at platform.claude.com ("Claude Console"); console.anthropic.com should redirect there **[U]**.

## Step 1. Account, billing and the $10 limit

1. Go to **console.anthropic.com**. It should take you to the Claude Console. Sign in, or choose to create an account (use your own university or personal email, and keep the login private).
2. Add billing. Look for **Billing** (or a "Buy credits" / "Add payment method" button) in the left menu or under Settings **[U: exact name]**. Add a card. If it offers "auto-reload", leave it **off** so spending can't grow by itself **[U]**.
3. Open the spend limit page: go to **platform.claude.com/spending/spend-limits** (in the console this is **Spend limits**).
4. Next to **Monthly spend limit**, click **Set limit** (or **Adjust limit** if one already shows).
5. Type **10** (dollars) and save. The limit can't be higher than your account's own cap, and $10 is well below it.
6. Alert email at a lower amount (for example $5): Anthropic's documentation does not describe a spend-alert email, so look on the Billing or Spend limits page for **Alerts** or **Notifications** **[U]**. If you find none, use the weekly check in Step 3 instead. Please tell us which it was so we can update this page.

## Step 2. Make the key and put it in Netlify

1. In the Claude Console open **platform.claude.com/keys/api-keys** (**API keys**).
2. Click **Create key**. If a box first offers other ways to connect, choose **Somewhere else** or **Continue with an API key**.
3. Name it **news-pitch-desk-prod**.
4. Leave the other choices as they are (Linked account: your own name; Scope: the default workspace). If it asks "Expires", pick the longest period offered, and put a reminder in your calendar to replace the key before then. The expiry can't be changed later.
5. The console shows the full key **only once**. Don't close the window yet.
6. Open a second browser tab and sign in to **Netlify**. Choose the News Pitch Desk site.
7. Go to **Site configuration**, then **Environment variables**.
8. Click **Add a variable** (then **Add a single variable**) **[U: exact button wording]**.
9. In **Key**, type exactly: `ANTHROPIC_API_KEY`
10. In **Value**, paste the key (copy it from the console tab, then paste). If you see a **Contains secret values** switch, turn it on **[U: may not be on every plan]**.
11. Leave the deploy contexts as they are (all contexts), and click **Create variable**.
12. Go back to the console tab and close it. The key is now stored in Netlify. You will not be able to see it in the console again, and that is fine.

Good to know: the Netlify Free plan has no "scopes" for variables, so every variable is available to the site's builds as well as its functions. That is why our builds are set never to print variables, and why the key must stay out of the project files.

## Step 3. Make the site use the key, and check spend later

1. In Netlify open **Deploys**.
2. Click **Trigger deploy**, then **Deploy site**. Wait for the status to show **Published**. A new key is only picked up after a new deploy **[U: confirm]**.
3. Note: one deploy uses 15 of the 300 free Netlify credits each month. That is small, so one redeploy is fine.
4. Check the app: sign in and open **Draft pitch** on any story. If a draft appears, the key works.
5. To check spend: sign in to the Claude Console and open **Usage** (platform.claude.com/spending/api-usage) for charts of use. Cost and billing details are on **Billing** **[U: exact name]**.
6. Suggested habit: look once a week (for example Sunday). If the month is past about $7 before the 20th, tell the team so we can reduce AI use.

## Step 4. What happens at the $10 cap, and how to raise it

- When spending reaches your limit, Anthropic **stops answering requests** until the first day of the next month at 00:00 UTC (7 pm Eastern the evening before in winter), or until you raise or remove the limit. Per the documentation, the app then gets an error ("You have reached your specified API usage limits").
- What you will see: AI features pause (scoring, new angles, **Draft pitch**, Agent Console chat). News already collected and drafts already saved stay available. The exact message the app shows is **[U]**; we are asking the app builders to show a plain "AI paused: monthly limit reached" notice instead of a generic error.
- Nothing is lost, and no extra charge goes beyond the cap.
- To raise it: open **platform.claude.com/spending/spend-limits**, click **Adjust limit** next to **Monthly spend limit**, enter a new amount, and save. Service resumes right away. No new deploy is needed (the key doesn't change).
- Raising it is your decision. Please also tell the team so that `docs/10-sources-and-open-questions.md` §4 is updated.

Sources: Anthropic docs "Rate limits" (spend limits section) and "Get your Claude API key" at platform.claude.com/docs (read 2026-12-13); Netlify notes in `knowledge/netlify-engineer/docs/`.
