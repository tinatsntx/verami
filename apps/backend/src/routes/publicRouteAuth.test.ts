import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../app';

const app = createApp();

describe('member route authentication boundaries', () => {
  it.each([
    ['GET', '/v1/calendar/list?email=member@example.com'],
    ['POST', '/v1/photos/analyze-url'],
    ['POST', '/v1/feedback'],
  ] as const)('rejects unauthenticated %s %s requests', async (method, path) => {
    const response = await request(app)[method.toLowerCase() as 'get' | 'post'](path).send({
      email: 'member@example.com',
      imageUrl: 'https://example.com/photo.jpg',
      matchId: 'match-1',
      action: 'more_like_this',
    });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });
});
