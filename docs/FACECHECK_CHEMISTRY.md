# Face Check + Chemistry (DIY)

This feature set adds two optional trust/matching signals without paid biometric vendors:

- **Face Check**: integrated live-camera selfie verification with randomized challenge steps (`front` + two pose/expression steps), nonce + TTL enforcement, liveness-ish pose checks, profile-photo similarity checks, and duplicate-risk scanning.
- **Chemistry**: optional permissioned camera-roll scan (mobile) that derives **allowlisted, non-sensitive** themes to improve curated match drops.

## Safety boundaries

- No diagnosis/medical scoring.
- No protected-trait inference or storage (race/ethnicity/religion/politics/health/orientation/gender/age/attractiveness).
- No identity recognition (“who is this person?”).
- Verification outputs are trust signals (pass/retry/fail), not KYC guarantees.
- Matching uses a compatibility vector + explanations, not a deterministic single score.

## Feature flags

### Face Check

- `FACE_CHECK_MODE=off|optional|required_for_matching|required_for_messaging` (default `off`)
- `FACE_CHECK_ATTEMPT_TTL_SECONDS` (default `300`)
- `FACE_CHECK_MIN_YAW_DEG` (default `8`)
- `FACE_CHECK_MATCH_THRESHOLD` (default `0.86`)
- `FACE_CHECK_DUPLICATE_THRESHOLD` (default `0.95`)
- `FACE_CHECK_MAX_ATTEMPTS_PER_DAY` (default `12`)
- `FACE_CHECK_ENABLE_DUPLICATE_SCAN=1|0` (default `1`)
- `FACE_CHECK_STORE_RAW_IMAGES=1|0` (default `0`)
- `FACE_CHECK_CONCURRENCY` (default `2`)
- `FACE_CHECK_MAX_ATTEMPTS_PER_IP_PER_DAY` (default `24`)
- `FACE_CHECK_IP_WINDOW_HOURS` (default `6`)
- `ALLOW_FILE_PICKER_DEV=1|0` (default `0`; dev/test only)

### Chemistry

- `CHEMISTRY_MODE=off|on` (default `off`)
- `CHEMISTRY_MAX_PHOTOS` (default `12`)
- `CHEMISTRY_DELETE_RAW=1|0` (default `1`)
- `CHEMISTRY_DROP_COUNT` (default `3`)
- `CHEMISTRY_MATCH_BOOST` (default `0.08`)
- `CHEMISTRY_SCAN_SESSION_TTL_MINUTES` (default `20`)
- `CHEMISTRY_SCAN_UPLOAD_CAP` (default `100`)
- `CHEMISTRY_MOBILE_DEEP_LINK` (default `verami://chemistry-scan`)
- `CHEMISTRY_MOBILE_WEB_LINK` (default `<origin>/mobile/chemistry-scan`)

## Retention and deletion

- Face Check uploads are stored under `verification/facecheck/...`.
- Chemistry scan uploads are stored under `chemistry/uploads/...`.
- When `FACE_CHECK_STORE_RAW_IMAGES=0`, raw Face Check images are deleted after processing.
- When `CHEMISTRY_DELETE_RAW=1`, Chemistry photos are deleted after tags are extracted.
- Data export includes Face Check/Chemistry status and timestamps.
- Account deletion clears Face Check attempts, Chemistry photos, and user-level chemistry/embedding fields.

## Local run

1. Install + generate clients:
   ```bash
   npm install
   npm run prisma:generate --workspace apps/backend
   ```
2. Run backend:
   ```bash
   npm run dev --workspace apps/backend
   ```
3. Enable flags in `apps/backend/.env`:
   ```bash
   FACE_CHECK_MODE=optional
   FACE_CHECK_ENABLE_DUPLICATE_SCAN=1
   FACE_CHECK_STORE_RAW_IMAGES=0
   CHEMISTRY_MODE=on
   CHEMISTRY_DELETE_RAW=1
   ```
4. Use dashboard routes:
   - Face Check: `/dashboard/verification` (live camera capture)
   - Chemistry enable/QR session: `/dashboard/profile`
   - Mobile chemistry redirect: `/mobile/chemistry-scan?token=...`

## V2 UX summary

- Face Check is integrated into selfie verification UX and captures live camera frames only.
- File picker fallback is gated behind `ALLOW_FILE_PICKER_DEV=1` and only enabled in local dev builds.
- Chemistry no longer uses editable tag textareas in the web dashboard.
- Web dashboard creates a mobile scan session + QR/deep-link handoff.
- Mobile app scans camera roll with permission, applies local quality/screenshot/dedupe filtering, uploads selected photos, and completes session processing.

## Processing model notes

- Current implementation uses in-process async queues (`facecheckQueue`, `chemistryQueue`) to keep dependencies light.
- For larger scale, migrate queue handlers to BullMQ workers while keeping route contracts unchanged.
