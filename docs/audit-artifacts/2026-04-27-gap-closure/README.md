# 2026-04-27 Gap-Closure Audit Artifacts

Scope:

- Production public smoke and deployment metadata
- Mobile local browser onboarding at `390x844`
- Safe PayPal, SMS, identity-media, and admin/operator boundary checks

Production targets verified:

- API: `https://duet-concierge.onrender.com`
- Web: `https://verami-intake-web-node.onrender.com`
- Landing: `https://verami-landing.onrender.com`

Latest Render deploys observed:

- Verami API: `dep-d7l82dvlk1mc73b1dqvg`, commit `2f625e1e5498831f6f498a4774e9fa8455462aa9`
- Verami Intake Web: `dep-d7kirs5ckfvc73btgsh0`, commit `2f625e1e5498831f6f498a4774e9fa8455462aa9`
- Verami Landing: `dep-d7kirrtckfvc73btgsdg`, commit `2f625e1e5498831f6f498a4774e9fa8455462aa9`

Browser pass:

- Local web: `http://127.0.0.1:5173`
- Viewport: `390x844`
- Final URL: `http://127.0.0.1:5173/intake/chemistry`
- Failed requests: none
- Console findings: React Router future-flag warnings only

Screenshots:

- `mobile-01-launch-gate.png`
- `mobile-02-basics.png`
- `mobile-03-review-consent.png`
- `mobile-04-rcfa-complete.png`
- `mobile-05-chemistry.png`
- `prod-01-launch-gate-desktop.png`
- `prod-02-login-desktop.png`

Commands:

- `npm run release:smoke:live`
- `npm run release:smoke:live-ui`
- `npm run test --workspace apps/backend -- src/routes/paypal.authz.test.ts src/routes/identityFaceCheck.test.ts src/routes/identitySelfieSession.test.ts src/routes/phoneVerificationGuardrails.test.ts`
- `npm run test --workspace packages/api -- tests/smsPolicy.test.ts tests/twilioKeyword.test.ts`
- `npm run test --workspace apps/web -- src/api/identity.test.ts src/utils/faceCheckState.test.ts src/routes/admin/OpsPage.test.tsx`

Safety boundary:

- No real payment was approved or captured.
- No real SMS or email was sent.
- No real identity media was uploaded.
- No destructive admin action was executed.
