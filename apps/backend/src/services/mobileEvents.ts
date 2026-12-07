import type { Prisma, DomainEvent } from '../prismaClient';
import { prisma } from '../db/prisma';
import { memberPairIsBlocked } from './memberBlocks';
export type MobileEventKind = 'message' | 'introduction' | 'plan' | 'sync';
export const mobileEnabled = () => process.env.NATIVE_JOURNEY_ENABLED === 'true';
export const pushEnabled = () => mobileEnabled() && process.env.NATIVE_PUSH_ENABLED === 'true';
export async function recordMobileEvent(tx: Prisma.TransactionClient, input: { userId: string; kind: MobileEventKind; matchId?: string; dedupeKey: string }) {
  const event = await tx.mobileEvent.upsert({ where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey } }, create: input, update: {} });
  if (!pushEnabled() || input.kind === 'sync') return event;
  const prefs = await tx.notificationPreference.findUnique({ where: { userId: input.userId } });
  const category = input.kind === 'message' ? 'messages' : input.kind === 'introduction' ? 'introductions' : 'plans';
  if (!prefs?.enabled || !prefs[category]) return event;
  const devices = await tx.mobileDevice.findMany({ where: { userId: input.userId, enabled: true, session: { revokedAt: null, expiresAt: { gt: new Date() } } }, select: { id: true } });
  for (const device of devices) await tx.mobileDelivery.upsert({ where: { eventId_deviceId: { eventId: event.id, deviceId: device.id } }, create: { eventId: event.id, deviceId: device.id }, update: {} });
  return event;
}
export async function mobileEventVisible(userId: string, matchId: string | null, db: Pick<Prisma.TransactionClient, 'match' | 'memberBlock'> = prisma) {
  if (!matchId) return true;
  const match = await db.match.findUnique({ where: { id: matchId }, select: { a: true, b: true } });
  if (!match || (match.a !== userId && match.b !== userId)) return false;
  const other = match.a === userId ? match.b : match.a;
  return Boolean(other && !(await memberPairIsBlocked(userId, other, db)));
}
export async function publishMobileDomainEvent(event: DomainEvent) {
  if (!mobileEnabled()) return;
  const p = event.payload as Record<string, unknown>;
  const kind: MobileEventKind = event.type === 'message.received' ? 'message' : event.type === 'match.created' ? 'introduction' : 'sync';
  if (event.type === 'match.feedback.recorded' && p.action === 'date_followup') return; // Private follow-up already records the owner's sync in its transaction.
  const matchId = typeof p.matchId === 'string' ? p.matchId : null;
  if (matchId) {
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { a: true, b: true } });
    if (!match) return;
    for (const userId of [match.a, match.b]) {
      if (!userId || !(await mobileEventVisible(userId, matchId))) continue;
      await prisma.$transaction(tx => recordMobileEvent(tx, { userId, matchId, kind: p.senderId === userId ? 'sync' : kind, dedupeKey: `domain:${event.id}` }));
    }
  } else if (event.type === 'user.verification.updated' && typeof p.userId === 'string') {
    if (await prisma.user.findUnique({ where: { id: p.userId }, select: { id: true } })) await prisma.$transaction(tx => recordMobileEvent(tx, { userId: String(p.userId), kind: 'sync', dedupeKey: `domain:${event.id}` }));
  }
}
