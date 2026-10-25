# Profile photos and intake resume repair

Status: validated for publication on 2026-09-25. Deployment and CI are verified against the resulting release commit separately.

## Reported failure

The supplied iPhone screenshot showed `profile_not_found` during a device photo upload at Photos & trust. The upload endpoint required a profile row, while ordinary intake did not create that row until the later Review submission. The error occurred before file storage, so this particular failure was not evidence of an oversized photo.

## Changes

- List an empty gallery for an authenticated member who has no profile yet. On the first photo write, create the profile from that member's saved, validated name and adult birthdate. Leave both consent flags false and intake completion unchanged. Existing profiles and photos are preserved; plan limits still apply.
- Wait for a successful save before Continue navigates, and explicitly save the destination step. Previously the React state update and immediate save used the previous step.
- Resume the server-owned step after ordinary login or a dashboard login callback. Save before sign-out; on failure retain the form and offer explicit sign-out without saving.
- Make progress cards actionable, save answers before navigating, and describe earlier steps without claiming they are complete. Explain the three required Boundaries answers and label its next action Continue to Photos & trust. Confirm Save progress separately.
- Add iPhone Home Screen guidance and a standalone manifest that opens `/login`, where saved-step routing applies. This is web-app access, not an App Store release.

No migration, new dependency, assessment/scoring change, or member-data repair was needed. The unrelated `pr-52-landing-summary.md` remains untouched.

## Verification

Release checks used Node 20.19.4 / npm 10.9.2 after a successful `npm run bootstrap`:

- `npm run test --workspace apps/web -- --maxWorkers=2 --minWorkers=2 --silent`: 83 files, 315 tests passed.
- `npm run test:api --workspace apps/backend -- src/routes/dashboard.intakePhotosDb.test.ts src/routes/dashboard.intakePhotos.test.ts src/routes/dashboard.test.ts src/routes/intake.persistence.test.ts --silent`: 4 files, 37 tests passed. The new database regression uploads, lists, serves, and removes a first photo before submission using real Postgres and local file storage, confirming intake remains incomplete and consent remains false. Mocked route tests additionally cover missing/underage basics, auth, photo limits, and retention through submission.
- Database tests used a dedicated local Postgres container on port 55433 with PostGIS/pgvector and a fresh schema. No production database or member data was used.
- `npm run test:e2e -- --workers=2`: all 15 browser flows passed, including the mobile-sized intake flow, saved-step resume at login, roadmap navigation, and retained Boundaries answers.
- `npm run lint`: passed.
- `npm run typecheck`: passed.
- `npm run build`: passed, including packages, backend, web, and web server.
- `git diff --check`: passed.

## Acceptance limits

The earlier restricted-session setup, Docker, Git, and browser blockers were resolved for release verification. Browser checks use Chromium with a mobile viewport; they do not claim physical iPhone acceptance. The upload regression uses local storage rather than production S3. Physical iPhone photo-library selection and Home Screen installation still require device acceptance.
