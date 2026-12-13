# Knowledge: security-expert

OWASP session management, CSRF, CSP, path traversal, LLM01 prompt injection; GitHub fine-grained tokens.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/security-expert.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/github-fine-grained-pat.md`](docs/github-fine-grained-pat.md): GitHub fine-grained personal access tokens
- [`docs/owasp-csp-and-path-traversal.md`](docs/owasp-csp-and-path-traversal.md): OWASP: Content Security Policy and Path Traversal
- [`docs/owasp-csrf.md`](docs/owasp-csrf.md): OWASP CSRF Prevention
- [`docs/owasp-llm01-prompt-injection.md`](docs/owasp-llm01-prompt-injection.md): OWASP Top 10 for LLM Apps: LLM01 Prompt Injection
- [`docs/owasp-llm02-llm06.md`](docs/owasp-llm02-llm06.md): OWASP LLM02 sensitive information disclosure and LLM06 excessive agency (for Ruby)
- [`docs/owasp-logging.md`](docs/owasp-logging.md): OWASP logging: what to log and never log (for Ruby)
- [`docs/owasp-password-storage.md`](docs/owasp-password-storage.md): OWASP password storage (for Ruby)
- [`docs/owasp-session-management.md`](docs/owasp-session-management.md): OWASP Session Management (owner login)

## examples/

- [`examples/allowlist.mjs`](examples/allowlist.mjs): Console path allow-list (docs/07-agent-console-security.md §5). Deny wins. Decode once, normalise, then match.
- [`examples/allowlist.test.mjs`](examples/allowlist.test.mjs)
- [`examples/csrf.mjs`](examples/csrf.mjs): CSRF guard for state-changing routes: Fetch Metadata → Origin fallback → signed token in a custom header.
- [`examples/csrf.test.mjs`](examples/csrf.test.mjs)
- [`examples/password-hash.mjs`](examples/password-hash.mjs): Owner password hashing with Node's built-in scrypt at OWASP minimums.
- [`examples/password-hash.test.mjs`](examples/password-hash.test.mjs)
- [`examples/session-cookie.mjs`](examples/session-cookie.mjs): Session ID + cookie per OWASP: CSPRNG ≥128 bits (we use 256), __Host- prefix, Secure, HttpOnly, SameSite=Strict; plus the single-use step-up token for Approve.
- [`examples/session-cookie.test.mjs`](examples/session-cookie.test.mjs)

## Run the examples

From the repository root:

```bash
node --test knowledge/security-expert/examples/allowlist.test.mjs
node --test knowledge/security-expert/examples/csrf.test.mjs
node --test knowledge/security-expert/examples/session-cookie.test.mjs
node --test knowledge/security-expert/examples/password-hash.test.mjs
```
