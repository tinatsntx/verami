# Verami release candidate — September 10, 2026

This is a tested source release candidate, not a published or production-signed app.

## Validation completed locally

- Repository bootstrap, lint, typecheck, and production web/backend build.
- 660 backend tests with a dedicated local PostgreSQL database, including new authentication and blocking coverage. DB test files now run serially because several existing suites share fixture IDs and cleanup tables. Two reporting fixtures now use dates relative to the test run.
- 10 native unit tests on iPhone Air and iPhone 17e (iOS 26.5): PKCE vector and callback validation, secure request construction, public errors, Keychain storage, preview isolation, network errors, concurrent refresh, and logout during refresh.
- 5 simulator UI tests on each device: navigation, message sending, profile editing, preview exit, export preview, large text, reflection completion, and explicit deletion confirmation. Screenshot attachments are in the local `.xcresult` bundles.
- Unsigned Release archive for physical iPhone completed with Xcode 26.6. This validates compilation and packaging; it is not installable or distributable without Apple signing.
- 304 web tests passed.
- An additional backend privacy test passed after the 660-test full run, verifying exported session metadata excludes credentials.
- No real member accounts, conversations, payment subscriptions, or production database rows were changed by these tests.

The final task handoff records device names, test totals, and archive results. Raw local logs live in the setup workspace’s `.setup` directory; simulator result bundles live in `apps/ios/TestResults` and are excluded from Git.

## Required before TestFlight or App Store submission

- [ ] Deploy the two migrations, API changes, and member-site sign-in route to staging; enable native sign-in there. Repeat real Apple/Google sign-in, cancellation, refresh, logout, and revoked-session tests.
- [ ] Verify the same rollout on production. The tested branch has not been merged or deployed.
- [ ] Register `app.verami.ios` (or the chosen final bundle ID) in the owner’s Apple Developer team, set `DEVELOPMENT_TEAM`, and create an App Store Connect app record. No valid distribution identity was present on this laptop.
- [ ] Run on physical iPhones with the owner’s signed build. Exercise real verification, image upload, messaging between two test accounts, report review, export download, deletion request/cancellation/processing, and account erasure.
- [ ] Verify camera/identity consent in the web flow, OAuth callback configuration, public terms/privacy/support URLs, and account deletion retention/billing behavior.
- [ ] Confirm the App Store privacy questionnaire, age rating, support ownership, review credentials, screenshots, and export-compliance answers with the app owner.
- [ ] Perform accessibility review with VoiceOver and Switch Control on device. Automated navigation and large-text checks are not a complete assistive-technology audit.
- [ ] Load-test the deployed services, exercise backup/restore and monitoring, and complete the repository’s existing release signoff process.

## Deliberate boundaries

The first native client uses the existing website for intake and identity verification. It does not add StoreKit purchases, push notifications, or full older-message pagination. The backend currently serves a limited message window; validate expected message-history behavior before member rollout. Server-side moderation and consent remain authoritative. Preview people, conversations, and answers are fictional and labeled in the app.

The API client refuses insecure connections and redirects. No signing secrets, OAuth client secrets, production data, or account credentials are embedded in the iOS project. Account exports create a protected temporary JSON file for the user’s explicit share/save action and delete that file when leaving the privacy view.

## Rollback

Disable `NATIVE_AUTH_ENABLED` to stop native access and exchange. Keep the additive tables while rolling back application code. Blocking is a persistent member safety choice: do not drop its records or deploy an older messaging implementation that ignores them. Use a reviewed forward fix for blocking issues.

Privacy manifest reference: [Apple — describing data use](https://developer.apple.com/documentation/bundleresources/describing-data-use-in-privacy-manifests).
