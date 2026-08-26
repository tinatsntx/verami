#!/usr/bin/env ts-node
import { TRIAL_DAYS } from "@duet/shared";
import { createPaypalPlan, createPaypalProduct } from "../../apps/backend/src/services/paypalClient.js";

const resolveEnv = (...keys: string[]): string | null => {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return null;
};

const buildPlanPayload = (priceUsd: string, name: string, description: string) => ({
  name,
  description,
  billing_cycles: [
    {
      frequency: { interval_unit: "DAY", interval_count: TRIAL_DAYS },
      tenure_type: "TRIAL" as const,
      sequence: 1,
      total_cycles: 1,
      pricing_scheme: { fixed_price: { value: "0", currency_code: "USD" } },
    },
    {
      frequency: { interval_unit: "MONTH", interval_count: 1 },
      tenure_type: "REGULAR" as const,
      sequence: 2,
      total_cycles: 0,
      pricing_scheme: { fixed_price: { value: priceUsd, currency_code: "USD" } },
    },
  ],
  payment_preferences: {
    auto_bill_outstanding: true,
    setup_fee_failure_action: "CONTINUE" as const,
    payment_failure_threshold: 1,
  },
  taxes: { percentage: "0", inclusive: false },
});

async function ensurePlan(options: {
  envKeys: string[];
  productName: string;
  productDescription: string;
  planName: string;
  planDescription: string;
  priceUsd: string;
}): Promise<{ planId: string; created: boolean }> {
  const existing = resolveEnv(...options.envKeys);
  if (existing) {
    return { planId: existing, created: false };
  }

  const product = await createPaypalProduct({
    name: options.productName,
    description: options.productDescription,
  });

  const plan = await createPaypalPlan({
    product_id: product.id,
    ...buildPlanPayload(options.priceUsd, options.planName, options.planDescription),
  });

  return { planId: plan.id, created: true };
}

async function main() {
  const founding = await ensurePlan({
    envKeys: [
      "PAYPAL_PLAN_ID_FOUNDING_VERIFIED",
      "PAYPAL_PLAN_ID_VERAMI_FOUNDING",
      "PAYPAL_PLAN_ID_FOUNDING",
      "PAYPAL_PLAN_ID_FOUNDING_MONTHLY",
    ],
    productName: "Verami Founding Verified",
    productDescription: "Seat-capped Founding Verified plan for the Texas statewide beta",
    planName: "Verami Founding Verified",
    planDescription: `Founding Verified with ${TRIAL_DAYS}-day trial`,
    priceUsd: "7",
  });

  const verified = await ensurePlan({
    envKeys: ["PAYPAL_PLAN_ID_VERAMI_MONTHLY", "PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP", "PAYPAL_PLAN_ID"],
    productName: "Verami Verified",
    productDescription: "Standard Verified plan with concierge priority",
    planName: "Verami Verified",
    planDescription: `Verified plan with ${TRIAL_DAYS}-day trial`,
    priceUsd: "19",
  });

  console.log("");
  console.log(
    founding.created
      ? "Created Founding Verified plan:"
      : "Founding Verified plan already configured in environment:",
    founding.planId,
  );
  console.log(
    verified.created ? "Created Verified plan:" : "Verified plan already configured in environment:",
    verified.planId,
  );
  console.log("");
  console.log("Set these env vars in Render (global + backend service) and redeploy:");
  console.log(`PAYPAL_PLAN_ID_FOUNDING_VERIFIED=${founding.planId}`);
  console.log(`PAYPAL_PLAN_ID_VERAMI_MONTHLY=${verified.planId}`);
  console.log("PAYPAL_ENV=live");
  console.log("");
  console.log("Optional:");
  console.log("FOUNDING_VERIFIED_SEAT_CAP=500");
  console.log("PAYPAL_WEBHOOK_ID=<live webhook id from developer.paypal.com>");
  console.log("");
  console.log("Do not use label-style values such as:");
  for (const bad of ["verami_monthly_19", "verami_usd"]) {
    console.log(`  - ${bad}`);
  }
}

main().catch((err) => {
  console.error("Failed to create PayPal plans", err);
  process.exit(1);
});
