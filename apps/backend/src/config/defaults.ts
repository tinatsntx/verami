export const DEFAULTS = {
  pilotCity: process.env.PILOT_CITY || "Dallas",
  stakeCents: Number.parseInt(process.env.STAKE_DEFAULT_CENTS || "500", 10),
  planPriceId: process.env.STRIPE_PRICE_MONTHLY || "price_123",
  openAIModel: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
  openAiModel: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
};
