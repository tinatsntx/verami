import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../config/payments.js');
  vi.resetModules();
});

it('requests complete PayPal responses and uses stable request ids without calling a provider', async () => {
  vi.resetModules();
  vi.doMock('../config/payments.js', () => ({
    paymentsConfig: {
      paypal: {
        clientId: 'synthetic-client',
        clientSecret: 'synthetic-secret',
        baseUrl: 'https://example.test',
      },
    },
  }));
  const fetch = vi
    .fn()
    .mockImplementation(async (url: string) =>
      url.endsWith('/void')
        ? new Response(null, { status: 204 })
        : new Response(
            JSON.stringify(
              url.endsWith('/token')
                ? { access_token: 'synthetic-token', expires_in: 3600 }
                : { id: 'ORDER1', status: 'CREATED' },
            ),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
    );
  vi.stubGlobal('fetch', fetch);
  const { createHold, authorizeOrder, voidAuthorization } = await import('./stakeClient.js');
  await createHold(2000, 'USD', {
    customId: 'synthetic-stake',
    requestId: 'date-stake:synthetic-stake',
  });
  await authorizeOrder('ORDER1');
  await authorizeOrder('ORDER1');
  await expect(voidAuthorization('AUTH1')).resolves.toBeUndefined();
  const creation = fetch.mock.calls.find(([url]) => url.endsWith('/orders'))!;
  expect(creation[1].headers).toMatchObject({
    Prefer: 'return=representation',
    'PayPal-Request-Id': 'date-stake:synthetic-stake',
  });
  expect(JSON.parse(creation[1].body).purchase_units).toEqual([
    { custom_id: 'synthetic-stake', amount: { value: '20.00', currency_code: 'USD' } },
  ]);
  const authorizationCalls = fetch.mock.calls.filter(([url]) => url.endsWith('/authorize'));
  expect(authorizationCalls).toHaveLength(2);
  for (const [, init] of authorizationCalls)
    expect(init.headers).toMatchObject({
      Prefer: 'return=representation',
      'PayPal-Request-Id': 'date-stake-auth:ORDER1',
    });
});
