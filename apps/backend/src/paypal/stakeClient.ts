import { paymentsConfig } from "../config/payments.js";

export type PaypalAmount = { currency_code: string; value: string };

export type PaypalOrder = {
  id: string;
  status: string;
  intent?: string;
  links?: Array<{ href: string; rel: string; method?: string }>;
  purchase_units?: Array<{
    custom_id?: string;
    amount?: PaypalAmount;
    payments?: {
      authorizations?: Array<{ id: string; status: string; amount?: PaypalAmount }>;
    };
  }>;
};

type CreateHoldOptions = {
  returnUrl?: string;
  cancelUrl?: string;
  customId?: string;
  requestId?: string;
};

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

async function paypalRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function createHold(amountCents: number, currency: string, options: CreateHoldOptions = {}) {
  const amountValue = (amountCents / 100).toFixed(2);
  const applicationContext: Record<string, string> = {
    brand_name: "Verami",
  };
  if (options.returnUrl) {
    applicationContext.return_url = options.returnUrl;
  }
  if (options.cancelUrl) {
    applicationContext.cancel_url = options.cancelUrl;
  }
  if (options.returnUrl || options.cancelUrl) {
    applicationContext.user_action = "PAY_NOW";
    applicationContext.shipping_preference = "NO_SHIPPING";
  }
  const order = await paypalRequest<PaypalOrder>("/v2/checkout/orders", {
    method: "POST",
    headers: {
      Prefer: "return=representation",
      ...(options.requestId ? { "PayPal-Request-Id": options.requestId } : {}),
    },
    body: JSON.stringify({
      intent: "AUTHORIZE",
      purchase_units: [
        {
          ...(options.customId ? { custom_id: options.customId } : {}),
          amount: {
            currency_code: currency.toUpperCase(),
            value: amountValue,
          },
        },
      ],
      application_context: applicationContext,
    }),
  });
  return order;
}

export async function getOrder(orderId: string): Promise<PaypalOrder> {
  return paypalRequest<PaypalOrder>(`/v2/checkout/orders/${orderId}`, {
    method: "GET",
  });
}

export function getApprovalLink(order: PaypalOrder): string | null {
  const href = order.links?.find((link) => link.rel === "approve" && typeof link.href === "string")?.href ?? null;
  return href && href.trim().length ? href : null;
}

export async function authorizeOrder(orderId: string): Promise<PaypalOrder> {
  return paypalRequest<PaypalOrder>(`/v2/checkout/orders/${orderId}/authorize`, {
    method: "POST",
    headers: {
      Prefer: "return=representation",
      "PayPal-Request-Id": `date-stake-auth:${orderId}`,
    },
  });
}

export async function voidAuthorization(authorizationId: string): Promise<void> {
  await paypalRequest(`/v2/payments/authorizations/${authorizationId}/void`, {
    method: "POST",
  });
}
