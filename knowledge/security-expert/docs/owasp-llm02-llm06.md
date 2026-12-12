# OWASP LLM02 sensitive information disclosure and LLM06 excessive agency (for Ruby)

Sources (retrieved 2026-12-12):
- https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/
- https://genai.owasp.org/llmrisk/llm062025-excessive-agency/

## LLM02: sensitive information disclosure
- LLM output can leak PII, confidential business data, credentials or system configuration.
- System-prompt restrictions help, but **can be bypassed** by prompt injection.
- Mitigations:
  - Sanitise and redact data before it reaches the model.
  - Use least-privilege access to data sources and restrict which sources the model sees.
  - Hide the system preamble.
  - Don't leak details through error messages.
  - Be transparent with users about retention.

## LLM06: excessive agency
- Root causes:
  - **excessive functionality** (tools the job doesn't need);
  - **excessive permissions** (e.g. write when read would do);
  - **excessive autonomy** (high-impact actions without human approval).
- Mitigations:
  - Minimise extensions and their functions, and avoid open-ended tools like "run shell" or "fetch any URL".
  - Give tools minimal permissions, in the user's own context.
  - **Require human approval for high-impact actions.**
  - **Complete mediation:** enforce authorization downstream, never by trusting the LLM.
  - Sanitise inputs and outputs.
  - Log activity and rate-limit actions.
- OWASP's mailbox example matches our design: read-only access, and "require the user to manually review and hit 'send' on every mail drafted".

## For News Pitch Desk (how the design maps)
- **No send tool:** the app drafts pitches and the owner sends every one from their own mail. Only digests go out, and only to the owner.
- **One console tool,** `propose_change`. It can only *propose* edits to allow-listed paths, and the server re-checks the allow-list. The model's say-so is never enough.
- **Human gate:** a commit happens only when the owner reads the full diff and clicks **Approve**.
- **Least privilege:** the GitHub fine-grained token covers one repo, with Contents read/write only.
- **LLM02:**
  - Faculty and reporter contact details are not sent to Claude unless a draft needs them. The draft uses the expert's *name* and *topic*, and the owner adds contact info in Mail.
  - The console never gets Blobs contents.
