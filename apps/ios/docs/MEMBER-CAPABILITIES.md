# Verami member capabilities

## Increment 1: preferences and availability

The native You tab includes a persistent preferences editor for completed members. Explicit Save and Cancel, protected account-specific drafts, and stale-version recovery preserve member control. Political preferences require explicit consent; withdrawing it clears active matching fields and submitted-intake copies. Preference changes update future matching data without cancelling conversations or dates.

GET/PATCH /v1/me/preferences exposes only editable fields and an opaque revision. Updates merge into Preferences, ValuesMap and existing submitted intake records in one member-locked transaction. Shared intake normalization remains the source of truth. Website quick-profile edits take the same lock before reading existing values. Completed-intake resubmissions that change settings require the current preferences revision in If-Match while the rollout flag is enabled, so an old intake page cannot overwrite newer settings. Existing first submissions remain compatible. No schema migration is required.

Enable NATIVE_MEMBER_SETTINGS_ENABLED only after API deployment and staging acceptance. The native configuration advertises availability. Earlier clients ignore this additive flag; the website continues to read the shared records.

Verification: 44 backend tests passed across preference integration, intake persistence/verification, and dashboard regression. All 21 native unit/network checks passed; the preference save/discard UI scenario passed after moving its confirmation into a persistent banner. Backend typecheck, affected-file lint, and simulator build pass. Test evidence is in TestResults/MemberPreferences.xcresult and TestResults/MemberPreferencesUI.xcresult.

Release remains gated on two-account staging, signed physical-device testing, APNs, live Vera evaluation, TestFlight acceptance, and production approval. No production deployment or device acceptance is implied by local tests.
