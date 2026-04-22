# Journey Experiments

This document tracks the production-safe experiment keys wired into the member journey and concierge workspace.

## Principles

- Use the canonical backend experiment tables and assignment logic.
- Keep member-facing context safe: no internal keys, no operator-only notes, no hidden counterpart detail.
- Log exposures and outcomes idempotently.
- Prefer persisted product truth over synthetic success events.

## Active Registry

### `warm_intro_guidance_v1`

- Audience: member-safe
- Assignment unit: `user`
- Variants:
  - `control`
  - `affirming_bridge`
  - `direct_open`
- Exposure surfaces:
  - `dashboard_overview_warm_intro`
  - `dashboard_matches_warm_intro`
  - `dashboard_messages_warm_intro`
- Durable outcomes:
  - `intro_guidance.viewed`
  - `intro_guidance.responded`
  - `intro_guidance.chat_started`

### `conversation_reengagement_v1`

- Audience: member-safe
- Assignment unit: `user`
- Variants:
  - `control`
  - `gentle_reconnect`
  - `plan_forward`
- Exposure surfaces:
  - `dashboard_overview_conversation_momentum`
  - `dashboard_matches_conversation_momentum`
  - `dashboard_messages_conversation_momentum`
- Durable outcomes:
  - `conversation_reengagement.reengaged`
  - `conversation_reengagement.plan_ready`

### `proposal_assist_v1`

- Audience: member-safe
- Assignment unit: `user`
- Variants:
  - `control`
  - `light_bridge`
  - `specific_proposal`
- Exposure surfaces:
  - `dashboard_overview_plan_readiness`
  - `dashboard_matches_plan_readiness`
  - `dashboard_messages_plan_readiness`
- Durable outcomes:
  - `proposal_assist.responded`
  - `proposal_assist.plan_confirmed`

### `chemistry_rerank_v1`

- Audience: operator-only
- Assignment unit: `user`
- Variants:
  - `control`
  - `assist`
- Exposure surfaces:
  - `matches_curated_slate`
- Durable outcomes:
  - `chemistry_rerank.applied`
  - `chemistry_rerank.match_opened`
  - `chemistry_rerank.chat_started`
  - `chemistry_rerank.plan_ready`
  - `chemistry_rerank.plan_confirmed`
  - `chemistry_rerank.follow_through_positive`
- Guardrails:
  - chemistry stays optional, additive-only, top-window bounded, and never a hard gate
  - no raw chemistry vectors, embeddings, or public chemistry score are exposed anywhere
  - low-confidence, stale, opted-out, control, and unavailable states all preserve the baseline curated order
- Internal evaluation readouts:
  - `/api/admin/experiments/chemistry-rerank/evaluation`
  - `/admin/ops` chemistry rerank evaluation card
  - sourced only from cached member-safe slate summaries plus experiment assignment/exposure/outcome counts
  - tuning surfaces the live top-window, score-delta, staleness, confidence, and max-boost guardrails so operators can tighten the feature without widening it into a general analytics project
  - route contract coverage locks admin gating, populated payload shape, empty states, and the absence of raw chemistry internals
- Success signals:
  - applied remains a minority of eligible candidates
  - assist shows healthier downstream match-opened / chat-started / plan-ready / plan-confirmed / positive follow-through counts than control
  - safe reason and confidence breakdowns stay dominated by `not_available`, `control`, or bounded low-signal holdouts rather than large applied counts

### `concierge_queue_strategy_v1`

- Audience: operator-only
- Assignment unit: `user`
- Variants:
  - `control`
  - `intro_conversion_priority`
  - `follow_through_priority`
- Exposure surfaces:
  - `admin_concierge_workspace`
- Durable outcomes:
  - `concierge_queue_strategy.action_saved`
  - `concierge_queue_strategy.action_claimed`
  - `concierge_queue_strategy.action_completed`

## Notes

- Member routes only render copy-family hints such as balanced, affirming, direct, gentle, plan-forward, light, or specific framing.
- Chemistry rerank is private, optional, and bounded: it can lightly assist curated ordering when both sides already opted in and high-confidence chemistry truth is present, but it never becomes a public score or a hard gate.
- Chemistry evaluation readouts are internal-only and exist to tune or tighten the feature, not to create a second ranking system or expose member-facing chemistry metrics.
- Operator routes can inspect experiment key, variant/copy family, latest exposure, and latest durable outcome in the concierge workspace.
- `/api/admin/experiments/journey/readout` provides an operator-only aggregate readout for the shipped journey experiments: active/inactive state, variants, assignment counts, exposure counts, outcome counts, and latest sanitized exposure/outcome signal.
- `/admin/ops` renders that readout as decision context only. Operators should use it to understand which guidance family or queue treatment they are seeing, not as public product scoring, member-facing rationale, or an automation trigger.
- Concierge decision-quality checks interpret experiments and chemistry alongside live journey truth. If safety, stale context, recovery, or unresolved mutual alignment conflicts with an experiment variant, live operator judgment wins.
- Operator draft calibration uses the decision-quality state to choose a bounded posture: direct-but-reversible when the next step is clear, clarify-or-hold for mixed signals, fresh-intent confirmation for stale context, support-first for safety, and soft scaffolding when human judgment should decide timing.
- The readout deliberately omits user IDs, raw event metadata, raw chemistry internals, embeddings, vectors, and counterpart-private detail. Malformed or missing telemetry should collapse to zero/empty state instead of blocking the operator page.
- This layer is deliberately not a general analytics dashboard, scheduler, or outbound messaging system.
