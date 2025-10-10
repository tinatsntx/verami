// file: src/tests/onboarding.int.test.ts
import http from 'http';
import request, { Response } from 'supertest';
import { createApp } from '../app';
import { initRealtime } from '../realtime/io';
import { prisma } from '../lib/prisma';

const resetDatabase = async () => {
  await prisma.message.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.match.deleteMany();
  await prisma.intake.deleteMany();
  await prisma.profile.deleteMany();
  await prisma.session.deleteMany();
  await prisma.verificationToken.deleteMany();
  await prisma.user.deleteMany();
};

const extractCookies = (res: Response) => {
  const header = res.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
};

describe('Onboarding flow', () => {
  let server: http.Server;

  beforeAll(async () => {
    await resetDatabase();
    const app = createApp();
    server = http.createServer(app);
    initRealtime(server);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    server.close();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  const bootstrapUser = async (agent: request.SuperTest<request.Test>) => {
    const email = 'intake@example.com';
    await agent.post('/auth/start-email').send({ email }).expect(204);
    const token = await prisma.verificationToken.findFirst({
      where: { target: email, type: 'EMAIL_MAGIC' }
    });
    const response = await agent.post('/auth/verify-email').send({ token: token?.token }).expect(200);
    return { cookies: extractCookies(response), email };
  };

  it('allows saving intake draft and submitting for review', async () => {
    const agent = request(server);
    const { cookies } = await bootstrapUser(agent);

    await agent
      .patch('/onboarding/intake')
      .set('Cookie', cookies)
      .send({ payload: { step: 1, answers: { hobby: 'Tennis' } } })
      .expect(200);

    const submitResponse = await agent.post('/onboarding/submit').set('Cookie', cookies).send().expect(200);

    expect(submitResponse.body.user.state).toBe('PENDING_REVIEW');
    expect(submitResponse.body.intake.status).toBe('SUBMITTED');

    const guard = await agent.get('/conversations').set('Cookie', cookies).expect(403);
    expect(guard.body.error.code).toBe('requires_state');
  });
});
