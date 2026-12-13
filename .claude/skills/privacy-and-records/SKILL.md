---
name: privacy-and-records
description: "Handling faculty, reporter and owner data minimally and safely at a public university. Use when storing, displaying, emailing or exporting any personal data."
user-invocable: false
---

# Privacy and records

- **Faculty (uploaded FAU directory):** names, titles, departments, expertise, profile URL; optional FAU email/phone. Stored only in Blobs behind the login (a `super_admin` account); never in the repo, logs or emails. `mediaReady` defaults to false; inform faculty and honour opt-outs.
- **Reporters:** public professional info only (name, outlet, bylines, beats). **No scraping or storing emails, phone numbers or social profiles.**
- **Accounts:** Supabase Auth holds account emails (and Google profile basics) plus the `profiles` role; nothing else. Supabase sends confirm/reset emails to the account holder (owner to confirm this exception). Project region and university data policy are an **open question [U]**. Audit actor = user UUID + role, never email.
- **Owner notes** on reporters may be public records at a public university **[U]**: keep them professional; offer export and deletion.
- Respect robots.txt and paywalls when reading article pages; store no article full text.
- Logs and audit entries: no secrets, cookies, emails or phone numbers; hash IPs.
- Secrets only in Netlify env vars; on the Free plan they are visible to builds, so builds must never print env.
- Check the university's AI-use and records policies before using real faculty data in a class demo **[U]**.
