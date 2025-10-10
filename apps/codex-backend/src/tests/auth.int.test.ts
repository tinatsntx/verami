// file: src/tests/auth.int.test.ts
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

describe('Auth flows', () => {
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

  it('creates user on email verification and returns VERIFIED_ONBOARDING', async () => {
    const agent = request(server);
    const email = 'user@example.com';

    await agent.post('/auth/start-email').send({ email }).expect(204);

    const token = await prisma.verificationToken.findFirst({
      where: { target: email, type: 'EMAIL_MAGIC' }
    });
    expect(token).toBeTruthy();

    const verifyResponse = await agent.post('/auth/verify-email').send({ token: token?.token }).expect(200);

    expect(verifyResponse.body.user.state).toBe('VERIFIED_ONBOARDING');
    const cookies = extractCookies(verifyResponse);
    expect(cookies.length).toBeGreaterThan(0);
    const me = await agent.get('/me').set('Cookie', cookies).expect(200);
    expect(me.body.user.email).toBe(email);
    expect(me.body.features.canAccessIntake).toBe(true);
  });
});
