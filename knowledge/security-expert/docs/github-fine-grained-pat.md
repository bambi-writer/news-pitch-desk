# GitHub fine-grained personal access tokens

Source (retrieved 2026-12-10): https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens

- Fine-grained tokens are limited to one **resource owner** and, optionally, **only selected repositories**, with per-permission levels (`read`, `write`, `admin`).
- Choose the **minimal permissions**. For us that is **Contents: read and write** on `bambi-writer/news-pitch-desk` only. "Metadata: read" is added automatically.
- Give **no Workflows** permission, so the token can't edit `.github/workflows`. (The contents PUT endpoint only needs Workflows write for workflow files.)
- **Expiration:**
  - Choose one. The pre-filled URL parameter `expires_in` accepts 1–366 days and defaults to 30.
  - GitHub removes tokens unused for a year.
  - We use 90 days with a calendar reminder to rotate.
- Organisations can require approval for fine-grained tokens. Until approved, the token is `pending` and can only read public resources.
- Treat the token like a password:
  - Store it only in the Netlify env var `GITHUB_TOKEN`.
  - Never log it.
  - Revoke it at once if exposed (Settings → Developer settings → Fine-grained tokens).
