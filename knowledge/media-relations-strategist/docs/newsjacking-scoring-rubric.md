# House scoring contract (internal; from docs/01-use-case-newsjacking.md §5–6)

Source: this repository, [docs/01-use-case-newsjacking.md](../../../docs/01-use-case-newsjacking.md) §5 "Scoring" and §6 "Alerts" (owner decisions of 2026-12-10). This is our own method, not an outside standard.

## What Haiku returns per story (strict JSON)
- `beat` is one of the 12 beat IDs in `beats.json` (docs/02-news-data-gdelt.md).
- `newsjack_score` is an integer, 0–100.
- `angle` is one sentence the owner could pitch.
- `why_now` is `spike | breaking | scheduled | evergreen`.
- `florida_hook` is optional local relevance, or `""`.
- `sensitivity` is `none | caution | avoid`. `avoid` covers deaths, disasters, tragedy, layoffs at the university, etc.
- `reason` is a short justification the owner can read.

## Ranking
**Combined rank = model score × freshness decay × spike boost × (national outlet coverage ? 1.2 : 1)**

- `sensitivity: "avoid"` is **never alerted**. The model is told to **flag rather than spin**.
- `caution` stories can appear, but carry a visible note.
- Highlight at the top of a digest when:
  - the beat is spiking, or
  - a *Cultivating* reporter covered the story, or
  - the score is ≥ 90.

[U: proposal, not yet an owner decision; the owner can tune these in Alerts settings]
- Freshness decay: 1.0 under 6 hours, 0.8 at 6–24 hours, 0.5 at 24–48 hours, 0.2 after.
- Spike boost: 1.15.
- Digest threshold: rank ≥ 60.

## What a good score looks like (calibration anchors)
- **90+:**
  - breaking national story
  - a faculty member whose own research is on point
  - a clear Florida hook
  - e.g. port congestion at PortMiami during a tariff deadline
- **60–80:** a solid national trend with a good expert but no fresh data, e.g. holiday returns.
- **Below 40:** the angle would repeat what every outlet already has, or no expert fits.
- **0 with `avoid`:** any story about deaths, disaster victims or personal tragedy, *however* strong the business angle.
