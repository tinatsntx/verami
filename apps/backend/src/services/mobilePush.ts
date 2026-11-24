import http2 from 'node:http2';
import jwt from 'jsonwebtoken';
import type { Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
import { lockMemberPair } from './memberBlocks';
import { mobileEventVisible, pushEnabled } from './mobileEvents';
export type PushResult = { status: number; reason?: string };
export type PushSender = (input: { token: string; environment: string; eventId: string; matchId: string | null; kind: string }) => Promise<PushResult>;
let cachedJWT: { token: string; until: number } | undefined;
export const apnsConfigured = () => Boolean(process.env.APNS_TEAM_ID && process.env.APNS_KEY_ID && process.env.APNS_PRIVATE_KEY);
const sendAPNs: PushSender = async input => {
  if (!apnsConfigured()) throw new Error('APNS_NOT_CONFIGURED');
  if (!cachedJWT || cachedJWT.until < Date.now()) cachedJWT = { token: jwt.sign({}, process.env.APNS_PRIVATE_KEY!.replace(/\\n/g, '\n'), { algorithm: 'ES256', issuer: process.env.APNS_TEAM_ID!, keyid: process.env.APNS_KEY_ID!, expiresIn: '50m' }), until: Date.now() + 40 * 60_000 };
  const authorization = cachedJWT.token;
  return new Promise((resolve, reject) => {
    const client = http2.connect(input.environment === 'production' ? 'https://api.push.apple.com' : 'https://api.sandbox.push.apple.com');
    client.on('error', () => { client.destroy(); reject(new Error('APNS_CONNECTION')); });
    const request = client.request({ ':method': 'POST', ':path': `/3/device/${input.token}`, authorization: `bearer ${authorization}`, 'apns-topic': process.env.APNS_BUNDLE_ID || 'app.verami.ios', 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400), 'apns-collapse-id': `verami-${input.matchId || input.kind}` });
    let status = 0, body = '';
    request.setTimeout(8000, () => { request.close(); client.destroy(); reject(new Error('APNS_TIMEOUT')); });
    request.on('response', headers => { status = Number(headers[':status']); });
    request.on('data', chunk => { if (body.length < 4096) body += String(chunk); });
    request.on('error', () => { client.destroy(); reject(new Error('APNS_REQUEST')); });
    request.on('end', () => { client.close(); let reason: string | undefined; try { reason = JSON.parse(body).reason; } catch { /* APNs can return an empty body. */ } resolve({ status, reason: reason?.replace(/[^A-Za-z]/g, '').slice(0, 64) }); });
    const text = input.kind === 'message' ? 'You have a new message.' : input.kind === 'introduction' ? 'An introduction is ready for you.' : 'There’s an update to your date plan.';
    request.end(JSON.stringify({ aps: { alert: { title: 'Verami', body: text }, sound: 'default', 'thread-id': 'verami-updates' }, eventId: input.eventId, matchId: input.matchId }));
  });
};
async function sessionAllowed(tx: Prisma.TransactionClient, userId: string, sessionId: string) {
  return Boolean(await tx.nativeSession.findFirst({ where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } } }));
}
export async function deliverMobilePushBatch(send: PushSender = sendAPNs) {
  if (!pushEnabled() || (send === sendAPNs && !apnsConfigured())) return 0;
  const candidates = await prisma.mobileDelivery.findMany({ where: { status: 'pending', nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: 'asc' }, take: 25, include: { event: true } });
  let delivered = 0;
  for (const candidate of candidates) {
    await prisma.$transaction(async tx => {
      // Use the same lock order as blocking. A completed block prevents subsequent delivery.
      if (candidate.event.matchId) {
        const match = await tx.match.findUnique({ where: { id: candidate.event.matchId }, select: { a: true, b: true } });
        if (match?.a && match.b) await lockMemberPair(tx, match.a, match.b);
      }
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM mobile_deliveries WHERE id = ${candidate.id}::uuid FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return;
      const job = await tx.mobileDelivery.findUnique({ where: { id: candidate.id }, include: { event: true, device: true } });
      if (!job || job.status !== 'pending' || job.nextAttemptAt > new Date()) return;
      const prefs = await tx.notificationPreference.findUnique({ where: { userId: job.event.userId } });
      const category = job.event.kind === 'message' ? 'messages' : job.event.kind === 'introduction' ? 'introductions' : 'plans';
      if (!prefs?.enabled || !prefs[category] || !job.device.enabled || job.device.userId !== job.event.userId || !(await sessionAllowed(tx, job.event.userId, job.device.sessionId)) || !(await mobileEventVisible(job.event.userId, job.event.matchId, tx)) || job.event.createdAt < new Date(Date.now() - 86400_000)) {
        await tx.mobileDelivery.update({ where: { id: job.id }, data: { status: 'cancelled' } }); return;
      }
      let result: PushResult;
      try { result = await send({ token: job.device.token, environment: job.device.environment, eventId: job.event.id.toString(), matchId: job.event.matchId, kind: job.event.kind }); } catch { result = { status: 503, reason: 'TransportFailure' }; }
      if (result.status === 200) {
        await tx.mobileDelivery.update({ where: { id: job.id }, data: { status: 'delivered', deliveredAt: new Date(), attempts: { increment: 1 } } }); delivered += 1;
      } else {
        const permanent = result.status === 410 || (result.status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(result.reason || ''));
        if (permanent) await tx.mobileDevice.update({ where: { id: job.deviceId }, data: { enabled: false } });
        const attempts = job.attempts + 1;
        await tx.mobileDelivery.update({ where: { id: job.id }, data: { attempts, status: permanent || attempts >= 6 ? 'failed' : 'pending', lastErrorCode: `${result.status}:${result.reason || 'APNsError'}`, nextAttemptAt: new Date(Date.now() + Math.min(3600, 15 * 2 ** attempts) * 1000) } });
      }
    }, { timeout: 15_000 });
  }
  return delivered;
}
export function startMobilePushWorker() {
  let stopped = false, timer: NodeJS.Timeout;
  const run = async () => {
    try { await deliverMobilePushBatch(); } catch { console.warn('[mobile-push] delivery batch failed'); }
    if (!stopped) timer = setTimeout(() => void run(), 5000);
  };
  void run(); return { stop() { stopped = true; clearTimeout(timer); } };
}
