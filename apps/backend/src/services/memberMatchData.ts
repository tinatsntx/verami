import type { Prisma } from '../prismaClient';

export type MemberMatchScope = { matchIds: string[]; dateIds: string[] };

export type MemberMatchDataPurgeSummary = {
  datePlanResponses: number;
  datePlanDayOfSignals: number;
  datePlanOutcomeResolutions: number;
  datePlanNextSteps: number;
  feedback: number;
  stakes: number;
  dates: number;
  botNegotiations: number;
  matchMessages: number;
  dateStakes: number;
  matchConciergeActions: number;
  matches: number;
  rcfaResponses: number;
  rcfaResults: number;
  rcfaSessions: number;
  reportsDeidentified: number;
  slatesUpdated: number;
};

/** The member's matches (either side) and those matches' dates. */
export async function loadMemberMatchScope(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<MemberMatchScope> {
  const matches = await tx.match.findMany({
    where: { OR: [{ a: userId }, { b: userId }] },
    select: { id: true },
  });
  const matchIds = matches.map((match) => match.id);
  if (!matchIds.length) return { matchIds, dateIds: [] };
  const dates = await tx.datePlan.findMany({
    where: { matchId: { in: matchIds } },
    select: { id: true },
  });
  return { matchIds, dateIds: dates.map((date) => date.id) };
}

function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Removes the member's matches for both people (like an unmatch) plus the member's
 * feedback and questionnaire rows, in dependency order so nothing relies on a foreign-key
 * action (production and schema.prisma disagree for several of these tables).
 * Safety reports are kept with the member's identity removed. The caller must have
 * checked that every stake in scope is settled. Errors propagate so the transaction aborts.
 */
export async function purgeMemberMatchData(
  tx: Prisma.TransactionClient,
  userId: string,
  scope: MemberMatchScope,
): Promise<MemberMatchDataPurgeSummary> {
  const { matchIds, dateIds } = scope;
  const summary: MemberMatchDataPurgeSummary = {
    datePlanResponses: 0,
    datePlanDayOfSignals: 0,
    datePlanOutcomeResolutions: 0,
    datePlanNextSteps: 0,
    feedback: 0,
    stakes: 0,
    dates: 0,
    botNegotiations: 0,
    matchMessages: 0,
    dateStakes: 0,
    matchConciergeActions: 0,
    matches: 0,
    rcfaResponses: 0,
    rcfaResults: 0,
    rcfaSessions: 0,
    reportsDeidentified: 0,
    slatesUpdated: 0,
  };
  const byDate = dateIds.length ? [{ dateId: { in: dateIds } }] : [];
  const byMatch = matchIds.length ? [{ matchId: { in: matchIds } }] : [];

  if (dateIds.length) {
    const byPlan = { where: { planId: { in: dateIds } } };
    summary.datePlanResponses = (await tx.datePlanResponse.deleteMany(byPlan)).count;
    summary.datePlanDayOfSignals = (await tx.datePlanDayOfSignal.deleteMany(byPlan)).count;
    summary.datePlanOutcomeResolutions = (
      await tx.datePlanOutcomeResolution.deleteMany(byPlan)
    ).count;
    summary.datePlanNextSteps = (await tx.datePlanNextStepDecision.deleteMany(byPlan)).count;
  }
  summary.feedback = (
    await tx.feedback.deleteMany({ where: { OR: [...byDate, { fromUser: userId }] } })
  ).count;
  summary.stakes = (await tx.stake.deleteMany({ where: { OR: [...byDate, { userId }] } })).count;
  if (dateIds.length) {
    summary.dates = (await tx.datePlan.deleteMany({ where: { id: { in: dateIds } } })).count;
  }
  if (matchIds.length) {
    summary.botNegotiations = (
      await tx.botNegotiation.deleteMany({ where: { matchId: { in: matchIds } } })
    ).count;
  }
  summary.matchMessages = (
    await tx.matchMessage.deleteMany({ where: { OR: [...byMatch, { senderId: userId }] } })
  ).count;
  summary.dateStakes = (
    await tx.dateStake.deleteMany({
      where: { OR: [...byMatch, { initiatorId: userId }, { counterpartId: userId }] },
    })
  ).count;
  if (matchIds.length) {
    // Match-typed actions store the match id as targetId (adminConciergeWorkspace).
    summary.matchConciergeActions = (
      await tx.conciergeAction.deleteMany({
        where: { targetType: 'match', targetId: { in: matchIds } },
      })
    ).count;
    summary.matches = (await tx.match.deleteMany({ where: { id: { in: matchIds } } })).count;
  }

  summary.rcfaResponses = (
    await tx.rcfaAssessmentResponse.deleteMany({ where: { session: { userId } } })
  ).count;
  summary.rcfaResults = (await tx.rcfaAssessmentResult.deleteMany({ where: { userId } })).count;
  summary.rcfaSessions = (await tx.rcfaAssessmentSession.deleteMany({ where: { userId } })).count;

  // Reports are kept. routes/reports.ts writes metadata { targetType, targetId, details?, matchId? };
  // for a profile report targetId is the reported member's id, so it is removed when it is
  // this member. `details` and `reason` are free text and left untouched.
  const reports = await tx.report.findMany({
    where: { OR: [{ reporter: userId }, { reported: userId }] },
    select: { id: true, reporter: true, reported: true, metadata: true },
  });
  for (const report of reports) {
    const data: Prisma.ReportUncheckedUpdateInput = {};
    if (report.reporter === userId) data.reporter = null;
    if (report.reported === userId) data.reported = null;
    const metadata = toRecord(report.metadata);
    if (metadata && metadata.targetId === userId) {
      const { targetId: _removed, ...rest } = metadata;
      data.metadata = rest as Prisma.InputJsonValue;
    }
    await tx.report.update({ where: { id: report.id }, data });
    summary.reportsDeidentified += 1;
  }

  // Cached slates (routes/matches.ts) embed candidates' display name, city and last chat
  // message and are served as stored until the next drop, so drop this member's entry.
  const slates = await tx.matchSlate.findMany({
    where: { userId: { not: userId }, data: { path: ['items'], array_contains: [{ id: userId }] } },
    select: { id: true, data: true },
  });
  for (const slate of slates) {
    const data = toRecord(slate.data);
    if (!data || !Array.isArray(data.items)) continue;
    const items = data.items.filter((item) => toRecord(item)?.id !== userId);
    await tx.matchSlate.update({
      where: { id: slate.id },
      data: { data: { ...data, items } as Prisma.InputJsonValue },
    });
    summary.slatesUpdated += 1;
  }

  return summary;
}
