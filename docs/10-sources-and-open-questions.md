# 10 · Sources, confidence, and open questions

Research date: **2026-12-10**. All pages were read through a scraping service because direct fetches from this build environment are blocked for some hosts. Where a page was a JavaScript-rendered reference (e.g. the Calendly API reference), field-level detail was sometimes collapsed and is flagged **[U]**.

## 1. Sources actually read

### Calendly
- Developer docs home: https://developer.calendly.com/docs/getting-started/overview
- API introduction: https://developer.calendly.com/api-docs/overview/api/reference
- FAQ (plans, reschedule/cancel, token revocation, UTM): https://developer.calendly.com/docs/getting-started/frequently-asked-questions
- Authentication overview: https://developer.calendly.com/docs/authentication/overview
- Personal access tokens: https://developer.calendly.com/docs/authentication/how-to-authenticate-with-personal-access-tokens (listed in search; summary only)
- Rate limits: https://developer.calendly.com/api-docs/overview/rate-limits
- Schedule events with AI agents (Scheduling API guide): https://developer.calendly.com/docs/api-guides/schedule-events-with-ai-agents
- Create Event Invitee: https://developer.calendly.com/api-docs/calendly-api/scheduled-events/create-event-invitee
- Webhooks overview: https://developer.calendly.com/docs/webhooks/overview
- Create Webhook Subscription (search excerpt): https://developer.calendly.com/api-docs/calendly-api/webhooks/create-webhook-subscription

### Google Forms
- Overview: https://developers.google.com/workspace/forms/api/guides
- API changes (unpublished-by-default): https://developers.google.com/workspace/forms/api/guides/api-changes-to-google-forms
- Usage limits (search excerpt): https://developers.google.com/workspace/forms/api/limits
- Push notifications (search excerpt): https://developers.google.com/workspace/forms/api/guides/push-notifications
- OAuth scopes list (search excerpt): https://developers.google.com/identity/protocols/oauth2/scopes
- Auth troubleshooting (search excerpt): https://developers.google.com/workspace/forms/api/troubleshoot-authentication-authorization

### PWA / MDN / Capacitor
- Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- Push API (incl. browser compat table): https://developer.mozilla.org/en-US/docs/Web/API/Push_API
- Capacitor docs: https://capacitorjs.com/docs
- (Secondary, low confidence) PWA vs Capacitor blog posts and forum threads from a web search, used only to flag questions

### Netlify
- Functions overview: https://docs.netlify.com/build/functions/overview/
- Functions API reference (streaming, Context, Config, rateLimit): https://docs.netlify.com/build/functions/api.md
- Functions configuration (default limits table): https://docs.netlify.com/build/functions/configuration.md
- Background Functions: https://docs.netlify.com/build/functions/background-functions/
- Functions usage and billing: https://docs.netlify.com/build/functions/usage-and-billing.md
- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs.md
- Environment variables overview: https://docs.netlify.com/build/environment-variables/overview.md
- Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting.md
- Lambda compatibility (search excerpt, legacy streaming limit): https://docs.netlify.com/build/functions/lambda-compatibility/

### Claude API
- Models overview (via docs index): https://platform.claude.com/docs/en/models/overview
- Streaming (search excerpt): https://platform.claude.com/docs/en/build-with-claude/streaming
- Stop reasons / tool use loop (search excerpt): https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
- Using the Messages API (search excerpt): https://platform.claude.com/docs/en/build-with-claude/working-with-messages
- Tool use overview (search excerpt): https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview

### GitHub
- REST: repository contents (create or update file contents; fine-grained token permissions): https://docs.github.com/en/rest/repos/contents

### Accessibility law
- ADA.gov fact sheet on the Title II web rule: https://www.ada.gov/resources/2024-03-08-web-rule/
- ADA.gov first steps and deadlines: https://www.ada.gov/resources/web-rule-first-steps/
- Federal Register IFR (April 20, 2026): https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web

## 2. Discrepancies and caveats found

| Item | Detail |
|---|---|
| Netlify streaming limit | Functions API reference: **60 s / 20 MB**. Lambda-compatibility page: **10 s** (legacy format). Treat 60 s as correct for the modern handler; benchmark. |
| Calendly free-plan booking | API works on Free, but `POST /invitees` is capped at **5/day**. "Works on Free" is true yet misleading for production. |
| Calendly reschedule | **No API endpoint**; only `reschedule_url`. |
| Google Forms | Default-unpublished since June 30, 2026; no response-submit method found. |
| Netlify env-var scopes | Pro/Enterprise only. On lower plans, secrets are visible to the build too. |
| iOS push | MDN table shows Push API from iOS 16.4; footnote text (home-screen requirement) not read. |
| Agent-file format | `.claude/agents` frontmatter details come from Claude Code convention, not re-verified here. |

## 3. Claims marked [U] to verify before building

1. Calendly: invitee object's full field list; behavior of unmatched `questions_and_answers`; whether `POST /invitees` is idempotent; multi-host/collective event support under the college's plan; any API for multi-candidate times or polls (none found).
2. Google: whether a service account can read responses of a form shared with it; consent-screen verification for internal domain apps; Pub/Sub push wiring.
3. Netlify: availability of password protection / team login protection / Secrets Controller on the college plan; `included_files`-style bundling of `.claude/agents`; env-var change → redeploy requirement; Netlify Database.
4. GitHub: org policy on fine-grained PATs; branch-protection interaction; multi-file atomic commits via Git Data API.
5. Anthropic: workspace spend-limit setting name and location; SDK behavior for long non-streaming requests.
6. Policy/legal: Florida public-records handling of guest submissions; university rules about sending guest data to an AI vendor; which ADA population bucket and internal accessibility standard applies; Apple review guideline text for wrapped web apps.

## 4. Open questions for the owner (Media Relations)

1. **Calendly plan and admin:** Which plan does the college have (Free / Standard / Teams / Enterprise)? Who can create the PAT and is there a service account? Do the two shows already have event types, hosts and availability rules?
2. **Room model:** Who holds the room, and where does its calendar live (Outlook, Google, a booking system)? What's the **room number** source of truth (the project README says the app should "confirm timing, room number")? Is manual producer confirmation acceptable for v1?
3. **Who confirms?** One producer, a shared inbox, or the Dean's assistant? Notifications by email: which sender/provider is approved (no email service has been researched)?
4. **Guests:** Do alumni and external partners need accounts, or is a no-login request + tokenized link acceptable? Any identity verification needed for internal-only guests?
5. **Netlify:** Plan (credit-based vs legacy), custom domain (needed for cookie scope flexibility), team members, existing site?
6. **GitHub:** Is `main` protected? Should approved agent commits go live immediately, or land on a branch/preview first? Who owns the bot account/PAT?
7. **Console users:** how many people, and is a shared password acceptable for v1?
8. **Anthropic account:** Which org/workspace owns the key, and what monthly budget cap?
9. **Compliance:** Records-retention rules, AI-use policy, accessibility office contact.
10. **Google Forms:** Is there a mandate to use Forms (e.g. an existing form/Sheet staff rely on)?
11. **Branding:** names, logos, colors, the Dean's voice guide for script prompts.

## 5. Repository state at time of research

The repo contained only a `README.md` and no `.claude/agents/` directory, so the agent roster described in doc 06 does not exist yet. Documentation is the first commit; no application code has been written.
