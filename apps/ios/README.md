# Verami for iPhone

A native SwiftUI companion to the Verami member service in `apps/backend`. iOS 18 or later, iPhone, Swift 6. There are no third-party iOS SDKs or package downloads. The existing Expo application remains available separately in `apps/mobile`.

![Verami Today](docs/screenshots/today.png)

## Brand assets

The app follows the public website’s palette in `landing/styles.20260430.css`: indigo `#6B5CFF`, coral `#FF6B57`, pale background `#F8F8FC`, and dark text `#15172D`. Dark appearance uses readable variants of those colors. Headers pair the website’s original indigo mark with its capitalized bold sans-serif wordmark.

The original mark and app icon come from `landing/verami_logo_mark.svg` and `landing/verami_app_icon_1024.png`; the connection illustration comes from `apps/web/src/components/ConnectionArtwork.tsx`. No replacement logo is drawn by the iPhone client. To re-import updated website artwork after installing the repository dependencies, run from the repository root:

```sh
node apps/ios/scripts/sync-brand-assets.mjs
```

This produces checked-in 1×/2×/3× images and removes the app icon’s unused alpha channel without changing its RGB pixels. Xcode needs no image conversion dependencies.

## Run on this laptop

Open `Verami.xcodeproj` in Xcode. Choose scheme **Verami** and an iPhone simulator, then Run. Choose **Take a look around** for an explicitly labeled preview with fictional people. Preview actions never submit messages, reports, photos, exports, or deletion requests to the service.

For a direct preview, add `--preview` to the scheme’s launch arguments. Remove it to test the welcome and sign-in flow. Normal launches follow the iPhone’s light/dark setting and text size. `--test-dark` is a Debug-only visual-test override.

The checked-in project opens directly. To change targets/settings, edit `project.yml` and regenerate with XcodeGen 2.46 or later. On the setup laptop, the binary is `../../../.tools/xcodegen/xcodegen/bin/xcodegen` when run from this directory.

```sh
VERAMI_SIMULATOR_ID=<available-iphone-uuid> ./scripts/test.sh
```

Keep simulator signing enabled: Xcode performs local ad-hoc signing, which Keychain tests require. A paid Apple team is not needed for simulator tests. Distribution signing is a separate release step.

## Included flows

- Today: personal welcome, introductions, Vera guidance, and profile completeness.
- Connections: search, member profiles, shared interests, warm introduction notes, date details, mutual chat consent, messaging, reporting, and blocking.
- Vera: server-backed AI concierge conversation, drafts, send/error state, retry, and explicit AI identification.
- You: matching preferences and availability, independent communication settings, existing membership management, optional trust credentials, profile edits, photo selection/upload/removal, verification status, relationship reflections, account export and deletion request, blocked-member management, and sign-out.
- Photos use the system picker, are downsampled to 1600 pixels, and are re-encoded without location metadata before upload.
- RCFA question text and answer options come from the server. Answers, validity checks, and scoring stay on the backend. No per-question traits or single compatibility score are displayed.

Intake is native and resumable; provider authentication and identity verification use secure browser flows. The app preserves the existing membership model. Connections and both conversation histories paginate independently, pending messages have duplicate-safe retries, and protected drafts are cleared at sign-out. Authenticated foreground updates and discreet APNs notifications are implemented behind rollout flags. Vera provides typed, editable action cards with explicit approval. Shared date plans support proposals, change requests, acceptance, cancellation, day-of check-ins, Maps, Calendar, and private follow-up using the existing mutual-consent rules.

See [essential member capabilities, verification, and rollout flags](../../docs/MEMBER-CAPABILITIES.md).

See [journey release evidence and deployment order](docs/JOURNEY-RELEASE.md). Staging, signing, physical-device APNs, live-model evaluations, and TestFlight acceptance are required before rollout.

## Authentication and deployment

The API is `https://api.verami.app`. The member website is `https://intake.verami.app`; `/login` on the marketing host was unavailable during setup.

1. The app creates an independent random PKCE verifier and state.
2. `ASWebAuthenticationSession` opens `/native/sign-in` on the member site. Existing Google/Apple web authentication handles sign-in.
3. The member explicitly continues into the app. The website requests a 120-second grant and redirects only to `verami://auth/callback` with an opaque code and state.
4. The app validates the callback and exchanges the code plus verifier. Codes can be used once. Bearer/refresh credentials never appear in the callback URL.
5. Access tokens last 15 minutes. Rotating refresh tokens expire with the 30-day session. Token reuse revokes the family; logout invalidates access server-side. The Keychain stores credentials with `WhenUnlockedThisDeviceOnly` accessibility.

Deploy backend migrations `202609100001_native_sessions` and `202609100002_member_blocks`, and `202609100003_mobile_journey` before the code that reads these tables. Deploy the member website route, then enable `NATIVE_AUTH_ENABLED=true` on the backend. Web and API must share their existing backend JWT signing secret. Native authentication defaults off. Disabling it rejects native access as well as new exchanges.

The native endpoints and website route are committed on the feature branch; **they have not been deployed to production**. Real Google/Apple login, account recovery, and a signed device run remain release gates. Do not distribute this build to real members until those checks pass.

## Privacy and release evidence

See [release checklist](docs/RELEASE.md) and [screen gallery](docs/GALLERY.md). The privacy manifest declares data used by the current client. Reconcile the complete server/provider data practices with the App Store privacy answers before submission; the manifest does not replace those answers.
