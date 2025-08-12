export const DEFAULTS = {
  pilotCity: process.env.PILOT_CITY || "Dallas",
  stakeCents: parseInt(process.env.STAKE_DEFAULT_CENTS || "500", 10),
  planPriceId: process.env.STRIPE_PRICE_MONTHLY || "price_123",
  openAiModel: process.env.OPENAI_MODEL || "gpt-4o-mini",
};
