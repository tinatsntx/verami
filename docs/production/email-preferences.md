# Email preferences operations

The canonical backend owns two categories: `launch` means only “Email me when Verami launches near me”; `product` means product news and offers. There is no scheduled optional-email campaign. Verification, credential claims, and admin signup alerts use separate paths.

## Configuration and deployment order

1. Provision independent random secrets of at least 32 bytes: `EMAIL_PREFERENCES_IDENTITY_SECRET` and `EMAIL_UNSUBSCRIBE_SECRET`. Keep the identity secret stable across deploys and all backend/worker/cron processes; never substitute a rotating auth secret. Identity-secret rotation requires a separately planned rekey while source emails still exist; do not discard suppression history.
2. Deploy the additive migration and backend. `EMAIL_PREFERENCES_FRONTEND_URL` defaults to `https://intake.verami.app`. Leave `OPTIONAL_EMAIL_ENABLED=false`: the new send helper has no campaign callers.
3. Run `node apps/backend/scripts/email-preferences.cjs` using the canonical backend environment after its build. It is idempotent, reports counts only, and sends no email. Existing preferences always win over historical waitlist consent. Export and account reads also initialize missing records safely.
4. Verify the API, then build/deploy the intake web with `VITE_FEATURE_EMAIL_PREFERENCES_ENABLED=true`. Default is false. Disabling the frontend does not disable public unsubscribe.

## Sending and exports

All future optional email must call `sendOptionalEmail` with an explicit category. It checks persisted consent at handoff and includes the postal address, privacy link, and personal unsubscribe URL. Do not call SendGrid directly for optional campaigns. Provider failures return `unavailable`; callers must not blindly retry an uncertain handoff without their own delivery idempotency.

The admin contacts export filters before counting and includes `unsubscribeUrl` for every eligible recipient. Links use URL fragments to keep tokens out of HTTP paths and Referer headers. A previously downloaded contact list is not authorization to send: recheck consent through the helper at delivery time. Do not use the old `%%unsubscribe%%` sample as a live template.

## Suppression and token lifecycle

The preference table stores only HMAC identities and consent metadata, never an address. Opt-outs and deletion suppress both matching member/waitlist identities. Account deletion removes matching waitlist rows when it completes; its minimal suppression record survives. Cancellation or a repeated waitlist submission never restores consent. Verified explicit opt-in is required.

Tokens do not expire automatically. Retain prior signing keys in comma-separated `EMAIL_UNSUBSCRIBE_PREVIOUS_SECRETS` during rotation so old messages remain usable. Revoke compromised recipient links with `node apps/backend/scripts/email-preferences.cjs --revoke-hash <HMAC>`; re-export to generate a replacement. Routine rotation must not revoke links. The privacy mailbox remains the alternative for missing/revoked links, and support must honor opt-outs promptly. HMAC identities and tokens are sensitive capabilities; never copy them to logs or analytics.

`WAITLIST_RETENTION_DAYS` is currently a documented default, not an implemented purge. Any future waitlist purge must preserve suppression records.

## Privacy content

Edit `apps/web/src/content/privacyPolicy.json`, then run `node scripts/sync-privacy.cjs`. React uses that source directly; the script updates landing HTML, the static app HTML fallback, and `docs/privacy.md`. `node scripts/sync-privacy.cjs --check` verifies parity. Biometric notices describe verification separately; Terms are outside this change.
