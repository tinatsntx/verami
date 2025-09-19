import { env } from "@duet/config";

export const DEFAULTS = {
  pilotCity: env.PILOT_CITY,
  stakeCents: env.STAKE_DEFAULT_CENTS,
  planPriceID: env.STRIPE_PRICE_MONTHLY ?? "price_123",
  openAIModel: env.OPENAI_MODEL,
};