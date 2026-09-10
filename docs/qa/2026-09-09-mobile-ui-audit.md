# Mobile usability and UI audit — September 9, 2026

The review used the live public website in the in-app browser and the actual web app locally with synthetic API responses for member screens. No real accounts, messages, photos, payments, or deletion requests were changed during testing.

## Reproduced issues addressed

| Issue | Result |
| --- | --- |
| The numeric birthday keyboard cannot type the required slashes; eight digits leave Continue disabled. | Eight digits are formatted automatically. Invalid dates and under-18 birthdays still block progression, with feedback after leaving the field. |
| Saved height arriving after the first render leaves the height pickers empty. | Pickers restore the loaded height without replacing an edit in progress. |
| Intake questions are several screens below repeated progress explanations. | Compact step navigation precedes the form; detailed guidance is available on demand. Navigation to a new step starts at the top. |
| Sign-in and signup actions are buried below the journey overview. | Actions appear before optional explanations, with new connection artwork and clearer visual hierarchy. |
| Many phone inputs and controls are small; age limits have no accessible names. | Scoped 16px inputs, larger touch controls, explicit age labels, and full-width primary actions. |
| Six mobile links occupy a five-column footer; important account destinations are missing. | Four icon tabs plus More, which contains Stakes, Verification, Payments, Privacy, and Settings. |
| The concierge panel has no explicit close action or short-screen height limit. | Added close control, a scrollable bounded panel, a labeled input, and Enter-to-send behavior. |
| Selfie preparation leads phone users toward a QR code. | A direct same-device camera link comes first, with an optional QR disclosure for another phone. Existing verification gates remain intact. |
| Notification switches reset after reload and never persist preferences. The public preference form posts to an unimplemented route. | The follow-up now persists authenticated email choices through the canonical backend. Signed-out visitors receive sign-in guidance; SMS opt-out instructions remain available. |
| The public unsubscribe page claims success with a literal recipient placeholder, broken punctuation, and a nonexistent resubscribe route. | Recipient-specific links now support explicit category or all-email opt-out. Success follows backend confirmation; missing or revoked links provide account and support alternatives. |
| Date Stakes asks members for technical match/user IDs. | Members choose an eligible match by name. IDs still come from the existing authenticated account and match data. Payment behavior is unchanged. |
| “Save and return later” saves without leaving the screen. | Renamed the action “Save progress.” |

## Browser coverage

- Live public pages: launch gate, login, membership, preferences, unsubscribe, privacy, terms, SMS consent.
- Local member app: Account, Basics, Location, Preferences, Boundaries, Photos & trust, Review, RCFA, Chemistry; dashboard overview, profile, messages, matches, Date Stakes, verification, payments, privacy, settings, credentials.
- Checked narrow phone layouts (320px and 390px), a short 640×360 viewport for concierge containment, and desktop layout. The 320px More menu had no horizontal overflow; the short-screen concierge panel stayed between y=32 and y=216.
- Confirmed the new selfie link appears after a synthetic session is prepared while Continue stays blocked pending review. Exercised step navigation and the More menu. Used empty match/conversation states; local API fixtures are not evidence of production backend behavior.
- Automated web validation: 79 test files / 294 tests passed, including date entry, height restoration, navigation, camera handoff, and communication guidance. Web lint, typecheck, and production build passed.

## Remaining verification and content work

- Physical iPhone/Android keyboard, native camera, OAuth, real conversations, populated matches, and PayPal approval were not exercised against a real member account. Admin/operator screens were outside this member usability pass.
- Follow-up implementation replaces the interim policy on the intake app, landing site, and static fallback with one versioned policy source; both biometric notices are reconciled. Terms remain outside this change.
- Profile photo upload is available in Profile after setup. Intake still accepts optional photo links; the instructions now explain this limitation.
- Follow-up implementation adds HMAC-keyed email preferences, scoped consent backfill, public unsubscribe, filtered waitlist exports with recipient links, and account export/deletion integration. Product marketing defaults off; no campaign was created.

## Email and privacy follow-up verification

- Additive migration applied to the separate free Render database `verami-email-preferences-qa-20260909`, initialized from the previous schema. No live member database was used for tests.
- 17 focused backend/database checks passed, including deletion, cancellation, re-registration, token rotation/revocation, export filtering, and mocked optional email delivery. Remote database runs used a 30-second test timeout.
- Broader backend checks: 496 tests passed, 19 database suites skipped in the no-database run. Web checks: 299 tests passed.
- Local browser used the actual web app with synthetic account/API fixtures. Saved choices survived reload; 320px controls had no horizontal overflow. Public unsubscribe required an action and signed-out preferences provided sign-in guidance.
- The preference save regression also exercises Tab navigation, Space to toggle a category, and Enter to submit; success remains absent until the persistence response resolves.
- Privacy parity is checked in CI with `node scripts/sync-privacy.cjs --check`; local fixtures do not establish production preference persistence.

## Production rollout evidence

- Published implementation `dfb9f25` and the isolated optional-mail client follow-up `77bb6e9` directly to `main`. The canonical backend health metadata and intake deployment reported `77bb6e9`; the landing deployment reported `dfb9f25` (the later backend-only change did not affect its build).
- Verified additive migration `20260909195000_email_preferences` applied in production. Provisioned dedicated stable identity and unsubscribe secrets; the authorized backfill scanned 5 historical waitlist rows without sending email. No production database was used for test suites.
- Enabled the intake frontend flag only after backend/migration/backfill verification and rebuilt the web service. Optional sending remains disabled; no campaign or schedule exists.
- Live unauthenticated account preferences returned 401; GET unsubscribe returned 405 with `Allow: POST`; an invalid synthetic POST token returned 400 with intake CORS support. Both live privacy pages showed the same effective date and eight sections, with no horizontal overflow at 320px. Live preferences showed the enabled signed-out sign-in state.
- Deleted the dedicated temporary QA database after verification. Physical-device and authenticated production-member checks remain unperformed.
- The initial CI browser pass exposed an intake loading race: phone edits could be replaced while saved details loaded, and a late empty response could leave the visible draft in its loading state. Empty responses now trigger the ready-state render, and contact fieldsets wait for that load. A controlled delayed-draft regression failed before the fix; all 15 browser flows now pass locally, including disabled-then-editable controls and complete intake.
