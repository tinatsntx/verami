import { paymentsConfig } from "../config/payments.js";

type PaypalOrder = {
  id: string;
  status: string;
  links?: Array<{ href: string; rel: string; method?: string }>;
  purchase_units?: Array<{
    payments?: {
      authorizations?: Array<{ id: string; status: string }>;
    };
  }>;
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
  return (await response.json()) as T;
}

export async function createHold(amountCents: number, currency: string) {
  const amountValue = (amountCents / 100).toFixed(2);
  const order = await paypalRequest<PaypalOrder>("/v2/checkout/orders", {
    method: "POST",
    body: JSON.stringify({
      intent: "AUTHORIZE",
      purchase_units: [
        {
          amount: {
            currency_code: currency.toUpperCase(),
            value: amountValue,
          },
        },
      ],
      application_context: {
        brand_name: "Verami",
      },
    }),
  });
  return order;
}

export async function authorizeOrder(orderId: string): Promise<PaypalOrder> {
  return paypalRequest<PaypalOrder>(`/v2/checkout/orders/${orderId}/authorize`, {
    method: "POST",
  });
}

export async function voidAuthorization(authorizationId: string): Promise<void> {
  await paypalRequest(`/v2/payments/authorizations/${authorizationId}/void`, {
    method: "POST",
  });
}
