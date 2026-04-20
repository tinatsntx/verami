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
- Operator routes can inspect experiment key, variant/copy family, latest exposure, and latest durable outcome in the concierge workspace.
- This layer is deliberately not a general analytics dashboard, scheduler, or outbound messaging system.
