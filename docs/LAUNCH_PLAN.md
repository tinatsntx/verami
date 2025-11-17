# Launch Readiness & Rollout Plan

## Staged enablement

1. **Stage 1 – Dev:** Enable all feature flags; run chaos/load tests.
2. **Stage 2 – Staging:** Enable `opening_moves_v1`, `incognito_mode_v1`, `webrtc_calls_v1`.
3. **Stage 3 – Staging:** Enable `ai_only_idv_v1` for 10% of signups in target locales.
4. **Stage 4 – Prod:** Ramp `opening_moves_v1` 10% → 50% → 100% while monitoring nudges funnel.
5. **Stage 5 – Prod:** Enable `webrtc_calls_v1` + `incognito_mode_v1` once SLOs met.
6. **Stage 6 – Prod:** Enable `ai_only_idv_v1` region-by-region; monitor appeals.
7. **Optional:** Ramp `masked_pstn_v1` and `whatsapp_concierge_v1` after concierge coverage.

## Kill switches

- Set `KILL_SWITCH_<FLAG>=true` and restart API to force-disable without DB writes.
- Otherwise, update the `featureFlag` row (`enabled=false`, `rollout=0`).

## Experiments

- Document each ramp in the Experiment registry; ensure `status` transitions `draft -> running -> paused` as needed.

## Acceptance tests and chaos drills

- Opening moves, incognito, WebRTC, IDV, masked PSTN, guardrails, analytics – run via `npm run test --workspace packages/api`.
- Chaos: simulate TURN outage (see `tests/turnFallback.test.ts`) + DB failover mock.
- Load: run `scripts/sim/run.ts` to create burst of matches + concierge messages.
