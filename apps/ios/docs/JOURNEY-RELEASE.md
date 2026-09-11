# Verami journey release evidence

This branch preserves the website logo and indigo/coral palette. "10×" is a product ambition, not a measured claim.

## Increment 1: onboarding and profiles

Native seven-step, server-resumable intake preserves unedited website answers. Explicit consents, profile preview, photo gallery, secure verification browser, and neutral relationship reflections. Passed 20 native tests on iPhone Air Simulator in `TestResults/JourneyOnboarding.xcresult`.

## Increment 2: conversations and Vera

Connections has independent cursor pagination and search. Message and Vera histories load newest first and page backwards. Client request identifiers make retries duplicate-safe. Protected account-scoped drafts preserve pending text and identifiers and are erased at sign-out. Foreground authenticated SSE replays missed events, refreshes authorized data, and reconnects with bounded backoff. A polling fallback refreshes while the stream rollout flag is off.

Typed Vera cards preserve existing concierge surface flags, persist under AgentSuggestion, emit domain audit events, and follow existing export/deletion coverage. They can populate an editable message or profile draft; they never write another member's inbox or modify a profile automatically. Server-authorized member context and recent messages inform the four existing modes. Deterministic tests exercise newest history, request deduplication, flags, privacy, and audit creation. Live-model quality evaluation remains required before launch.

APNs uses session-bound device registration, category preferences, generic notification text, and a durable retry queue processed by the existing worker. Before each delivery the worker rechecks preferences, token ownership, session validity, and bidirectional blocking under the member-pair lock. Blocking cancels pending jobs. Already accepted APNs deliveries cannot be recalled; opening one always refreshes authorized data. Jobs expire after 24 hours and at most six attempts. Device tokens and refresh credentials are excluded from account exports; delivery metadata is included.

## Deployment order

1. Apply `202609100003_mobile_journey` after earlier branch migrations. It adds tables, nullable request identifiers, and indexes; it does not replace website data. For large live message tables, schedule index creation appropriately and measure lock duration on a staging copy first.
2. Deploy API and worker together with `NATIVE_JOURNEY_ENABLED=false` and `NATIVE_PUSH_ENABLED=false`. Verify existing website journeys.
3. Enable the native journey flag in staging. SSE is authenticated with headers, capped at three connections per member, and expires with the access token. Reverse proxy buffering must be disabled and idle timeouts must allow heartbeats.
4. Configure APNS_TEAM_ID, APNS_KEY_ID, APNS_PRIVATE_KEY, and APNS_BUNDLE_ID on the worker/API. Enable push in staging. Sign a physical build with the Push Notifications capability. Debug uses the development entitlement/sandbox APNs; Release/TestFlight uses production.
5. Request notification permission only after the member chooses the connection notification prompt or settings. Denial leaves in-app conversations available. Validate denied, revoked, background, and expired-session cases on devices.

## Release gates still required

Two staging accounts must complete signup, verification, both-sided messaging, date changes, acceptance, cancellation, and private follow-up. Test real APNs delivery, background/foreground recovery, poor connectivity, photo scrolling, VoiceOver, Reduce Motion, and the largest accessibility text on small and large physical iPhones. Apple signing, signed TestFlight upload, live-model evaluations, and production approval remain required. A simulator build or unsigned archive is not a production release.

Use the existing journey outcome events to establish onboarding completion, reciprocal conversation, mutually agreed plans, and private positive-date baselines. Report cohort sizes and time windows before making improvement claims. Begin the Texas rollout only after staging and TestFlight acceptance.

Increment 2 local verification: 34 backend tests passed across mobile journey, native Vera, dashboard regression, and native session/privacy suites; backend typecheck/build and affected-file lint passed. All 23 native tests passed on iPhone Air Simulator in `TestResults/JourneyConversationsVerified.xcresult`. An earlier onboarding navigation test failed intermittently; the focused rerun and subsequent complete run both passed. The test now captures the opened onboarding screen for diagnosis.
