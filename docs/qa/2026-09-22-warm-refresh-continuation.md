# Warm Spark continuation — local review

The user reviewed the first preview and asked to continue. This phase carries the approved direction through standard intake, verification, waitlist, member home and introductions. The original stop-before-release boundary continues: no push, PR, deployment, production configuration, real provider calls or database work.

Branch: `codex/warm-spark-preview`. Phase baseline: `dd4bb4a41c8ce574387a99fae2cf7f750430b0e3`. The original repository baseline is `d6e785a2cfa7a867509f71221ad5bf4f9bb86742`. Unrelated `pr-52-landing-summary.md` remains untouched.

## QA inventory before implementation

| Surface | Behavior to preserve | Evidence planned |
| --- | --- | --- |
| Standard intake | All questions, answers, IDs, validation, save/reload, navigation; no input remount | Existing unit/E2E suites, fixture interactions, matched screenshots |
| Photo step | Device picker, HEIC handoff, stored photos, failure feedback | Existing regressions plus local synthetic upload failure |
| RCFA | Original participant wording, one-item administration; server-only keys | Source diff, public-item fixture and keyboard interaction; no scoring claims |
| Chemistry | Optional controls and consent preserved | Initial and consent states; no analysis provider |
| Verification | Real decision and capture handlers preserved | Pending, failed load, invalid link, camera unavailable; no real camera or identity data |
| Waitlist | Consent, location-dependent path, success only after response | Validation, local success/failure and Texas diversion |
| Member home and matches | Actual next-action/navigation logic; empty state and fictional introduction | Labelled fixture account, mobile navigation, loading/error/empty states |
| Isolation | Messaging, checkout, admin, settings and native code unaffected | Route-scoped classes and existing regression suites |
| Presentation | Cream/plum, system display font, 16px body/forms, contrast, focus, reduced motion | 320/390/768/1440 reflow/axe, inspected mobile/desktop captures |

Scrollable screens must communicate their current step above the fold and keep all form controls reachable. No ordinary-content horizontal scrolling at 320px. Dense expanded progress, failed save, denied camera and failed waitlist submission are exploratory cases.

## Results

The continuation is ready for local visual review. The source, fixtures and evidence stay on `codex/warm-spark-preview`; nothing was pushed or deployed.

- [Continuation gallery](http://127.0.0.1:4173/evidence/p2-review.html)
- [Working screen menu](http://127.0.0.1:4173/review)
- [Member home](http://127.0.0.1:5173/__fixture?state=home)
- [Fictional introduction](http://127.0.0.1:5173/__fixture?state=introductions)

## What changed

| Area | Result |
| --- | --- |
| Intake | Warm Spark on the eight remaining standard steps. Distinct step headings, readable forms, native file-picker styling, consistent controls and narrow-screen consent layout. Existing questions, validation, answer IDs, save handlers and administration remain intact. |
| Waitlist | Existing form moves ahead of the expandable journey explanation; retained consent, Texas diversion and success/failure behavior. Response feedback now has status/alert semantics. |
| Member home | Open cream header, clearer next action and expandable journey guidance. Existing action selection remains intact. |
| Matches | Existing empty state and populated introduction use the same visual language. Narrow screens stack the list and detail; “Triage” becomes “Your introductions.” |
| Verification | Dashboard checklist, selfie capture and ID capture use the scoped theme. Loading/errors are announced. Capture, validation and submission handlers are unchanged. |
| Boundaries | The member shell activates only on home, matches and verification. Messaging, payments, privacy, settings, profile editing, concierge widget, admin and native sources retain their existing presentation. |

The existing introduction view had a reproducible race: a prefetched profile could be cached while a redundant selected-profile request remained pending or was cancelled. Its loading branch hid usable cached data. The view now renders the selected cached profile when available. The new regression test failed before that one-line condition change and passes after it; no API or matching logic changed.

The original mark, system display font and palette continue from phase one. The photo fixture is an original geometric SVG explicitly labelled “Fictional photo placeholder,” with no person or third-party photo. No new dependencies, downloaded fonts, runtime theme engine or stock portraits were added.

## Verification

Node 20.19.4 / npm 10.9.9, Windows, Chromium 140.0.7339.16. Bootstrap was already completed in phase one; dependencies and lockfile remain unchanged. Only local web checks were run; no DB-backed suite or real provider was used.

| Status | Check | Result |
| --- | --- | --- |
| PASS | `npm run test --workspace apps/web` | 305 tests across 80 files, including the new introduction regression. After correcting its fixture argument type, all seven matches-page tests were rerun successfully. |
| PASS | `npm run typecheck --workspace apps/web` | Clean after correcting the new test's typed fixture argument. |
| PASS | `npm run lint` | Root lint, zero warnings. Focused web lint also passed during implementation. |
| PASS | `npm run build --workspace apps/web` | Client and server builds passed. Existing large-chunk and stale-browser-data advisories remain. |
| PASS | `npm run test:e2e -- --config scripts/preview/regression.config.ts` | All 15 existing browser flows passed with the offline proxy, including intake, messaging, privacy and admin boundaries. |
| PASS | `node scripts/preview/check-warm-continuation.mjs` | 27 grouped checks: 15 screens × four widths = 60 viewport/reflow/axe combinations, plus 13 expanded/loading/error/response states. No detected violations, horizontal overflow, renderer exceptions or attempted external requests in this run. |
| PASS | `node scripts/preview/check-warm-refresh.mjs` | Original preview rechecked: 19 grouped checks, 20 viewport/axe combinations and six additional states. |
| PASS | Gallery | Mobile and desktop axe checks, mobile reflow and all local evidence links verified. |
| PASS | Production isolation | Client/server outputs contain none of the local fixture markers checked. Preview HTTP headers disable camera and microphone; CSP limits connection destinations to the local preview. |

The continuation browser checks cover Basics typing/focus, expanded progress, save/reload and required-field gating; failed upload retaining the stored placeholder; keyboard RCFA administration; optional consent opening/cancellation; waitlist success/failure and Texas navigation; mobile More navigation/closure; saved fictional interest; loading, expired links and unavailable assessment; theme isolation; light preference and reduced motion. The original suite additionally rechecks phone-code errors, callbacks, valid-code progression, Back navigation and draft failures.

One original-preview scan initially sampled a button during its color transition. Stable-state inspection passed. Both visual scripts now wait for finite animations/transitions to finish before their state scans. No contrast rule was disabled. Review also caught and corrected Chemistry consent-row overflow and the modal's inherited spacing at 320px.

Manually inspected representative mobile/desktop intake, photo, waitlist, verification, home, introduction, loading and consent captures. The new gallery provides 30 matched before/after pairs at 390×844 and 1440×900, with 320/768 screenshots and machine-readable checks retained alongside them. Full-page failure/expanded captures show content below the initial viewport. Small mobile-navigation captions remain 13px; body and form text is at least 16px, with 44px action targets. This exception is limited to navigation labels.

Final production assets: CSS 79.09 KB / 18.29 KB gzip; JS 1,498.04 KB / 387.96 KB gzip. Compared with phase one, the continuation adds approximately 1.84 KB gzip across CSS and JS. This is a build-size comparison, not a production speed measurement. The unchanged homepage's earlier local performance observations remain in the phase-one report.

## Evidence and reproduction

Exact added/modified paths for this phase are in `2026-09-22-warm-refresh-continuation-files.txt`. Original evidence remains historical; the original preview's after captures and verification JSON were refreshed where the shared adapter changed rendering.

Key files:

- `output/playwright/warm-refresh/p2-review.html`: portable comparison gallery, also linked from the original gallery.
- `output/playwright/warm-refresh/p2-baseline.json`: baseline route/heading observations before this phase's source edits.
- `output/playwright/warm-refresh/p2-verification.json`: final continuation run and exact screen/state results.
- `scripts/preview/member-fixtures.mjs`: in-memory synthetic member states, never imported by the production app.
- `scripts/preview/check-warm-continuation.mjs`: repeatable checks and screenshots.

Start the preview from the repository root with Node 20: `node scripts/preview/warm-refresh.mjs`. Open `/review` at port 4173. Drafts and response state live in server memory and reset when the preview restarts. Use fictional data only. Stop this server before running the existing E2E command, since that command owns port 5173; restart it afterward for visual review.

The fixture reads participant-safe assessment wording only. It sends no scoring keys, module names or item-to-trait mapping. Its ordered 44-item subset is a layout simulation, not the production Quick-form selection, randomization, scoring, validity or matching engine. No assessment results or compatibility score are generated. Unknown fixture endpoints return an unavailable response and never proxy to a live API.

## Limits and next review

Real authentication, SMS, email, database persistence, camera/ID capture, matching, payments and assessment scoring were not exercised. Browser layout emulation does not verify actual devices, native 400% zoom or assistive technology. Those remain release checks. Existing policy/availability questions documented in the phase-one handoff also remain unresolved; this continuation changes no eligibility, entitlement, pricing or verification policy.

Review the new intake, waitlist and member-home screens with Emily using fictional details. Compare readability, the next step and perceived warmth before deciding whether to continue into other surfaces. This is working design evidence, not audience research, conversion evidence or release approval.
