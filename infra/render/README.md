# Render Blueprint

Sprint 0 needs to prove Render can expose the same test credentials that local dev relies on. The `render.yaml` blueprint in this folder defines two services:

- `duet-api`: builds `apps/backend`, binds to port `4000`, and injects the Stripe + feature flag env vars.
- `duet-web`: builds `apps/web`, serves the Vite preview output, and consumes the publishable key that the backend also reads.

## Environment variables

| Service | Key | Sample value | Purpose |
| --- | --- | --- | --- |
| API | `STRIPE_SECRET_KEY` | `sk_test_51ExampleBackendKey00000000000000000000` | Standard test key used by `/v1/stakes` and `/health/stripe`. |
| API | `STRIPE_SECRET` | `sk_test_51ExampleIdentityKey00000000000000000000` | Separate key for the Sprint 4 identity flow. |
| API | `STRIPE_IDENTITY_WEBHOOK_SECRET` | `whsec_test_identity_00000000000000` | Validates Stripe Identity webhooks. |
| API | `STRIPE_WEBHOOK_SECRET` | `whsec_test_checkout_00000000000000` | Validates `/api/stripe/webhook` events for billing state changes. |
| API | `STRIPE_PUBLISHABLE_KEY` | `pk_test_51ExamplePublishableKey00000000000000` | Shared surface so other services can confirm the key Render exposes. |
| API | `STRIPE_VERAMI_MONTHLY_PRICE_ID` | `price_123` | Price ID used by the membership Checkout Session. |
| API | `VERIFY_MODE` | `mock` | Keeps the verification router in mock mode until Sprint 4. |
| API | `ENABLE_IDENTITY` | `false` | Feature flag to gate the new verification endpoints. |
| API | `FRONTEND_ORIGIN` | `https://duet-web.onrender.com` | Allows the hosted wizard to call `/api/stripe/*` + receive Stripe redirects. |
| Web | `VITE_API_BASE_URL` | `https://duet-concierge.onrender.com` | Canonical API host for the intake wizard. |
| Web | `VITE_API_URL` | `https://duet-concierge.onrender.com` | Legacy fallback; kept only for compatibility. |
| Web | `VITE_STRIPE_PUBLISHABLE_KEY` | `pk_test_51ExamplePublishableKey00000000000000` | Mirrors the backend's publishable key to prove availability. |

> The blueprint uses the official Stripe test prefixes (`sk_test`, `pk_test`, `whsec_test`) so TypeScript builds succeed without local overrides. Provide real secrets through the Render dashboard in later sprints.

## Usage

```bash
cd infra/render
render blueprint apply render.yaml
```

After deployment, hit `/health/stripe` on the API service; it responds with `{ ok: true, apiVersion: "2023-10-16" }` when the SDK sees the injected key.

> Stripe Dashboard: create a webhook endpoint pointing to `https://duet-concierge.onrender.com/api/stripe/webhook` and paste the generated secret into `STRIPE_WEBHOOK_SECRET` so trial/paid/cancel events update membership status automatically.
