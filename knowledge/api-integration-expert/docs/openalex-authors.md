# OpenAlex authors API (optional faculty enrichment, for Jade)

Source (retrieved 2026-12-12): https://help.openalex.org/data/authors/ (redirected from docs.openalex.org/api-entities/authors)

- Endpoint: `https://api.openalex.org/authors/{id}` (e.g. `A5023888391`), or list and search `https://api.openalex.org/authors?search=...&filter=...`.
- **A profile is built from its works.** Names, affiliations, topics and citation counts are all derived from the works linked to the profile, so a wrong work brings a wrong institution with it.
- Useful fields:
  - `display_name`, `display_name_alternatives`;
  - `orcid` (only about 1 in 10 profiles has one);
  - `last_known_institutions` (with `ror`);
  - `affiliations` (about the last 10 years);
  - `topics` (ranked, each with a count);
  - `works_count`, `cited_by_count`, `summary_stats.h_index`;
  - `works_api_url`.
- Filters include `last_known_institutions.lineage:<institution id>`, `topics.subfield.id:<id>` and `has_orcid:true`.
- Disambiguation can merge two people into one profile or split one person across several. **Matching on name alone is unreliable.**

## For News Pitch Desk
- Optional and off by default. Use it only to *suggest* extra topics for an expert the owner already uploaded. The match key must be ORCID, or name plus FAU institution ID. The owner confirms before anything is saved.
- Never import contact details from OpenAlex. Expert records stay in Blobs.
- FAU's OpenAlex institution ID still needs confirming before use [U].
