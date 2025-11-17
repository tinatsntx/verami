# Feature Rollback Playbook

1. **Identify the flag.** Every launchable feature has a corresponding flag (`opening_moves_v1`, `incognito_mode_v1`, `webrtc_calls_v1`, `ai_only_idv_v1`, `masked_pstn_v1`, `whatsapp_concierge_v1`, `sms_concierge_v1`, `rcs_v1`).
2. **Kill switch order of operations**
   - Check for an environment override (see README) – set `KILL_SWITCH_<FLAG>=true` and reload the process for immediate disablement.
   - If slower ramp is acceptable, update `feature_flag` row (`enabled=false`, `rollout=0`).
3. **Verify.** Call `GET /flags` to confirm the flag is disabled and inspect dependent services (web, mobile, concierge).
4. **Rollback code if necessary.** If schema changes are involved, use the reversible Prisma migration down-scripts recorded in `/docs/PRIVACY_CENTER.md` and redeploy.
5. **Communicate.** Announce in `#verami-ops` which flag was flipped, the reason, and any customer impact.
