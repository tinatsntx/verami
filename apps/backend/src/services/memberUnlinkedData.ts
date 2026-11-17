import type { Prisma } from '../prismaClient';
import { exactEmailInsensitive } from '../lib/emailMatch';

export type MemberUnlinkedDataPurgeSummary = {
  conciergeSnapshots: number;
  matchFeedback: number;
  otpTokens: number;
  rcfaCompatibilityCache: number;
  memberConciergeActions: number;
};

/**
 * Deletes member rows in tables that have no foreign key to users and therefore
 * survive `user.delete`. Errors propagate so the caller's transaction aborts.
 *
 * Email-keyed tables are matched case-insensitively: writers store either the
 * account email as-is or a lower-cased copy, so an exact match could miss rows.
 */
export async function purgeMemberUnlinkedData(
  tx: Prisma.TransactionClient,
  params: { userId: string; email: string | null | undefined },
): Promise<MemberUnlinkedDataPurgeSummary> {
  const { userId } = params;
  const summary: MemberUnlinkedDataPurgeSummary = {
    conciergeSnapshots: 0,
    matchFeedback: 0,
    otpTokens: 0,
    rcfaCompatibilityCache: 0,
    memberConciergeActions: 0,
  };

  if (params.email?.trim()) {
    const where = { email: exactEmailInsensitive(params.email) };
    summary.conciergeSnapshots = (await tx.conciergeSnapshot.deleteMany({ where })).count;
    summary.matchFeedback = (await tx.matchFeedback.deleteMany({ where })).count;
    summary.otpTokens = (await tx.otpToken.deleteMany({ where })).count;
  }

  summary.rcfaCompatibilityCache = (
    await tx.rcfaCompatibilityCache.deleteMany({
      where: { OR: [{ userAId: userId }, { userBId: userId }] },
    })
  ).count;

  // Member-typed concierge actions carry the member's user id as targetId (the admin
  // workspace resolves them as users). Match-typed actions are left for the match batch.
  summary.memberConciergeActions = (
    await tx.conciergeAction.deleteMany({
      where: { targetType: 'member', targetId: userId },
    })
  ).count;

  return summary;
}
