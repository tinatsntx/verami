import { z } from 'zod';
import { AppError } from '../middleware/errors';
const cursor = z.object({ id: z.string().uuid(), at: z.string().datetime() }).strict();
export function encodeHistoryCursor(row: { id: string; createdAt: Date }): string {
  return Buffer.from(JSON.stringify({ id: row.id, at: row.createdAt.toISOString() })).toString('base64url');
}
export function decodeHistoryCursor(value?: string): { id: string; createdAt: Date } | null {
  if (!value) return null;
  try {
    if (value.length > 300) throw new Error();
    const parsed = cursor.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
    return { id: parsed.id, createdAt: new Date(parsed.at) };
  } catch { throw new AppError(400, 'INVALID_CURSOR', 'Please refresh this conversation.'); }
}
export function beforeCursor(value: { id: string; createdAt: Date } | null) {
  return value ? { OR: [{ createdAt: { lt: value.createdAt } }, { createdAt: value.createdAt, id: { lt: value.id } }] } : {};
}
