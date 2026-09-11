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

## Increment 3: shared dates and private follow-up

The shared plan screen records activity, public venue, time, mutual acceptance, change requests, and cancellation. Revision checks return 409 for stale proposals. The proposer’s approval never stands in for the other member’s approval. Both previous responses are invalidated when details change. New plans after a cancellation are selected by their latest revision, so an earlier replacement date is visible on the website too. With the native journey flag enabled, existing website proposal/response endpoints use the same transaction and event path; their existing response envelope is preserved. Optional `planId` and `updatedAt` fields enable version checks for website callers too.

Date writes lock the member pair and match row and recheck blocking inside the transaction. Member-safe reads return only the requester’s feedback. Day-of logistical signals can be shared; help/no-show signals remain private. Existing outcome and next-step services determine mutual second-date guidance. Calendar opens Apple’s event editor only after mutual acceptance, and Maps opens only when selected. Neither creates a reservation or charges a member.

The new date flow passed a two-member local API journey including an outsider, missing mutual consent, stale acceptance, change request, revision, agreement, cancellation, replacement date, day-of signals, early-feedback rejection, private notes/ratings, mutual interest, next-step review, and blocking. All 679 backend tests passed locally. This includes the existing assessment, verification, privacy, messaging, and outcome suites. The complete iPhone 17e Simulator run passed 24 tests, and the date proposal/cancellation UI also passed on iPhone Air.

GitHub’s first run exposed two test assumptions: its disposable database is named `duet` rather than the laptop’s `verami_test`, and the messaging mock did not apply the requested descending order. Both are corrected without allowing production database access. A captured UI screenshot identified an onboarding test tap under the navigation bar; the test now brings controls fully into view first.

The local development and dedicated test databases include the additive mobile migration. No production database was migrated. The updated release archive is at `Archives/Verami-Journey.xcarchive`; it is unsigned and cannot be distributed through TestFlight yet. No Apple distribution identity, App Store Connect upload credentials, or staging deployment credentials were available in the repository’s GitHub secrets during this work.

Final local evidence: complete 24-test simulator suites passed on iPhone Air and iPhone 17e. The latest 18-test unit/network suite also passed after adding the account-switch response isolation regression, giving 25 native checks across unit/network and UI coverage. The five website native-auth bridge tests pass. Backend typecheck/build and affected-file lint pass. The signing keychain contains zero valid signing identities; TestFlight and real-device acceptance have not been claimed.
