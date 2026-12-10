# News Pitch Desk
A mobile-friendly web app (PWA on Netlify) for a college of business media relations office. It watches breaking business news on chosen beats (supply chain, ports, economy, inflation, dynamic pricing, marketing tactics, tourism, hospitality, real estate, housing, commercial real estate, banking), finds a news angle, matches faculty experts, suggests the reporters covering the story, drafts pitches on demand, and emails a morning and afternoon digest of opportunities.

> This repository began as a podcast booking app (`podcast-booking`), pivoted and was renamed `news-pitch-desk` on 2026-12-10; old GitHub links redirect. The original research is in [`docs/archive/`](docs/archive/README.md).

## Documentation
Research and architecture context for the agent team lives in [`docs/`](docs/README.md): the newsjacking use case, GDELT news data and beats, FAU faculty upload and reporter discovery (with the national outlet list), email alerts, PWA installability and push alerts, Netlify architecture, the Agent Console and its security model, long-running jobs, and testing/accessibility.

## Agent team
The 12 expert agents that design, build, test and deploy the app live in `.claude/agents/`, their 20 shared skills in `.claude/skills/`, and the team guide in [`CLAUDE.md`](CLAUDE.md). The orchestrator runs the experts in parallel and routes every handoff. Each agent reads its own knowledge folder in [`knowledge/`](knowledge/README.md) (notes from official docs plus tested worked examples) before it answers.
