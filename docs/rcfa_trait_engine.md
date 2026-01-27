# RCFA Trait Engine

This document describes the Relationship Compatibility & Functioning Assessment (RCFA) integration.
It is **non-diagnostic** and intended for consumer matching support only.

## Guardrails
- No clinical or diagnostic language is shown to users.
- No medical, mental health, trauma, or protected-class traits are collected or scored.
- Trait names are never shown during item administration.
- Scoring keys remain server-side only.
- Matching output is a **multi-dimensional vector**, not a single compatibility score.
- Deal-breaker flags are only based on explicit stated preferences.

## Inputs
Server reads assessment files from:
- `config/rcfa/rcfa_v1/participant_view.json`
- `config/rcfa/rcfa_v1/scoring_key.json`

If these files are missing, the API returns a clear configuration error.

## Outputs
### Individual profile
- Big Five constructs
- Attachment anxiety & avoidance
- Relationship process constructs (emotion regulation, conflict repair, empathy, trust, commitment orientation)
- Validity report with interpretability gating

### Pair compatibility
Compatibility is returned as a vector of 6-10 labeled dimensions with neutral explanations:
- Foundational Fit (explicit preferences only)
- Process Fit (stress regulation, conflict repair, closeness-space fit, empathy, trust)

## Validity gating
Each session computes:
- `data_quality_score` (0-100)
- `interpretability`: `INTERPRETABLE`, `CAUTION`, or `NOT_INTERPRETABLE`

If `NOT_INTERPRETABLE`, RCFA results are stored but excluded from match ranking.

## Feature flags
Feature flags are server-side:
- `FEATURE_RCFA_ENABLED`
- `FEATURE_RCFA_MATCH_RANKING_ENABLED`
- `FEATURE_RCFA_EXPLANATIONS_ENABLED`

These allow staged rollout without changing client behavior.


