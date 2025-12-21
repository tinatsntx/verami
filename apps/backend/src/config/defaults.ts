import { getOptionalEnv } from "../shared/env.js";

const openAIModel = getOptionalEnv("OPENAI_MODEL") ?? "gpt-5.2";
const planPriceId =
  getOptionalEnv("STRIPE_VERAMI_MONTHLY_PRICE_ID") ??
  getOptionalEnv("STRIPE_PRICE_MONTHLY") ??
  "price_123";

export const DEFAULTS = {
  pilotCity: getOptionalEnv("PILOT_CITY") ?? "Dallas",
  stakeCents: getOptionalEnv("STAKE_DEFAULT_CENTS") ?? 500,
  planPriceId,
  openAIModel,
  openAiModel: openAIModel,
};
