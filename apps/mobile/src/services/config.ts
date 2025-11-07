export const API_URL =
  (process.env as any)?.EXPO_PUBLIC_API_URL || "http://127.0.0.1:4000";

export const INTAKE_WEB_URL =
  (process.env as any)?.EXPO_PUBLIC_INTAKE_WEB_URL || "https://app.joinduet.com/intake";

export const SIGNALING_URL =
  (process.env as any)?.EXPO_PUBLIC_SIGNALING_URL || "ws://127.0.0.1:4200/signaling";
