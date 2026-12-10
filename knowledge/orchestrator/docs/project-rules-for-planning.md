# Project rules the orchestrator must plan around

Sources: this repository: [CLAUDE.md](../../../CLAUDE.md), [docs/expert-roster.md](../../../docs/expert-roster.md), [docs/10-sources-and-open-questions.md](../../../docs/10-sources-and-open-questions.md) (recorded decisions 2026-12-10).

- **The app never sends a pitch.** It drafts. The owner sends every pitch from their own email. Digests go only to the owner.
- **Approve commits straight to `main`.** It happens only after the owner reads the full diff, and Netlify's one-click rollback is the undo.
- **Netlify Free plan:**
  - 2 rate-limit rules
  - no env-var scopes
  - scheduled functions get 30 s, background functions 15 min
- **Fine-grained token**, this one repository only, Contents read/write.
- **GDELT replaces Open-Meteo.** There is no weather or rip-current feature (link to weather.gov if the topic arises).
- **Never newsjack tragedy.**
- Faculty contacts and reporter notes live in Blobs behind the login.
- Report to the owner in **plain, non-technical language**, and keep `docs/status.md` current.
