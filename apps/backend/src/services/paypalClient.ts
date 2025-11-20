import { paymentsConfig } from "../config/payments.js";
import { getOptionalEnv } from "../shared/env.js";

type PaypalTokenResponse = {
  access_token: string;
  expires_in: number;
  token_type: string;
};

let cachedToken: { token: string; expiresAt: number } | null = null;

async function fetchAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 5000) {
    return cachedToken.token;
  }
  const { clientId, clientSecret, baseUrl } = paymentsConfig.paypal;
  const params = new URLSearchParams();
  params.append("grant_type", "client_credentials");

  const response = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`PayPal token error: ${response.status} ${text}`);
  }
  const data = (await response.json()) as PaypalTokenResponse;
  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cachedToken.token;
}

async function paypalRequest<TResponse>(path: string, init: RequestInit = {}): Promise<TResponse> {
  const token = await fetchAccessToken();
  const { baseUrl } = paymentsConfig.paypal;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init.headers as Record<string, string>),
    },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`PayPal request failed (${response.status}): ${text}`);
  }
  return (await response.json()) as TResponse;
}

type CreateSubscriptionResponse = {
  id: string;
  status: string;
  links?: Array<{ href: string; rel: string }>;
};

type PaypalSubscriptionDetail = {
  id: string;
  status: string;
  plan_id: string;
  custom_id?: string;
  subscriber?: {
    payer_id?: string;
    email_address?: string;
  };
  billing_info?: Record<string, any>;
};

export async function createPaypalSubscription(input: {
  planId: string;
  userId: string;
  returnUrl: string;
  cancelUrl: string;
}): Promise<CreateSubscriptionResponse> {
  return paypalRequest<CreateSubscriptionResponse>("/v1/billing/subscriptions", {
    method: "POST",
    body: JSON.stringify({
      plan_id: input.planId,
      custom_id: input.userId,
      application_context: {
        brand_name: "Verami",
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
      },
    }),
  });
}

export async function fetchPaypalSubscription(subscriptionId: string): Promise<PaypalSubscriptionDetail> {
  return paypalRequest<PaypalSubscriptionDetail>(`/v1/billing/subscriptions/${subscriptionId}`, { method: "GET" });
}

export function resolveAppUrl(path: string): string {
  const base = getOptionalEnv("APP_URL") ?? "http://127.0.0.1:5173";
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base.replace(/\/+$/, "")}${normalizedPath}`;
}

type CreateProductResponse = {
  id: string;
};

type CreatePlanResponse = {
  id: string;
  status: string;
};

export async function createPaypalProduct(input: { name: string; description?: string }): Promise<CreateProductResponse> {
  return paypalRequest<CreateProductResponse>("/v1/catalogs/products", {
    method: "POST",
    body: JSON.stringify({
      name: input.name,
      description: input.description ?? "",
      type: "SERVICE",
      category: "SOFTWARE",
    }),
  });
}

export async function createPaypalPlan(payload: Record<string, unknown>): Promise<CreatePlanResponse> {
  return paypalRequest<CreatePlanResponse>("/v1/billing/plans", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

type VerifyWebhookResponse = {
  verification_status: "SUCCESS" | "FAILURE";
};

export async function verifyPaypalWebhookSignature(input: {
  transmissionId: string;
  transmissionTime: string;
  certUrl: string;
  authAlgo: string;
  transmissionSig: string;
  webhookId: string;
  eventBody: Record<string, unknown>;
}): Promise<boolean> {
  const response = await paypalRequest<VerifyWebhookResponse>("/v1/notifications/verify-webhook-signature", {
    method: "POST",
    body: JSON.stringify({
      transmission_id: input.transmissionId,
      transmission_time: input.transmissionTime,
      cert_url: input.certUrl,
      auth_algo: input.authAlgo,
      transmission_sig: input.transmissionSig,
      webhook_id: input.webhookId,
      webhook_event: input.eventBody,
    }),
  });
  return response.verification_status === "SUCCESS";
}
