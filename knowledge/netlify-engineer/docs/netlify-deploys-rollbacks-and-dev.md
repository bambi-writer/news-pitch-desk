# Netlify deploys, rollbacks and local dev (for Flint)

Sources (retrieved 2026-12-12):
- https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/
- https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/

## Deploys and rollbacks
- Every deploy is versioned and has its own permalink.
- **Rollback:** open any earlier successful deploy and click **Publish deploy**. Nothing rebuilds; it is instant.
- **Lock to stop auto publishing:** Netlify still builds new deploys but doesn't publish them. Unlock to resume.
- **Skip a deploy:** put `[skip ci]` or `[skip netlify]` in the commit message. For several commits pushed together, it goes in the latest one. The next normal push deploys everything.
- **Retention:** deploys are deleted after 30 days on Free. The published deploy, the latest successful production deploy and the latest per branch are kept.
- Environment variables set in the UI, CLI or API reach Builds, Functions and Runtime. **Variables set in `netlify.toml` are not available to Functions at runtime.**

## Local dev
- `netlify dev` runs a local proxy with redirects, headers, environment variables and Functions. The project must be linked first (`netlify link`).
- It uses env vars from the `dev` or `all` contexts, or `--context production`. Locally, env vars apply to all scopes.
- `netlify dev:exec <cmd>` runs a command with the same environment.
- Override detection with a `[dev]` block in `netlify.toml` (`command`, `targetPort`, `port`, `publish`, `framework = "#static"`).
- The default port is 8888. Optional `[dev.https]` takes a cert and key.

## For News Pitch Desk
- **Undo** for a bad Approve is Netlify rollback, the recorded decision. Afterwards, ask the owner whether to also revert the commit on `main`. Otherwise the next deploy brings the bad change back.
- **Docs-only Approves** (e.g. editing `docs/` text) can use `[skip netlify]` to save 15 credits. This needs the owner's OK and Ruby's review of the commit-message logic [U].
- Local dev uses `.env` files that are **never committed**, and test keys only.
