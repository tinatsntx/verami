// apps/mobile/src/services/config.ts
export const API_URL =
  process.env.API_URL || "http://127.0.0.1:4000";

export const endpoints = {
  conciergePing: `${API_URL}/v1/concierge/ping`,
  conciergeIntakeStart: `${API_URL}/v1/concierge/intake/start`, // <-- SLASH, not colon
};
