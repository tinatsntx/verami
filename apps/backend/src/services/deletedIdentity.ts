import { createHmac } from 'node:crypto';

import { readStableRuntimeSecret } from '../config/runtimeSecrets';

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashDeletedIdentity(email: string): string {
  const secret = readStableRuntimeSecret('ACCOUNT_DELETION_IDENTITY_SECRET', [
    'JWT_SECRET',
    'JWT_ACCESS_SECRET',
  ]);
  return createHmac('sha256', secret).update(normalizeEmail(email)).digest('hex');
}

export function tokenWasIssuedAfterDeletion(
  issuedAtSeconds: number | null | undefined,
  completedAt: Date | null,
): boolean {
  if (!completedAt || typeof issuedAtSeconds !== 'number' || !Number.isFinite(issuedAtSeconds)) {
    return false;
  }
  return issuedAtSeconds * 1000 > completedAt.getTime();
}
