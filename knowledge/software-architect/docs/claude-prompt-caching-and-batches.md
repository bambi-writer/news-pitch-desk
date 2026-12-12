# Claude prompt caching and Message Batches (for Onyx)

Sources (retrieved 2026-12-12):
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- https://platform.claude.com/docs/en/build-with-claude/batch-processing

## Prompt caching
- Opt in with `cache_control: {"type":"ephemeral"}`, either:
  - at the top level (automatic caching), or
  - on individual blocks (explicit breakpoints, up to 4).
- The cache covers the prefix `tools` → `system` → `messages` up to the marked block. Anything that changes earlier in the prefix (a timestamp, a reordered tool) breaks the cache.
- The default lifetime is **5 minutes**, refreshed free on each hit. A 1-hour lifetime costs more.
- Prices per million tokens:

  | Model | Base input | 5-minute cache write | 1-hour cache write | Cache hit | Output |
  |---|---|---|---|---|---|
  | Haiku 5.5 (prompts ≤100k) | $0.10 | $0.125 | $0.20 | $0.01 | $0.50 |
  | Sonnet 5.5 | $2 | $2.50 | $4 | $0.10 | $10 |
  | Opus 5.5 | $4 | $5 | $8 | $0.20 | $20 |

  Cache hits on Opus and Sonnet 5.5 cost 0.05× input; other models cost 0.1×.
- Each breakpoint looks back at most **20 blocks** for an earlier cache entry. Put the breakpoint on the last block that is identical across requests.
- There is a minimum cacheable prompt length per model. Check the page before relying on caching for short prompts [U: exact minimum for Haiku 5.5 not captured].

## Message Batches
- **50% off** standard prices. Per million tokens: Sonnet 5.5 is $1 in / $5 out, Opus 5.5 is $2 / $10, and Haiku 5.5 is $0.05 / $0.25 for prompts up to 100k.
- Up to 100,000 requests or 256 MB per batch. Most batches finish within 1 hour, and every batch ends within 24 hours. Results stay available for 29 days.
- Each request needs a `custom_id` (1–64 characters: letters, digits, `-` and `_`). Results come back as one file, not a stream.

## For News Pitch Desk
- **Story scoring (Haiku, every ingest run):**
  - Keep the rubric, beats and outlet tiers in one **stable system block** with `cache_control`, and put the story last.
  - Runs are 30 minutes apart, longer than the 5-minute cache. So the cache only helps *within* one run that scores many stories. Measure `cache_read_input_tokens` before assuming savings.
- **Batches don't fit the live path:** a scheduled function has 30 s and a background function 15 min, but a batch can take up to 24 h. A possible use is the **Sunday Wrap-up**: submit Saturday night, collect Sunday before 17:00 ET. That needs a separate collect step, and Flint must confirm the extra scheduled function fits the Free plan.
