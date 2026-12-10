---
name: beats-json-review
description: "Checklist for reviewing changes to config/beats.json: valid JSON, 12 beats with doc-02 IDs, quoted phrases, no tragedy terms. Use when a beats change is proposed."
user-invocable: false
---

# Reviewing a beats.json change

1. Parse the JSON. It must have exactly the 12 beat IDs from docs/02-news-data-gdelt.md.
2. Multi-word phrases are quoted in the GDELT query (the builder does this; check none are pre-quoted twice).
3. No sensitivity terms (deaths, shooting, disaster victims) as *positive* phrases. Those belong in the exclude list.
4. ≤5 GDELT requests per scan after the change (group A/B batching).

See `reference.md` in this folder for the full ID list (supporting file, loaded only when needed).
