import type { Request } from 'express';

import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';

export type AuthenticatedAccount = {
  id: string;
  email: string;
};

export function normalizeAccountEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized.length ? normalized : null;
}

export function accountEmailMatches(accountEmail: string, suppliedEmail: unknown): boolean {
  return normalizeAccountEmail(suppliedEmail) === normalizeAccountEmail(accountEmail);
}

export async function requireAuthenticatedAccount(req: Request): Promise<AuthenticatedAccount> {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
  }

  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });
  if (!account) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
  }
  return account;
}

export function assertAuthenticatedAccountEmail(
  account: AuthenticatedAccount,
  suppliedEmail: unknown,
): void {
  if (!accountEmailMatches(account.email, suppliedEmail)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Account identity does not match the authenticated member.',
      {
        reason: 'account_identity_mismatch',
      },
    );
  }
}
