import { postJSON } from "./http";

type StripeSessionPayload = {
  userId: string;
};

type StripeSessionResponse = {
  ok: boolean;
  url?: string;
  error?: string;
};

async function requestSession(path: string, payload: StripeSessionPayload): Promise<string> {
  const result = await postJSON<StripeSessionResponse>(path, payload);
  if (!result.ok || typeof result.url !== "string") {
    throw new Error(result.error ?? "Stripe session unavailable");
  }
  return result.url;
}

export async function createCheckoutSession(userId: string): Promise<string> {
  return requestSession("/api/stripe/checkout-session", { userId });
}

export async function createPortalSession(userId: string): Promise<string> {
  return requestSession("/api/stripe/portal-session", { userId });
}
