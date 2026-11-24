import { paymentsConfig } from "../config/payments.js";
import { getOptionalEnv } from "../shared/env.js";

type PaypalTokenResponse = {
  access_token: string;
  expires_in: number;
  token_type: string;
};

let cachedToken: { token: string; expiresAt: number } | null = null;

async function fetchAccessToken(signal?: AbortSignal): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 5000) {
    return cachedToken.token;
  }
  const { clientId, clientSecret, baseUrl } = paymentsConfig.paypal;
  const params = new URLSearchParams();
  params.append("grant_type", "client_credentials");

  const response = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    signal,
    headers: {
      Authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
    ...(signal ? { signal } : {}),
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
  const token = await fetchAccessToken(init.signal ?? undefined);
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
  if (response.status === 204) return undefined as TResponse;
  return (await response.json()) as TResponse;
}

type CreateSubscriptionResponse = {
  id: string;
  status: string;
  links?: Array<{ href: string; rel: string }>;
};

export type PaypalCycleExecution = {
  tenure_type?: string;
  cycles_completed?: number;
  cycles_remaining?: number;
  total_cycles?: number;
};

export type PaypalBillingInfo = {
  next_billing_time?: string;
  last_payment?: { time?: string };
  cycle_executions?: PaypalCycleExecution[];
};

export type PaypalSubscriptionDetail = {
  id: string;
  status: string;
  plan_id: string;
  custom_id?: string;
  subscriber?: {
    payer_id?: string;
    email_address?: string;
  };
  billing_info?: PaypalBillingInfo;
  start_time?: string;
  status_update_time?: string;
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

export async function fetchPaypalSubscription(subscriptionId: string, signal?: AbortSignal): Promise<PaypalSubscriptionDetail> {
  return paypalRequest<PaypalSubscriptionDetail>(`/v1/billing/subscriptions/${subscriptionId}`, { method: "GET", signal });
}

/** Bound on each PayPal call made while deleting an account (token request included). */
export const PAYPAL_SUBSCRIPTION_CALL_TIMEOUT_MS = 10_000;

/** A failed PayPal response. Carries the HTTP status only: provider bodies can hold payer data. */
export class PaypalApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("paypal_request_failed");
    this.name = "PaypalApiError";
    this.status = status;
  }
}

// Used only by the subscription calls below: bounded by a timeout, a 204 is a success, and a
// failure keeps no response body.
async function paypalSubscriptionCall(path: string, init: RequestInit): Promise<Response> {
  const signal = AbortSignal.timeout(PAYPAL_SUBSCRIPTION_CALL_TIMEOUT_MS);
  const token = await fetchAccessToken(signal);
  const { baseUrl } = paymentsConfig.paypal;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    await response.text().catch(() => "");
    throw new PaypalApiError(response.status);
  }
  return response;
}

/** The subscription's status, e.g. ACTIVE or CANCELLED. A PaypalApiError with 404 for an unknown id. */
export async function getPaypalSubscriptionStatus(subscriptionId: string): Promise<string> {
  const response = await paypalSubscriptionCall(
    `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { method: "GET" },
  );
  const detail = (await response.json()) as { status?: unknown };
  return typeof detail.status === "string" ? detail.status : "";
}

/**
 * Cancels a subscription. PayPal allows it only while ACTIVE or SUSPENDED (otherwise 422) and
 * answers 204 with no body.
 */
export async function cancelPaypalSubscription(subscriptionId: string, reason: string): Promise<void> {
  await paypalSubscriptionCall(`/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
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

type PaypalOrder = {
  id: string;
  status: string;
  links?: Array<{ href: string; rel: string }>;
};

type PaypalAuthorizationResponse = {
  id: string;
  status: string;
};

type PaypalCaptureResponse = {
  id: string;
  status: string;
};

export async function createPaypalOrder(input: {
  userId: string;
  dateId?: string | null;
  amount: string;
  currency: string;
}): Promise<PaypalOrder> {
  return paypalRequest<PaypalOrder>("/v2/checkout/orders", {
    method: "POST",
    body: JSON.stringify({
      intent: "AUTHORIZE",
      purchase_units: [
        {
          amount: { currency_code: input.currency.toUpperCase(), value: input.amount },
          custom_id: `${input.userId}:${input.dateId ?? ""}`,
        },
      ],
    }),
  });
}

export async function authorizePaypalOrder(orderId: string): Promise<PaypalAuthorizationResponse> {
  const response = await paypalRequest<{ purchase_units: Array<{ payments?: { authorizations?: PaypalAuthorizationResponse[] } }> }>(
    `/v2/checkout/orders/${orderId}/authorize`,
    { method: "POST" },
  );
  const authorization = response.purchase_units?.[0]?.payments?.authorizations?.[0];
  if (!authorization) {
    throw new Error("Unable to authorize PayPal order");
  }
  return authorization;
}

export async function capturePaypalAuthorization(authorizationId: string): Promise<PaypalCaptureResponse> {
  return paypalRequest<PaypalCaptureResponse>(`/v2/payments/authorizations/${authorizationId}/capture`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

/** The authorization's status, e.g. CREATED, CAPTURED or VOIDED. Throws on a non-2xx reply. */
export async function getPaypalAuthorizationStatus(authorizationId: string): Promise<string> {
  const detail = await paypalRequest<{ status?: unknown }>(
    `/v2/payments/authorizations/${encodeURIComponent(authorizationId)}`,
    { method: "GET" },
  );
  return typeof detail?.status === "string" ? detail.status : "";
}

/** PayPal answers a void with 204 No Content or with 200 and a JSON body; both are success. */
export async function voidPaypalAuthorization(authorizationId: string): Promise<void> {
  await paypalRequest(`/v2/payments/authorizations/${authorizationId}/void`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}
