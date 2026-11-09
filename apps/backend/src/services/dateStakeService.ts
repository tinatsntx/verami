import type { DateStake } from "../prismaClient";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errors";
import { emitStakeStatusChanged } from "./domainEvents";

export async function createDateStake(params: {
  matchId: string;
  initiatorId: string;
  counterpartId: string;
  amountCents: number;
  currency?: string;
  graceWindowHours: number;
  initiatorOptIn?: boolean;
  counterpartOptIn?: boolean;
}): Promise<DateStake> {
  return prisma.dateStake.create({
    data: {
      matchId: params.matchId,
      initiatorId: params.initiatorId,
      counterpartId: params.counterpartId,
      amountCents: params.amountCents,
      currency: (params.currency ?? "USD").toUpperCase(),
      status: "pending",
      graceWindowHours: params.graceWindowHours,
      initiatorOptIn: Boolean(params.initiatorOptIn),
      counterpartOptIn: Boolean(params.counterpartOptIn)
    }
  });
}

export async function getDateStake(id: string): Promise<DateStake | null> {
  return prisma.dateStake.findUnique({ where: { id } });
}

export async function setDateStakeStatus(
  id: string,
  status: string,
  extra: Partial<DateStake> = {}
): Promise<DateStake> {
  return prisma.$transaction(async (tx) => {
    const completing = status === "released_one" || status === "released_both";
    if (completing || status === "failed") {
      // Serialize completion and cancellation against cleanup and final outcomes.
      await tx.$queryRaw`SELECT id FROM date_stakes WHERE id = ${id}::uuid FOR UPDATE`;
    }
    const previous = await tx.dateStake.findUnique({
      where: { id },
      select: { status: true, matchId: true, ruleOutcome: true },
    });

    // released_both is final. released_one may still advance to completion,
    // but cancellation cannot turn a retained completed hold into cleanup.
    if (previous && (previous.status === "released_both" ||
        (previous.status === "released_one" && status !== "released_both"))) {
      throw new AppError(409, "stake_already_completed", "This Date Stake outcome is final.");
    }

    if (completing && previous &&
        (previous.status === "failed" ||
         ["authorization_cleanup_required", "authorization_voided"].includes(previous.ruleOutcome ?? ""))) {
      throw new AppError(409, "authorization_cleanup_required", "This hold is being released and cannot be completed.");
    }

    const updated = await tx.dateStake.update({
      where: { id },
      data: {
        status,
        ...extra,
      },
    });

    if (previous && previous.status !== updated.status) {
      await emitStakeStatusChanged(tx, {
        stakeId: updated.id,
        matchId: updated.matchId,
        status: updated.status,
        previousStatus: previous.status,
      });
    }

    return updated;
  });
}

export async function assertParticipant(
  stakeId: string,
  userId: string
): Promise<DateStake | null> {
  const stake = await getDateStake(stakeId);
  if (!stake) return null;
  if (stake.initiatorId !== userId && stake.counterpartId !== userId) {
    return null;
  }
  return stake;
}

export async function assertMatchParticipants(opts: {
  matchId: string;
  initiatorId: string;
  counterpartId: string;
}): Promise<boolean> {
  const match = await prisma.match.findUnique({ where: { id: opts.matchId } });
  if (!match) return false;
  const participants = new Set([match.a, match.b].filter(Boolean));
  return participants.has(opts.initiatorId) && participants.has(opts.counterpartId);
}

export function computeRuleOutcome(opts: {
  bothShow?: boolean;
  graceTriggered?: boolean;
  noShowUserId?: string | null;
}): string {
  if (opts.graceTriggered) return "grace_cancel";
  if (opts.bothShow) return "both_show";
  if (opts.noShowUserId) return "one_show";
  return "one_show";
}

export async function listStakesForMatch(matchId: string): Promise<DateStake[]> {
  return prisma.dateStake.findMany({
    where: { matchId },
    orderBy: { createdAt: "desc" }
  });
}
