import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  PAYPAL_SUBSCRIPTION_CALL_TIMEOUT_MS,
  PaypalApiError,
  cancelPaypalSubscription,
  fetchPaypalSubscription,
  getPaypalAuthorizationStatus,
  getPaypalSubscriptionStatus,
  voidPaypalAuthorization,
} from './paypalClient';

const reason = "Account deleted at the member's request";

// Global fetch is replaced for these unit tests only; nothing leaves the process.
function mockFetch(respond: () => Response) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (String(input).endsWith('/v1/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'synthetic-token', expires_in: 3600 }), {
        status: 200,
      });
    }
    return respond();
  });
}

function subscriptionCall(fetchMock: ReturnType<typeof mockFetch>) {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/v1/billing/subscriptions/'));
  expect(call).toBeDefined();
  return { url: String(call![0]), init: call![1] as RequestInit };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('cancelPaypalSubscription', () => {
  it('sends the required reason and treats 204 No Content as success', async () => {
    const fetchMock = mockFetch(() => new Response(null, { status: 204 }));

    await expect(cancelPaypalSubscription('I-SYNTHETIC1', reason)).resolves.toBeUndefined();

    const { url, init } = subscriptionCall(fetchMock);
    expect(url.endsWith('/v1/billing/subscriptions/I-SYNTHETIC1/cancel')).toBe(true);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ reason });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(PAYPAL_SUBSCRIPTION_CALL_TIMEOUT_MS).toBe(10_000);
  });

  it('throws a status-only error without the response body', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ name: 'UNPROCESSABLE_ENTITY', payer: 'payer@example.test' }), {
          status: 422,
        }),
    );

    const error = await cancelPaypalSubscription('I-SYNTHETIC1', reason).catch((caught) => caught);

    expect(error).toBeInstanceOf(PaypalApiError);
    expect(error.status).toBe(422);
    expect(JSON.stringify({ message: error.message, ...error })).not.toContain('example.test');
  });
});

describe('getPaypalSubscriptionStatus', () => {
  it('returns only the status', async () => {
    const fetchMock = mockFetch(
      () =>
        new Response(
          JSON.stringify({ id: 'I-SYNTHETIC2', status: 'ACTIVE', subscriber: { email_address: 'x@example.test' } }),
          { status: 200 },
        ),
    );

    await expect(getPaypalSubscriptionStatus('I-SYNTHETIC2')).resolves.toBe('ACTIVE');
    const { url, init } = subscriptionCall(fetchMock);
    expect(url.endsWith('/v1/billing/subscriptions/I-SYNTHETIC2')).toBe(true);
    expect(init.method).toBe('GET');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports 404 as a PaypalApiError with that status', async () => {
    mockFetch(() => new Response(JSON.stringify({ name: 'RESOURCE_NOT_FOUND' }), { status: 404 }));

    const error = await getPaypalSubscriptionStatus('I-UNKNOWN').catch((caught) => caught);

    expect(error).toBeInstanceOf(PaypalApiError);
    expect(error.status).toBe(404);
  });
});

function authorizationCall(fetchMock: ReturnType<typeof mockFetch>) {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/v2/payments/authorizations/'));
  expect(call).toBeDefined();
  return { url: String(call![0]), init: call![1] as RequestInit };
}

describe('voidPaypalAuthorization', () => {
  it('treats 204 No Content with an empty body as success', async () => {
    const fetchMock = mockFetch(() => new Response(null, { status: 204 }));

    await expect(voidPaypalAuthorization('AUTH-SYNTHETIC1')).resolves.toBeUndefined();

    const { url, init } = authorizationCall(fetchMock);
    expect(url.endsWith('/v2/payments/authorizations/AUTH-SYNTHETIC1/void')).toBe(true);
    expect(init.method).toBe('POST');
  });

  it('treats 200 with a JSON body as success', async () => {
    mockFetch(() => new Response(JSON.stringify({ id: 'AUTH-SYNTHETIC1', status: 'VOIDED' }), { status: 200 }));

    await expect(voidPaypalAuthorization('AUTH-SYNTHETIC1')).resolves.toBeUndefined();
  });

  it('rejects on 422', async () => {
    mockFetch(() => new Response(JSON.stringify({ name: 'UNPROCESSABLE_ENTITY' }), { status: 422 }));

    await expect(voidPaypalAuthorization('AUTH-SYNTHETIC1')).rejects.toThrow(/\(422\)/);
  });
});

describe('getPaypalAuthorizationStatus', () => {
  it('returns the authorization status', async () => {
    const fetchMock = mockFetch(
      () => new Response(JSON.stringify({ id: 'AUTH-SYNTHETIC2', status: 'VOIDED' }), { status: 200 }),
    );

    await expect(getPaypalAuthorizationStatus('AUTH-SYNTHETIC2')).resolves.toBe('VOIDED');
    const { url, init } = authorizationCall(fetchMock);
    expect(url.endsWith('/v2/payments/authorizations/AUTH-SYNTHETIC2')).toBe(true);
    expect(init.method).toBe('GET');
  });

  it('rejects on 404', async () => {
    mockFetch(() => new Response(JSON.stringify({ name: 'RESOURCE_NOT_FOUND' }), { status: 404 }));

    await expect(getPaypalAuthorizationStatus('AUTH-UNKNOWN')).rejects.toThrow(/\(404\)/);
  });
});

describe('paypalRequest body handling', () => {
  it('still returns the parsed body for a body-returning call', async () => {
    mockFetch(
      () => new Response(JSON.stringify({ id: 'I-SYNTHETIC3', status: 'ACTIVE', plan_id: 'P-SYNTHETIC' }), { status: 200 }),
    );

    await expect(fetchPaypalSubscription('I-SYNTHETIC3')).resolves.toEqual({
      id: 'I-SYNTHETIC3',
      status: 'ACTIVE',
      plan_id: 'P-SYNTHETIC',
    });
  });
});
