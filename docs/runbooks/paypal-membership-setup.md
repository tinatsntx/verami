# PayPal Membership Setup (Sandbox + Live)

Use this runbook when membership checkout shows `Unavailable`, `HTTP 5xx`, or `plan_not_configured`.

## Required env vars

Set these on the backend service (and restart/redeploy after changes):

- `PAYPAL_ENV`
  - `live` for production
  - `sandbox` for test mode
- `PAYPAL_BASE_URL`
  - Live: `https://api-m.paypal.com`
  - Sandbox: `https://api-m.sandbox.paypal.com`
- `PAYPAL_CLIENT_ID`
- `PAYPAL_CLIENT_SECRET`
- `PAYPAL_PLAN_ID_FOUNDING_VERIFIED` (optional tier, must start with `P-`)
- One verified tier key (must start with `P-`):
  - `PAYPAL_PLAN_ID_VERAMI_MONTHLY` (preferred), or fallback keys supported in code
- `PAYPAL_WEBHOOK_ID` (for webhook signature verification)
- Optional: `PAYPAL_MERCHANT_ACCOUNT_ID`

## Where each value comes from

## 1) Client ID + Secret

In PayPal Developer:

1. Open `Apps & Credentials`
2. Select your app under the correct mode (`Live` or `Sandbox`)
3. Copy `Client ID` and `Secret`

## 2) Plan IDs (must be billing plan IDs)

Membership checkout expects Billing Plan IDs (format `P-...`), not product IDs.

Create/review plans in PayPal subscriptions tooling, then copy:

- Founding plan -> `PAYPAL_PLAN_ID_FOUNDING_VERIFIED`
- Standard verified plan -> `PAYPAL_PLAN_ID_VERAMI_MONTHLY`

If the ID does not start with `P-`, it is the wrong object type.

## 3) Webhook ID

In the same PayPal app page:

1. Open `Live Webhooks` (or Sandbox Webhooks)
2. Find the row for your backend webhook URL (for example `/api/paypal/webhook`)
3. Copy `Webhook ID` -> `PAYPAL_WEBHOOK_ID`

## Fast verification checklist

After deploy:

1. Open membership page and confirm tier cards show `Available`.
2. Click `Continue with PayPal` and confirm redirect to PayPal approval URL.
3. Complete approval and confirm return to `/subscribe/success`.
4. Refresh membership page and confirm paid status updates.

## Common error mapping

- `founding_plan_not_configured`: founding plan env var missing/blank.
- `invalid_founding_plan_id`: founding plan ID is not a PayPal Billing Plan ID.
- `plan_not_configured`: verified plan env var missing/blank.
- `invalid_plan_id`: verified plan ID is not a PayPal Billing Plan ID.
- `create_subscription_failed` or `HTTP 5xx`: credentials/base URL/mode mismatch or PayPal API issue.

## Mode switching

To switch back to sandbox safely:

1. `PAYPAL_ENV=sandbox`
2. `PAYPAL_BASE_URL=https://api-m.sandbox.paypal.com`
3. Replace client ID/secret with sandbox app credentials
4. Replace plan IDs + webhook ID with sandbox values
5. Redeploy backend
