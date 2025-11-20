#!/usr/bin/env ts-node
import { paymentsConfig } from "../../apps/backend/src/config/payments.js";
import { createPaypalPlan, createPaypalProduct } from "../../apps/backend/src/services/paypalClient.js";

async function main() {
  if (process.env.PAYPAL_PLAN_ID_VERAMI_MONTHLY) {
    console.log("PAYPAL_PLAN_ID_VERAMI_MONTHLY already set:", process.env.PAYPAL_PLAN_ID_VERAMI_MONTHLY);
    return;
  }

  const product = await createPaypalProduct({
    name: "Verami Membership",
    description: "Monthly membership with concierge access",
  });

  const plan = await createPaypalPlan({
    product_id: product.id,
    name: "Verami Monthly Plan",
    description: "Verami concierge plan with 7-day trial",
    billing_cycles: [
      {
        frequency: { interval_unit: "DAY", interval_count: 7 },
        tenure_type: "TRIAL",
        sequence: 1,
        total_cycles: 1,
        pricing_scheme: { fixed_price: { value: "0", currency_code: "USD" } },
      },
      {
        frequency: { interval_unit: "MONTH", interval_count: 1 },
        tenure_type: "REGULAR",
        sequence: 2,
        total_cycles: 0,
        pricing_scheme: { fixed_price: { value: "19", currency_code: "USD" } },
      },
    ],
    payment_preferences: {
      auto_bill_outstanding: true,
      setup_fee_failure_action: "CONTINUE",
      payment_failure_threshold: 1,
    },
    taxes: { percentage: "0", inclusive: false },
  });

  console.log("Created PayPal plan:", plan.id);
  console.log("Set PAYPAL_PLAN_ID_VERAMI_MONTHLY to this value in your environment.");
}

main().catch((err) => {
  console.error("Failed to create PayPal plan", err);
  process.exit(1);
});
