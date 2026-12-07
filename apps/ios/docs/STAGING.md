# Staging and TestFlight

Staging uses the `Verami Staging` scheme, bundle `app.verami.ios.staging`, and
`verami-staging` sign-in callback. Production retains `Verami`, `app.verami.ios`,
and `verami`. Both builds can coexist. Their app containers, protected drafts,
and Keychain sessions are separate. Staging displays a persistent test-account banner.

## Configure the app

1. Deploy the isolated backend and web services using
   [the staging Blueprint](../../../infra/render/staging.yaml).
   Use a new staging project, database, and secrets; never link the production
   `Verami` environment group or copy production member data.
2. Copy `Config/Local.xcconfig.example` to `apps/ios/Local.xcconfig` (ignored by Git).
   Set the actual API and web HTTPS origins returned by Render. Keep the
   `https:/$()/` syntax in xcconfig so `//` is not interpreted as a comment.
3. Build the staging web with `VITE_NATIVE_CALLBACK_SCHEME=verami-staging`.
   Register its `/api/auth/callback/google` and Apple return URLs with the
   dedicated staging OAuth clients. Complete authentication in the browser.
4. Select `Verami Staging` in Xcode. Archive with configuration `Staging` after
   selecting the authorized signing team and configuring its distribution profile.

The build guard rejects missing/placeholder origins, production origins in a
staging build, insecure URLs, credentials, paths, ports, and mixed bundle/callback
identities. Endpoint selection cannot be changed by a deep link. Production
origins remain pinned. CI uses reserved `example.com` addresses solely to compile
staging; those artifacts cannot serve as a functioning TestFlight candidate.

## Hosting prerequisites

The Blueprint declares an API, authentication web service, background worker,
hourly maintenance job, PostgreSQL 16 database, and 1 GB upload disk. All deploys
are manual and automatic PR environments are off. Review Render's paid-resource
summary before applying. The API uses the existing empty-database bootstrap and
migration entrypoint; allow it to finish before retrying initial worker/cron jobs.
An unmanaged nonempty schema is refused by the startup script.

Google OAuth credentials must be supplied before the web service can start.
The initial configuration has no payment or phone-verification provider and no
APNs credentials. It deliberately cannot complete the release acceptance journey
until the corresponding staging integrations are configured:

- Google and Apple browser sign-in with staging-only redirects.
- Twilio Verify with approved test recipients and the existing verification gates.
- Email delivery for credential verification with approved staging recipients.
- Vera's model access for contextual suggestions and consent checks.
- PayPal sandbox reconciliation for existing membership states.
- APNs key, team ID, and topic `app.verami.ios.staging`; TestFlight uses Apple's
  production APNs service. Set `NATIVE_PUSH_ENABLED=true` only after configuration.
- Shared staging object storage before enabling worker-based face-check media
  processing. The API upload disk is not shared with a Render worker.

Do not mark disabled provider scenarios passed, enable development impersonation,
substitute mock verification, or change matching gates to make staging pass.

## Evidence recorded locally on 2026-09-14

- Production identity: 30 unit/network and 13 UI tests passed on iPhone 17e.
- Staging identity: 30 unit/network tests passed on iPhone 17 Pro.
- Web native authentication: 6 tests passed; affected lint, typecheck, and build passed.
- Three build-guard tests cover valid configurations, invalid origins, and mixed
  identities. An actual unconfigured staging build failed in the guard as intended.
- An unsigned staging Release archive compiled with synthetic test origins.
- Empty local database startup ran twice: 54 migration records, zero users,
  zero sessions, and both migration-only deletion triggers present. This was a
  local rehearsal, not a hosted staging deployment.

Continue with [journey acceptance](JOURNEY-RELEASE.md) and
[member capability acceptance](MEMBER-CAPABILITIES.md) using two approved staging
accounts. A signed physical-device build, provider round trips, APNs, TestFlight,
and release approval remain required. No production rollout is implied by these checks.

Provider references: [Render Blueprint specification](https://render.com/docs/blueprint-spec),
[Apple build uploads](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds).
