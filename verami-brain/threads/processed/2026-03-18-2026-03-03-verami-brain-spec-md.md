# Verami Brain Spec Thread (Captured)

Date: 2026-03-03
Source: User planning discussion

## High-level goals

Build an autonomous Verami CTO workflow that:
- captures ideas from chat threads/docs
- extracts implementation tasks
- compares against repository state
- creates GitHub issues
- keeps a live roadmap and implementation board

## Requested systems

1. Thread Implementation Tracker
- Ingest ChatGPT threads, Notion notes, Codex prompts, GitHub issues, markdown notes
- Index each thread with topic/status metadata

2. Task extraction
- Convert thread content to structured tasks
- Include feature, files affected, implementation instructions, and priority

3. Repo gap analysis
- Detect implemented / partial / missing against apps/packages/routes/env/config

4. Dashboard / reports
- Show TODO, partial, done with source thread references

5. Idea -> Task -> Implementation pipeline
- Thread summary -> task extraction -> issue creation -> Codex implementation -> close issue

6. Verami Brain button
- One-click ChatGPT thread capture into repo inbox

7. Idea Radar
- Track Reddit/X/competitor/news signals and convert to backlog opportunities

8. Growth Radar
- Detect growth opportunities, communities, influencer angles, campaign ideas

9. Liquidity Engine (Dallas pilot)
- Cluster-based launch strategy
- Gender/activity density monitoring
- Invite waves + activation logic

10. Cold Start Experience Engine
- Ethical early-experience design:
  - curated match drops
  - invite waves
  - concierge intros
  - conversation helpers

## Priority implementation asks

- Build the actual automation pipeline now.
- Ensure ideas from threads do not get lost.
- Integrate with GitHub issue flow.
- Keep human approval for final merges/deploys.
