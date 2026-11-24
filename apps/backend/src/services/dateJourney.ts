import { emitMatchFeedbackRecorded } from './domainEvents';
import { z } from 'zod';
import type { Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';
import { lockMemberPair, memberPairIsBlocked } from './memberBlocks';
import { recordMobileEvent } from './mobileEvents';
import { normalizeOutcomeResolutionIntent, serializeOutcomeResolutionState } from './outcomeResolutionLoop';
import { buildDashboardOutcomeAlignmentSummary } from './outcomeAlignmentLoop';
import { normalizeNextStepIntent, serializeNextStepViewerState, buildDashboardNextStepSummary } from './nextStepAlignmentLoop';

const version = { planId: z.string().uuid().nullable(), updatedAt: z.string().datetime().nullable() };
export const dateJourneyActionSchema = z.discriminatedUnion('action', [
  z.object({ ...version, action: z.literal('propose'), activity: z.string().trim().min(1).max(120), venue: z.string().trim().min(1).max(160), startsAt: z.string().datetime() }).strict(),
  z.object({ ...version, action: z.literal('respond'), intent: z.enum(['confirm_interest', 'need_different_time', 'need_more_chat_first', 'not_interested_in_this_plan', 'ask_concierge_for_help']) }).strict(),
  z.object({ ...version, action: z.literal('cancel') }).strict(),
  z.object({ ...version, action: z.literal('check_in'), kind: z.enum(['still_on', 'running_late', 'need_new_time', 'help_me', 'report_no_show']) }).strict(),
  z.object({ ...version, action: z.literal('feedback'), followUpInterest: z.enum(['yes', 'maybe', 'no']), connection: z.number().int().min(1).max(5), logistics: z.number().int().min(1).max(5), feltSafe: z.number().int().min(1).max(5), notes: z.string().trim().max(500) }).strict(),
  z.object({ ...version, action: z.literal('outcome'), intent: z.enum(['happened_and_interested', 'happened_not_sure', 'happened_not_continuing', 'did_not_happen_need_recovery', 'did_not_happen_not_continuing', 'need_concierge_help', 'felt_unsafe']) }).strict(),
  z.object({ ...version, action: z.literal('review_next_step') }).strict(),
  z.object({ ...version, action: z.literal('next_step'), intent: z.enum(['help_me_plan_second_date', 'i_want_more_chat_first', 'not_ready_yet', 'help_me_close_kindly', 'i_need_concierge_help']) }).strict(),
]);
export type DateJourneyAction = z.infer<typeof dateJourneyActionSchema>;
const isCancelled = (status: string | null) => ['canceled', 'cancelled'].includes((status ?? '').toLowerCase());
const isClosed = (status: string | null) => ['closed', 'chat_closed', 'expired', 'archived', 'declined'].includes((status ?? '').toLowerCase());
async function authorizedMatch(db: Prisma.TransactionClient, userId: string, matchId: string) {
  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match?.a || !match.b || ![match.a, match.b].includes(userId) || await memberPairIsBlocked(match.a, match.b, db)) throw new AppError(404, 'CONNECTION_UNAVAILABLE', 'This connection is no longer available.');
  return match;
}

export async function loadDateJourney(userId: string, matchId: string, db: Prisma.TransactionClient = prisma) {
  const match = await authorizedMatch(db, userId, matchId);
  const canPlan = !isClosed(match.status) && Boolean(match.aChatConfirmedAt && match.bChatConfirmedAt);
  const plan = await db.datePlan.findFirst({ where: { matchId }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], include: {
    responses: true, dayOfSignals: true, outcomeResolutions: true, nextStepDecisions: true,
    feedbacks: { where: { fromUser: userId }, orderBy: { createdAt: 'desc' }, take: 1 },
  } });
  if (!plan) return { canPlan, plan: null };
  const currentResponses = plan.responses.filter(row => row.respondedAt && row.respondedAt >= plan.updatedAt);
  const mine = currentResponses.find(row => row.userId === userId);
  const theirs = currentResponses.find(row => row.userId !== userId);
  const sharedStatus = isCancelled(plan.status) ? 'cancelled' : isClosed(match.status) ? 'closed' : [mine, theirs].some(row => row?.intent === 'need_different_time') ? 'change_requested' : [mine, theirs].some(row => ['need_more_chat_first', 'not_interested_in_this_plan', 'ask_concierge_for_help'].includes(row?.intent ?? '')) ? 'paused' : mine?.intent === 'confirm_interest' && theirs?.intent === 'confirm_interest' ? 'agreed' : 'awaiting_response';
  const context = { matchStatus: isClosed(match.status) ? 'CLOSED' : match.status, hasPlan: true, planStatus: plan.status, planStartsAt: plan.startsAt, planUpdatedAt: plan.updatedAt, participantIds: [match.a!, match.b!], viewerId: userId,
    outcomes: plan.outcomeResolutions.map(row => ({ ...row, intent: normalizeOutcomeResolutionIntent(row.intent) })),
    nextSteps: plan.nextStepDecisions.map(row => ({ ...row, intent: normalizeNextStepIntent(row.intent) })),
  };
  const dayOf = plan.dayOfSignals.find(row => row.userId === userId && row.signaledAt && row.signaledAt >= plan.updatedAt);
  const partnerDayOf = plan.dayOfSignals.find(row => row.userId !== userId && row.signaledAt && row.signaledAt >= plan.updatedAt && ['still_on', 'running_late', 'need_new_time'].includes(row.kind ?? ''));
  const feedback = plan.feedbacks[0];
  return { canPlan, plan: {
    id: plan.id, updatedAt: plan.updatedAt.toISOString(), status: plan.status ?? 'confirmed', sharedStatus,
    activity: plan.activity, venue: plan.venue, startsAt: plan.startsAt?.toISOString() ?? null,
    isPast: Boolean(plan.startsAt && plan.startsAt <= new Date()), yourResponse: mine?.intent ?? null,
    yourCheckIn: dayOf?.kind ?? null, partnerCheckIn: partnerDayOf?.kind ?? null,
    // Only the requesting member's feedback is queried or returned.
    currentUserFeedback: feedback ? { ...(feedback.scores as Record<string, unknown>), notes: feedback.notes, submittedAt: feedback.createdAt.toISOString() } : null,
    viewerOutcomeResolution: serializeOutcomeResolutionState({ ...context, outcome: context.outcomes.find(row => row.userId === userId) ?? null }),
    outcomeAlignment: buildDashboardOutcomeAlignmentSummary(context), viewerNextStep: serializeNextStepViewerState(context), nextStepAlignment: buildDashboardNextStepSummary(context),
  } };
}

export async function actOnDateJourney(userId: string, matchId: string, input: DateJourneyAction) {
  await prisma.$transaction(async tx => {
    const initial = await authorizedMatch(tx, userId, matchId);
    await lockMemberPair(tx, initial.a!, initial.b!);
    await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId}::uuid FOR UPDATE`;
    const match = await authorizedMatch(tx, userId, matchId);
    const current = await tx.datePlan.findFirst({ where: { matchId }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
    if ((current?.id ?? null) !== input.planId || (current?.updatedAt.toISOString() ?? null) !== input.updatedAt) throw new AppError(409, 'STALE_PLAN', 'This plan changed. Review the latest details before responding.');
    if (isClosed(match.status)) throw new AppError(409, 'CONVERSATION_CLOSED', 'This conversation is closed.');
    const now = new Date(); let plan = current;
    let privateAction = ['feedback', 'outcome', 'review_next_step', 'next_step'].includes(input.action);
    if (input.action === 'propose') {
      if (!match.aChatConfirmedAt || !match.bChatConfirmedAt) throw new AppError(403, 'MUTUAL_CONNECTION_REQUIRED', 'Connect with each other before arranging a date.');
      const startsAt = new Date(input.startsAt);
      if (startsAt <= now || startsAt > new Date(now.getTime() + 366 * 86400_000)) throw new AppError(400, 'INVALID_PLAN_TIME', 'Choose a future date within the next year.');
      const details = { activity: input.activity, venue: input.venue, startsAt, status: 'confirmed', updatedAt: new Date(Math.max(Date.now(), (current?.updatedAt.getTime() ?? 0) + 1)) };
      plan = current && !isCancelled(current.status) && current.startsAt && current.startsAt > now
        ? await tx.datePlan.update({ where: { id: current.id }, data: details })
        : await tx.datePlan.create({ data: { ...details, matchId } });
      // A revision invalidates both previous answers, then records only the proposer's approval.
      await tx.datePlanResponse.deleteMany({ where: { planId: plan.id } });
      await tx.datePlanResponse.create({ data: { planId: plan.id, userId, intent: 'confirm_interest', respondedAt: plan.updatedAt, viewedAt: plan.updatedAt } });
    } else {
      if (!plan) throw new AppError(404, 'PLAN_NOT_FOUND', 'Create a plan first.');
      if (isCancelled(plan.status)) throw new AppError(409, 'PLAN_CANCELLED', 'This plan was cancelled. Create a new proposal to make plans again.');
      const key = { planId_userId: { planId: plan.id, userId } };
      const postDate = Boolean(plan.startsAt && plan.startsAt <= now);
      if (input.action === 'cancel') {
        if (postDate) throw new AppError(409, 'PLAN_ALREADY_PASSED', 'Use your private follow-up to tell us what happened.');
        await tx.datePlan.update({ where: { id: plan.id }, data: { status: 'cancelled' } });
      } else if (input.action === 'respond') {
        if (postDate || !match.aChatConfirmedAt || !match.bChatConfirmedAt) throw new AppError(409, 'PLAN_RESPONSE_UNAVAILABLE', 'This plan is no longer open for responses.');
        const data = { intent: input.intent, respondedAt: now, viewedAt: now };
        await tx.datePlanResponse.upsert({ where: key, create: { planId: plan.id, userId, ...data }, update: data });
      } else if (input.action === 'check_in') {
        if (!plan.startsAt || Math.abs(plan.startsAt.getTime() - now.getTime()) > 86400_000) throw new AppError(409, 'CHECK_IN_NOT_READY', 'Check-ins open on the day of your date.');
        const data = { kind: input.kind, viewedAt: now, signaledAt: now };
        await tx.datePlanDayOfSignal.upsert({ where: key, create: { planId: plan.id, userId, ...data }, update: data });
        privateAction = ['help_me', 'report_no_show'].includes(input.kind);
      } else {
        if (!postDate) throw new AppError(409, 'FOLLOW_UP_NOT_READY', 'Private follow-up opens after your scheduled date.');
        if (input.action === 'feedback') {
          const existing = await tx.feedback.findFirst({ where: { dateId: plan.id, fromUser: userId }, orderBy: { createdAt: 'desc' } });
          const data = { scores: { followUpInterest: input.followUpInterest, connection: input.connection, logistics: input.logistics, feltSafe: input.feltSafe }, notes: input.notes || null };
          if (existing) await tx.feedback.update({ where: { id: existing.id }, data });
          else await tx.feedback.create({ data: { dateId: plan.id, fromUser: userId, ...data } });
          await emitMatchFeedbackRecorded(tx, { matchId, userId, action: 'date_followup' });
        } else if (input.action === 'outcome') {
          const data = { intent: input.intent, viewedAt: now, respondedAt: now };
          await tx.datePlanOutcomeResolution.upsert({ where: key, create: { planId: plan.id, userId, ...data }, update: data });
        } else {
          const journey = await loadDateJourney(userId, matchId, tx);
          const state = journey.plan?.viewerNextStep;
          if (!state) throw new AppError(409, 'NEXT_STEP_NOT_READY', 'Complete your private outcome reflection first.');
          if (input.action === 'review_next_step') {
            await tx.datePlanNextStepDecision.upsert({ where: key, create: { planId: plan.id, userId, viewedAt: now }, update: { viewedAt: now } });
          } else if (input.action === 'next_step') {
            if (!state.canRespond || state.needsReview) throw new AppError(409, 'REVIEW_REQUIRED', 'Review your private next-step guidance first.');
            await tx.datePlanNextStepDecision.update({ where: key, data: { intent: input.intent, respondedAt: now } });
          }
        }
      }
    }
    const audit = await tx.adminAudit.create({ data: { actor: `member:${userId}`, action: `native.date.${input.action}`, entityType: 'match', entityId: matchId, after: { planId: plan!.id, action: input.action, private: privateAction } } });
    const updated = await loadDateJourney(userId, matchId, tx);
    const mutualNextStep = (input.action === 'outcome' || input.action === 'next_step') && updated.plan?.outcomeAlignment?.canDraftSecondDateMessage;
    for (const memberId of privateAction && !mutualNextStep ? [userId] : [match.a!, match.b!]) await recordMobileEvent(tx, { userId: memberId, matchId, kind: privateAction || memberId === userId ? 'sync' : 'plan', dedupeKey: `date:${audit.id}` });
  });
  return loadDateJourney(userId, matchId);
}
