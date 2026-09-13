# Native essential member capabilities

Implementation remains on `codex/verami-native-iphone` / PR #52. Backend deployment, staging acceptance, signing, real-device testing, and TestFlight are required before member rollout. No new schema migration is required for these additions; the prior native-session, blocking, and mobile-journey migrations remain prerequisites.

## Increment 1 — preferences and availability

You → Preferences & availability edits existing member answers after onboarding, with Save, Cancel, discard confirmation, inline validation, and protected account-specific drafts that survive interruption. Sign-out clears drafts. Political preferences require explicit consent; withdrawal removes them from active matching settings. Existing connections, dates, photos, assessment results, and identity-verification state are preserved.

`GET /v1/me/preferences` returns only editable settings and a canonical opaque revision. `PATCH` accepts `{revision, changes}`. A conflicting revision produces HTTP 409; a duplicate retry of an already-applied normalized edit succeeds. The app retains the draft and offers an explicit reload of the latest settings. A user-row transaction lock serializes preferences, profile merges, and intake submission. Writes merge only relevant map/intake fields and keep submitted intake submitted. Legacy members without durable intake drafts remain supported. Cached future slates are invalidated after an update.

Compatibility: completed-intake resubmissions that change preferences require `If-Match` with the current preferences revision while the native settings flag is enabled. Current website quick-profile edits continue using the shared lock. Initial onboarding remains compatible. An older completed-intake page receives a clear conflict rather than overwriting newer settings. Existing website preference-editing clients should fetch the revision and supply it when resubmitting a completed intake; no new website editor is included here.

## Increment 2 — communications and existing memberships

Push and optional-email controls save independently. Denied push permission does not disable email. A failed initial load cannot overwrite existing choices with defaults. Email PATCH sends only changed categories; unsubscribe-all switches off launch and product emails. Subscription restrictions remain enforced server-side. Foreground refresh preserves unsaved channel edits. SMS STOP/HELP guidance does not pretend to change SMS consent.

`GET /v1/me/membership` reuses existing reconciliation and shared photo quotas. PayPal requests have an eight-second timeout and expose an explicit cached/unavailable state. Billing provider remains distinct from Founding/referral access. Only existing PayPal subscriptions have a browser link, restricted by the app to PayPal's automatic-payment management page. The app refreshes when returning from the browser. Unknown and Stripe billing direct members to support. Account deletion gives provider-specific guidance. No new purchases or upgrades are included.

## Increment 3 — optional credentials

You → Trust & credentials supports education, employer, and license claims; listing, creation, removal, verification requests, and unverified/pending/verified/rejected states. A claim never sends an email automatically. Domain verification proves email-domain access, not employment, enrollment, qualifications, or licensing. Verification finishes in the existing browser flow and refreshes on return.

The existing credential routes now reserve concurrent verification requests atomically, enforce current token/status/expiry during verification, and recover from delivery failure without leaving a usable pending token. Email HTML escapes member-supplied labels. Owner exports include credential details but exclude verification tokens/hashes. Account deletion cascades claims. Other-member responses exclude private license numbers, verification addresses, and token data. Export-download capabilities are redacted from request paths in logs.

## Deployment and observability

1. Deploy backend additions with `NATIVE_MEMBER_SETTINGS_ENABLED=false`.
2. Enable `NATIVE_MEMBER_SETTINGS_ENABLED=true` in staging. This exposes preferences, membership, and email controls through `/v1/mobile/config`. Trust credentials also require the existing `CREDENTIALS_ENABLED=1` flag. Disabled features remain hidden. Preserve existing native auth, journey, and push flags.
3. Deploy the compatible website if it supports completed-intake resubmission. Validate its revision/conflict behavior before enabling the flag for members.
4. Complete staging cases below, then distribute a signed TestFlight build. Roll out to the controlled Texas cohort only after acceptance.

Audit events record operation names, record IDs, and changed field names without answer values: `member.preferences.saved`, `member.email_preferences.saved`, `member.push_preferences.saved`, and `member.credential.{added,removed,verification_requested,verified}`. Own-account sync events contain no sensitive settings. Monitor authenticated route status/error codes for save failures and `PREFERENCES_CHANGED` conflicts; credential audit counts for requests/completions; and the sanitized provider-refresh warning plus membership `refreshStatus` for reconciliation failures. Never collect answer values, credential emails, or license numbers in analytics.

## Verification and release acceptance

Local verification includes 702 passing backend tests across 140 suites, 304 web tests, repository lint/typecheck, and the web/backend build. Focused database cases exercise preferences preservation, normalized duplicate retries, concurrent website writes, legacy intake, consent withdrawal, independent emails, membership states, credential ownership, cooldown races, expired/rejected/deleted links, provider email failure, safe exports, and private data exclusion from connections. The existing two-account journey/pagination/notification-privacy suites run in the isolated local database with provider stubs; this does not establish live staging acceptance.

Native evidence and archive are recorded in the iPhone gallery/release documentation. Preview UI tests use fictional local data and never send real verification emails or billing requests. Simulator tests cannot establish APNs delivery, real-provider browser return, live-model behavior, or physical-device VoiceOver acceptance.

Pending external acceptance:

- Two staging accounts: signup, interrupted intake, real verification, introductions, mutual chat, date proposal/change/acceptance/cancellation/check-in/private follow-up; then all new account settings and account switching.
- Real PayPal sandbox states and delayed reconciliation, provider email/cooldown/expiry behavior, denied notifications and expired sessions, relaunch persistence, concurrent web/iPhone edits, and interrupted connectivity.
- Signed small/large physical iPhones with VoiceOver, large type, dark mode, Reduce Motion, background/foreground transitions, and real APNs; TestFlight distribution and approval.

On this laptop, signing inspection found zero valid signing identities and no connected physical devices. Backend additions have not been deployed by this task.

Billing review (2026-09-12): the implemented link only manages an existing automatic payment, following [PayPal's guidance](https://www.paypal.com/us/cshelp/article/what-is-an-automatic-payment-and-how-do-i-update-or-cancel-one-help240). Review notes must explain this management-only flow and existing account access under [Apple's current business guidelines](https://developer.apple.com/app-store/review/guidelines/#business); this implementation is not an assertion of App Review approval. Storefront-specific distribution and any future purchase flow need separate review.
