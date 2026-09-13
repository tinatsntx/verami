import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../db/prisma';
import { AppError, asyncHandler } from '../middleware/errors';
import { mobileEnabled, mobileEventVisible, recordMobileEvent } from '../services/mobileEvents';
import { apnsConfigured } from '../services/mobilePush';
export const mobileRouter = Router();
const streams = new Map<string, number>();
mobileRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
mobileRouter.get('/config', asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, email: true, intakeComplete: true } });
  if (!user) throw new AppError(401, 'UNAUTHORIZED');
  res.json({ user, credentialsEnabled: process.env.NATIVE_MEMBER_SETTINGS_ENABLED === 'true' && process.env.CREDENTIALS_ENABLED === '1', journeyEnabled: mobileEnabled(), eventsEnabled: mobileEnabled(), pushEnabled: mobileEnabled() && process.env.NATIVE_PUSH_ENABLED === 'true' && apnsConfigured(), preferencesEnabled: process.env.NATIVE_MEMBER_SETTINGS_ENABLED === 'true', membershipEnabled: process.env.NATIVE_MEMBER_SETTINGS_ENABLED === 'true', emailPreferencesEnabled: process.env.NATIVE_MEMBER_SETTINGS_ENABLED === 'true', rcfaEnabled: process.env.FEATURE_RCFA_ENABLED === 'true' });
}));
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'INVALID_REQUEST', 'Please check your settings and try again.');
  return result.data;
}
const preferencesSchema = z.object({ enabled: z.boolean(), messages: z.boolean(), introductions: z.boolean(), plans: z.boolean() }).strict();
mobileRouter.get('/notifications', asyncHandler(async (req, res) => {
  const settings = await prisma.notificationPreference.findUnique({ where: { userId: req.user!.id } });
  res.json({ enabled: settings?.enabled ?? false, messages: settings?.messages ?? true, introductions: settings?.introductions ?? true, plans: settings?.plans ?? true });
}));
mobileRouter.put('/notifications', asyncHandler(async (req, res) => {
  const data = parse(preferencesSchema, req.body), userId = req.user!.id;
  await prisma.$transaction(async tx => {
    await tx.notificationPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    const audit = await tx.adminAudit.create({ data: { actor: `member:${userId}`, action: 'member.push_preferences.saved', entityType: 'user', entityId: userId } });
    if (mobileEnabled()) await recordMobileEvent(tx, { userId, kind: 'sync', dedupeKey: `push-preferences:${audit.id}` });
  });
  res.json(data);
}));
mobileRouter.post('/devices', rateLimit({ windowMs: 60_000, limit: 15, keyGenerator: req => (req as unknown as { user: { id: string } }).user.id }) as unknown as RequestHandler, asyncHandler(async (req, res) => {
  if (!req.user?.nativeSessionId) throw new AppError(403, 'NATIVE_SESSION_REQUIRED');
  const data = parse(z.object({ token: z.string().regex(/^[a-f0-9]{64,256}$/), environment: z.enum(['sandbox', 'production']) }).strict(), req.body);
  const deviceKey = { token: data.token!, environment: data.environment! };
  const device = await prisma.mobileDevice.upsert({ where: { token_environment: deviceKey }, create: { ...deviceKey, userId: req.user.id, sessionId: req.user.nativeSessionId }, update: { userId: req.user.id, sessionId: req.user.nativeSessionId, enabled: true } });
  res.json({ id: device.id });
}));
mobileRouter.delete('/devices/:id', asyncHandler(async (req, res) => {
  const id = parse(z.string().uuid(), req.params.id);
  await prisma.mobileDevice.deleteMany({ where: { id, userId: req.user!.id } }); res.json({ ok: true });
}));
mobileRouter.get('/events', asyncHandler(async (req, res) => {
  if (!mobileEnabled()) throw new AppError(503, 'JOURNEY_UNAVAILABLE');
  const userId = req.user!.id;
  const raw = req.header('Last-Event-ID');
  if (raw && !/^\d{1,18}$/.test(raw)) throw new AppError(400, 'INVALID_CURSOR');
  const latest = (await prisma.mobileEvent.findFirst({ where: { userId }, orderBy: { id: 'desc' }, select: { id: true } }))?.id ?? 0n;
  let cursor = raw && BigInt(raw) <= latest ? BigInt(raw) : latest;
  if ((streams.get(userId) ?? 0) >= 3) throw new AppError(429, 'TOO_MANY_STREAMS');
  streams.set(userId, (streams.get(userId) ?? 0) + 1);
  res.setHeader('Content-Type', 'text/event-stream'); res.setHeader('X-Accel-Buffering', 'no'); res.setHeader('Connection', 'keep-alive'); res.flushHeaders();
  res.write(`id: ${cursor}\nevent: change\ndata: {"kind":"sync"}\n\n`);
  let closed = false, timer: NodeJS.Timeout | undefined;
  res.on('close', () => { const remaining = (streams.get(userId) ?? 1) - 1; if (remaining > 0) streams.set(userId, remaining); else streams.delete(userId); closed = true; if (timer) clearTimeout(timer); });
  const expires = Math.min(Date.now() + 10 * 60_000, (req.user!.tokenExpiresAt ?? Date.now() / 1000 + 600) * 1000);
  const tick = async () => {
    if (closed) return;
    try {
      if (!mobileEnabled() || Date.now() >= expires || !(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) { res.end(); return; }
      if (req.user!.nativeSessionId && !(await prisma.nativeSession.findFirst({ where: { id: req.user!.nativeSessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } } }))) { res.end(); return; }
      const events = await prisma.mobileEvent.findMany({ where: { userId, id: { gt: cursor } }, orderBy: { id: 'asc' }, take: 100 });
      for (const event of events) {
        cursor = event.id;
        const visible = await mobileEventVisible(userId, event.matchId);
        // Invisible events advance the cursor but disclose no connection identifiers.
        if (closed || !res.write(`id: ${cursor}\nevent: change\ndata: ${JSON.stringify(visible ? { kind: event.kind, matchId: event.matchId } : { kind: 'sync' })}\n\n`)) { res.end(); return; }
      }
      if (!closed) res.write(': heartbeat\n\n');
    } catch { res.end(); return; }
    if (!closed) timer = setTimeout(() => void tick(), 2500);
  };
  void tick();
}));
