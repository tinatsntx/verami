// file: src/tests/messaging.int.test.ts
import http from 'http';
import bcrypt from 'bcryptjs';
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

describe('Messaging flow', () => {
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

  const createAdmin = async (agent: request.SuperTest<request.Test>) => {
    const password = 'AdminPass123!';
    const passwordHash = await bcrypt.hash(password, 10);
    const admin = await prisma.user.create({
      data: {
        email: 'admin@example.com',
        emailVerifiedAt: new Date(),
        role: 'ADMIN',
        state: 'ACTIVE',
        passwordHash
      }
    });
    await prisma.profile.create({
      data: {
        userId: admin.id,
        displayName: 'Admin',
        visible: false
      }
    });

    const response = await agent
      .post('/auth/admin/login')
      .send({ email: admin.email, password })
      .expect(200);

    return {
      cookies: extractCookies(response),
      adminId: admin.id
    };
  };

  const bootstrapUser = async (agent: request.SuperTest<request.Test>, email: string) => {
    await agent.post('/auth/start-email').send({ email }).expect(204);
    const token = await prisma.verificationToken.findFirst({
      where: { target: email, type: 'EMAIL_MAGIC' }
    });
    const verifyResponse = await agent.post('/auth/verify-email').send({ token: token?.token }).expect(200);
    const cookies = extractCookies(verifyResponse);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email }
    });

    await agent
      .patch('/onboarding/intake')
      .set('Cookie', cookies)
      .send({ payload: { about: 'Testing user' } })
      .expect(200);

    await agent.post('/onboarding/submit').set('Cookie', cookies).send().expect(200);

    return { cookies, user };
  };

  const approveUser = async (
    agent: request.SuperTest<request.Test>,
    adminCookies: string[],
    userId: string
  ) => {
    return agent.post(`/admin/users/${userId}/approve`).set('Cookie', adminCookies).send().expect(200);
  };

  it('allows active users to match and exchange messages', async () => {
    const agent = request(server);
    const admin = await createAdmin(agent);

    const userOne = await bootstrapUser(agent, 'one@example.com');
    const userTwo = await bootstrapUser(agent, 'two@example.com');

    await approveUser(agent, admin.cookies, userOne.user.id);
    await approveUser(agent, admin.cookies, userTwo.user.id);

    const likeResponse = await agent
      .post(`/matches/${userTwo.user.id}/like`)
      .set('Cookie', userOne.cookies)
      .send()
      .expect(200);

    expect(likeResponse.body.match.status).toBe('PENDING');

    const acceptResponse = await agent
      .post(`/matches/${userOne.user.id}/like`)
      .set('Cookie', userTwo.cookies)
      .send()
      .expect(200);

    expect(acceptResponse.body.match.status).toBe('ACCEPTED');

    const conversations = await agent.get('/conversations').set('Cookie', userOne.cookies).expect(200);
    expect(conversations.body.conversations).toHaveLength(1);
    const conversationId = conversations.body.conversations[0].id;

    await agent
      .post(`/conversations/${conversationId}/messages`)
      .set('Cookie', userOne.cookies)
      .send({ body: 'Hello there!' })
      .expect(201);

    const messages = await agent
      .get(`/conversations/${conversationId}/messages`)
      .set('Cookie', userTwo.cookies)
      .expect(200);

    expect(messages.body.messages[0].body).toBe('Hello there!');
  });
});
