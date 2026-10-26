import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountDeletionRouter } from './accountDeletion';
import * as service from '../services/accountDeletionService';
import { errorHandler } from '../middleware/errors';

const owner = 'synthetic-privacy-owner';
const intents = ['deletion', 'export', 'cancel_deletion'] as const;
const routes = {
  deletion: ['/deletion-requests', 202],
  export: ['/deletion-export', 201],
  cancel_deletion: ['/deletion-requests/cancel', 200],
} as const;

function appFor(userId: string | null = owner) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (userId) req.user = { id: userId };
    next();
  });
  app.use('/v1/account', accountDeletionRouter);
  app.use(errorHandler({ error: vi.fn() }));
  return app;
}

beforeEach(() => {
  vi.stubEnv('ACCOUNT_DELETION_REAUTH_SECRET', 'synthetic-privacy-proof-secret');
  vi.spyOn(service, 'requestAccountDeletion').mockResolvedValue({ status: 'pending' } as never);
  vi.spyOn(service, 'requestDataExport').mockResolvedValue({ status: 'ready' } as never);
  vi.spyOn(service, 'cancelAccountDeletionRequest').mockResolvedValue({
    status: 'cancelled',
  } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('route-selected privacy proof intent', () => {
  it.each(intents)('issues and consumes %s proof only at the intended route', async (intent) => {
    const app = appFor();
    const issued = await request(app)
      .post('/v1/account/deletion-requests/reauth')
      .send({ intent, ...(intent === 'deletion' ? { confirmText: 'DELETE' } : {}) })
      .expect(200);
    for (const target of intents) {
      const [path, status] = routes[target];
      const response = await request(app)
        .post(`/v1/account${path}`)
        .set('X-Session-Reauth', String(issued.body.data.timestamp))
        .set('X-Session-Reauth-Signature', issued.body.data.signature)
        .send({});
      expect(response.status).toBe(intent === target ? status : 401);
    }
    expect(service.requestAccountDeletion).toHaveBeenCalledTimes(intent === 'deletion' ? 1 : 0);
    expect(service.requestDataExport).toHaveBeenCalledTimes(intent === 'export' ? 1 : 0);
    expect(service.cancelAccountDeletionRequest).toHaveBeenCalledTimes(
      intent === 'cancel_deletion' ? 1 : 0,
    );
  });

  it('still requires the deletion confirmation and authenticated subject', async () => {
    await request(appFor())
      .post('/v1/account/deletion-requests/reauth')
      .send({ intent: 'deletion' })
      .expect(400);
    await request(appFor(null))
      .post('/v1/account/deletion-requests/reauth')
      .send({ intent: 'export' })
      .expect(401);
    expect(service.requestAccountDeletion).not.toHaveBeenCalled();
  });
});
