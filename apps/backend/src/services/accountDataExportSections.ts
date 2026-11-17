import type { Prisma } from '../prismaClient';
import { toClientResultSummary } from '../routes/rcfa';
import { exactEmailInsensitive } from '../lib/emailMatch';
import { loadParticipantView } from './rcfa/config';

/**
 * Additional sections for the member's self-serve data export. Every value is mapped
 * explicitly from the member's own rows; nothing is spread from a database row so a
 * new column can never leak into the export by accident.
 */

type Db = Prisma.TransactionClient;

const iso = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);

function rcfaItemTextLookup(): (itemId: string) => string | null {
  try {
    const texts = new Map<string, string>();
    for (const module of loadParticipantView().modules ?? []) {
      for (const item of module.items ?? []) {
        if (item?.id && typeof item.stem === 'string') texts.set(item.id, item.stem);
      }
    }
    return (itemId) => texts.get(itemId) ?? null;
  } catch {
    return () => null;
  }
}

export async function loadAccountExportSections(db: Db, params: { userId: string; email: string }) {
  const { userId } = params;
  const emailWhere = { email: exactEmailInsensitive(params.email) };
  const asc = { createdAt: 'asc' as const };

  const account = await db.user.findUnique({
    where: { id: userId },
    select: {
      phone: true,
      phoneNumber: true,
      phoneVerified: true,
      phoneVerifiedAt: true,
      verifiedAt: true,
      selfieStatus: true,
      selfieUploadedAt: true,
      membershipStatus: true,
      membershipSource: true,
      launchRegionKey: true,
      launchMode: true,
      inviteConsumedAt: true,
      rcfaStatus: true,
      chemistryConsentAt: true,
      lastActivityIp: true,
      lastActivityUserAgent: true,
    },
  });

  const profile = await db.profile.findUnique({
    where: { userId },
    select: {
      gender: true,
      educationLevel: true,
      financialComfort: true,
      spendingStyle: true,
      workIntensity: true,
      educationPreferenceStrictness: true,
      lifestylePreferences: true,
      industry: true,
      workStyle: true,
      visibility: true,
      consentMatchmaking: true,
      consentVerification: true,
    },
  });

  const threads = await db.conversationThread.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { id: true, kind: true, createdAt: true, updatedAt: true },
  });
  const threadMessages = await db.conversationMessage.findMany({
    where: { threadId: { in: threads.map((thread) => thread.id) } },
    orderBy: [asc, { id: 'asc' }],
    select: { threadId: true, role: true, text: true, createdAt: true },
  });

  // `data` is excluded: other writers store calendar entries (with the partner's name),
  // verification state and photo tags there. `snapshot` holds only the member's intake.
  const snapshots = await db.conciergeSnapshot.findMany({
    where: emailWhere,
    orderBy: [asc, { id: 'asc' }],
    select: { name: true, intakeSummary: true, snapshot: true, lastSessionAt: true, createdAt: true, updatedAt: true },
  });

  const matches = await db.match.findMany({
    where: { OR: [{ a: userId }, { b: userId }] },
    orderBy: [asc, { id: 'asc' }],
    select: {
      id: true,
      a: true,
      status: true,
      createdAt: true,
      closesAt: true,
      chatOpenedAt: true,
      aChatConfirmedAt: true,
      bChatConfirmedAt: true,
    },
  });
  const matchIds = matches.map((match) => match.id);

  const messagesSent = await db.matchMessage.findMany({
    where: { senderId: userId },
    orderBy: [asc, { id: 'asc' }],
    select: { matchId: true, body: true, createdAt: true },
  });
  const matchFeedback = await db.matchFeedback.findMany({
    where: emailWhere,
    orderBy: [asc, { id: 'asc' }],
    select: { matchId: true, action: true, createdAt: true },
  });
  const dateFeedback = await db.feedback.findMany({
    where: { fromUser: userId },
    orderBy: [asc, { id: 'asc' }],
    select: { dateId: true, scores: true, notes: true, createdAt: true },
  });

  // DatePlan has no createdAt column; updatedAt then id keeps the order deterministic.
  const plans = await db.datePlan.findMany({
    where: { matchId: { in: matchIds } },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, matchId: true, activity: true, venue: true, startsAt: true, status: true, updatedAt: true },
  });
  const planRowSelect = { planId: true, viewedAt: true, createdAt: true, updatedAt: true } as const;
  const responses = await db.datePlanResponse.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { ...planRowSelect, intent: true, respondedAt: true },
  });
  const dayOfSignals = await db.datePlanDayOfSignal.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { ...planRowSelect, kind: true, signaledAt: true },
  });
  const outcomeResolutions = await db.datePlanOutcomeResolution.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { ...planRowSelect, intent: true, respondedAt: true },
  });
  const nextStepDecisions = await db.datePlanNextStepDecision.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { ...planRowSelect, intent: true, respondedAt: true },
  });

  const reportsFiled = await db.report.findMany({
    where: { reporter: userId },
    orderBy: [asc, { id: 'asc' }],
    select: { reason: true, createdAt: true },
  });

  const stakes = await db.stake.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { amountCents: true, state: true, createdAt: true },
  });
  const stakeIntents = await db.stakeIntent.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: {
      amountCents: true,
      currency: true,
      provider: true,
      status: true,
      authExpiresAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  const dateStakes = await db.dateStake.findMany({
    where: { OR: [{ initiatorId: userId }, { counterpartId: userId }] },
    orderBy: [asc, { id: 'asc' }],
    select: {
      initiatorId: true,
      initiatorOptIn: true,
      counterpartOptIn: true,
      amountCents: true,
      currency: true,
      status: true,
      ruleOutcome: true,
      authorizedAt: true,
      releasedAt: true,
      completedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  const paypalSubscriptions = await db.paypalSubscription.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { status: true, planId: true, nextBillingTime: true, createdAt: true, updatedAt: true },
  });
  const creditLedger = await db.creditLedger.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { type: true, months: true, createdAt: true },
  });
  const referrals = await db.referral.findMany({
    where: { OR: [{ referrerUserId: userId }, { referredUserId: userId }] },
    orderBy: [asc, { id: 'asc' }],
    select: { referrerUserId: true, status: true, qualifiedAt: true, createdAt: true },
  });

  const phoneVerification = await db.phoneVerification.findUnique({
    where: { userId },
    select: { phone: true, status: true, lineType: true, verifiedAt: true },
  });
  const credentialClaims = await db.credentialClaim.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: {
      type: true,
      label: true,
      domain: true,
      licenseState: true,
      licenseNumber: true,
      verificationEmail: true,
      status: true,
      verifiedAt: true,
      createdAt: true,
    },
  });
  const idAgeCheckSessions = await db.idAgeCheckSession.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { status: true, ageVerified: true, faceMatch: true, completedAt: true, createdAt: true },
  });
  const selfieSessions = await db.selfieVerificationSession.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { status: true, completedAt: true, createdAt: true },
  });
  const verificationStatus = await db.verificationStatus.findUnique({
    where: { userId },
    select: { provider: true, status: true, updatedAt: true },
  });
  const chemistryPhotos = await db.chemistryPhoto.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: { status: true, createdAt: true, processedAt: true, deleteAt: true },
  });

  // RCFA sessions have startedAt rather than createdAt.
  const rcfaSessions = await db.rcfaAssessmentSession.findMany({
    where: { userId },
    orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, form: true, status: true, startedAt: true, completedAt: true },
  });
  const rcfaAnswers = await db.rcfaAssessmentResponse.findMany({
    where: { sessionId: { in: rcfaSessions.map((session) => session.id) } },
    orderBy: [asc, { id: 'asc' }],
    select: { sessionId: true, itemId: true, responsePayload: true, createdAt: true },
  });
  const rcfaResults = await db.rcfaAssessmentResult.findMany({
    where: { userId },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
    select: {
      form: true,
      completedAt: true,
      interpretability: true,
      useStatus: true,
      dataQualityScore: true,
      normStatus: true,
      profileSummary: true,
    },
  });
  const itemText = rcfaItemTextLookup();

  const waitlist = await db.waitlistEntry.findMany({
    where: emailWhere,
    orderBy: [asc, { id: 'asc' }],
    select: {
      email: true,
      phone: true,
      intent: true,
      emailConsentAt: true,
      source: true,
      zip: true,
      ipCountry: true,
      ipRegion: true,
      ipCity: true,
      latTrunc: true,
      lngTrunc: true,
      ip: true,
      userAgent: true,
      createdAt: true,
    },
  });

  const assignments = await db.experimentAssignment.findMany({
    where: { userId },
    orderBy: [{ assignedAt: 'asc' }, { id: 'asc' }],
    select: { experimentId: true, variant: true, assignedAt: true },
  });
  const experiments = await db.experiment.findMany({
    where: { id: { in: assignments.map((assignment) => assignment.experimentId) } },
    select: { id: true, key: true },
  });
  const experimentKeys = new Map(experiments.map((experiment) => [experiment.id, experiment.key]));

  const activityDays = await db.userActivityDay.findMany({
    where: { userId },
    orderBy: [{ day: 'asc' }, { id: 'asc' }],
    select: { day: true },
  });
  const deletionRequests = await db.accountDeletionRequest.findMany({
    where: { userId },
    orderBy: [asc, { id: 'asc' }],
    select: {
      status: true,
      reason: true,
      requestedAt: true,
      executableAt: true,
      startedAt: true,
      completedAt: true,
      cancelledAt: true,
      blockedAt: true,
    },
  });
  const invitesIssued = await db.invite.findMany({
    where: { referrerUserId: userId },
    orderBy: [asc, { id: 'asc' }],
    select: { usesCount: true, maxUses: true, createdAt: true, expiresAt: true, revokedAt: true },
  });

  return {
    account: account
      ? {
          phone: account.phone ?? null,
          phoneNumber: account.phoneNumber ?? null,
          phoneVerified: account.phoneVerified,
          phoneVerifiedAt: iso(account.phoneVerifiedAt),
          verifiedAt: iso(account.verifiedAt),
          selfieStatus: account.selfieStatus,
          selfieUploadedAt: iso(account.selfieUploadedAt),
          membershipStatus: account.membershipStatus,
          membershipSource: account.membershipSource ?? null,
          launchRegionKey: account.launchRegionKey ?? null,
          launchMode: account.launchMode ?? null,
          inviteConsumedAt: iso(account.inviteConsumedAt),
          rcfaStatus: account.rcfaStatus,
          chemistryConsentAt: iso(account.chemistryConsentAt),
          lastActivityIp: account.lastActivityIp ?? null,
          lastActivityUserAgent: account.lastActivityUserAgent ?? null,
        }
      : null,
    profileDetails: profile
      ? {
          gender: profile.gender ?? null,
          educationLevel: profile.educationLevel ?? null,
          financialComfort: profile.financialComfort ?? null,
          spendingStyle: profile.spendingStyle ?? null,
          workIntensity: profile.workIntensity ?? null,
          educationPreferenceStrictness: profile.educationPreferenceStrictness ?? null,
          lifestylePreferences: profile.lifestylePreferences ?? null,
          industry: profile.industry ?? null,
          workStyle: profile.workStyle ?? null,
          visibility: profile.visibility,
          consentMatchmaking: profile.consentMatchmaking,
          consentVerification: profile.consentVerification,
        }
      : null,
    conciergeConversations: threads.map((thread) => ({
      kind: thread.kind,
      createdAt: iso(thread.createdAt),
      updatedAt: iso(thread.updatedAt),
      messages: threadMessages
        .filter((message) => message.threadId === thread.id)
        .map((message) => ({ role: message.role, text: message.text, createdAt: iso(message.createdAt) })),
    })),
    conciergeSnapshots: snapshots.map((row) => ({
      name: row.name ?? null,
      intakeSummary: row.intakeSummary ?? null,
      snapshot: row.snapshot ?? null,
      lastSessionAt: iso(row.lastSessionAt),
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    matches: matches.map((match) => ({
      id: match.id,
      status: match.status ?? null,
      createdAt: iso(match.createdAt),
      closesAt: iso(match.closesAt),
      chatOpenedAt: iso(match.chatOpenedAt),
      chatConfirmedAt: iso(match.a === userId ? match.aChatConfirmedAt : match.bChatConfirmedAt),
    })),
    messagesSent: messagesSent.map((message) => ({
      matchId: message.matchId,
      body: message.body,
      createdAt: iso(message.createdAt),
    })),
    matchFeedback: matchFeedback.map((row) => ({ matchId: row.matchId, action: row.action, createdAt: iso(row.createdAt) })),
    dateFeedback: dateFeedback.map((row) => ({
      dateId: row.dateId ?? null,
      scores: row.scores ?? null,
      notes: row.notes ?? null,
      createdAt: iso(row.createdAt),
    })),
    datePlans: {
      plans: plans.map((plan) => ({
        id: plan.id,
        matchId: plan.matchId ?? null,
        activity: plan.activity ?? null,
        venue: plan.venue ?? null,
        startsAt: iso(plan.startsAt),
        status: plan.status ?? null,
        updatedAt: iso(plan.updatedAt),
      })),
      responses: responses.map((row) => ({
        planId: row.planId,
        intent: row.intent ?? null,
        viewedAt: iso(row.viewedAt),
        respondedAt: iso(row.respondedAt),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
      dayOfSignals: dayOfSignals.map((row) => ({
        planId: row.planId,
        kind: row.kind ?? null,
        viewedAt: iso(row.viewedAt),
        signaledAt: iso(row.signaledAt),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
      outcomeResolutions: outcomeResolutions.map((row) => ({
        planId: row.planId,
        intent: row.intent ?? null,
        viewedAt: iso(row.viewedAt),
        respondedAt: iso(row.respondedAt),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
      nextStepDecisions: nextStepDecisions.map((row) => ({
        planId: row.planId,
        intent: row.intent ?? null,
        viewedAt: iso(row.viewedAt),
        respondedAt: iso(row.respondedAt),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
    },
    reportsFiled: reportsFiled.map((row) => ({ reason: row.reason ?? null, createdAt: iso(row.createdAt) })),
    payments: {
      stakes: stakes.map((row) => ({ amountCents: row.amountCents, state: row.state ?? null, createdAt: iso(row.createdAt) })),
      stakeIntents: stakeIntents.map((row) => ({
        amountCents: row.amountCents,
        currency: row.currency,
        provider: row.provider,
        status: row.status,
        authExpiresAt: iso(row.authExpiresAt),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
      dateStakes: dateStakes.map((row) => {
        const isInitiator = row.initiatorId === userId;
        return {
          role: isInitiator ? 'initiator' : 'counterpart',
          optedIn: isInitiator ? row.initiatorOptIn : row.counterpartOptIn,
          amountCents: row.amountCents,
          currency: row.currency,
          status: row.status,
          ruleOutcome: row.ruleOutcome ?? null,
          authorizedAt: iso(row.authorizedAt),
          releasedAt: iso(row.releasedAt),
          completedAt: iso(row.completedAt),
          createdAt: iso(row.createdAt),
          updatedAt: iso(row.updatedAt),
        };
      }),
      paypalSubscriptions: paypalSubscriptions.map((row) => ({
        status: row.status,
        planId: row.planId ?? null,
        nextBillingTime: iso(row.nextBillingTime),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
      creditLedger: creditLedger.map((row) => ({ type: row.type, months: row.months, createdAt: iso(row.createdAt) })),
      referrals: referrals.map((row) => ({
        role: row.referrerUserId === userId ? 'referrer' : 'referred',
        status: row.status,
        qualifiedAt: iso(row.qualifiedAt),
        createdAt: iso(row.createdAt),
      })),
    },
    verification: {
      phoneVerification: phoneVerification
        ? {
            phone: phoneVerification.phone,
            status: phoneVerification.status,
            lineType: phoneVerification.lineType ?? null,
            verifiedAt: iso(phoneVerification.verifiedAt),
          }
        : null,
      credentialClaims: credentialClaims.map((row) => ({
        type: row.type,
        label: row.label,
        domain: row.domain ?? null,
        licenseState: row.licenseState ?? null,
        licenseNumber: row.licenseNumber ?? null,
        verificationEmail: row.verificationEmail ?? null,
        status: row.status,
        verifiedAt: iso(row.verifiedAt),
        createdAt: iso(row.createdAt),
      })),
      idAgeCheckSessions: idAgeCheckSessions.map((row) => ({
        status: row.status,
        ageVerified: row.ageVerified ?? null,
        faceMatch: row.faceMatch ?? null,
        completedAt: iso(row.completedAt),
        createdAt: iso(row.createdAt),
      })),
      selfieSessions: selfieSessions.map((row) => ({
        status: row.status,
        completedAt: iso(row.completedAt),
        createdAt: iso(row.createdAt),
      })),
      verificationStatus: verificationStatus
        ? {
            provider: verificationStatus.provider,
            status: verificationStatus.status,
            updatedAt: iso(verificationStatus.updatedAt),
          }
        : null,
      chemistryPhotos: chemistryPhotos.map((row) => ({
        status: row.status,
        createdAt: iso(row.createdAt),
        processedAt: iso(row.processedAt),
        deleteAt: iso(row.deleteAt),
      })),
    },
    questionnaire: {
      sessions: rcfaSessions.map((session) => ({
        sessionId: session.id,
        form: session.form,
        status: session.status,
        startedAt: iso(session.startedAt),
        completedAt: iso(session.completedAt),
      })),
      answers: rcfaAnswers.map((answer) => ({
        sessionId: answer.sessionId,
        itemId: answer.itemId,
        itemText: itemText(answer.itemId),
        response: answer.responsePayload ?? null,
        answeredAt: iso(answer.createdAt),
      })),
      // Exactly what GET /v1/rcfa/status returns to the member, as JSON.
      results: rcfaResults.map((result) => JSON.parse(JSON.stringify(toClientResultSummary(result)))),
    },
    waitlist: waitlist.map((row) => ({
      email: row.email ?? null,
      phone: row.phone ?? null,
      intent: row.intent ?? null,
      emailConsentAt: iso(row.emailConsentAt),
      source: row.source ?? null,
      zip: row.zip ?? null,
      ipCountry: row.ipCountry ?? null,
      ipRegion: row.ipRegion ?? null,
      ipCity: row.ipCity ?? null,
      latTrunc: row.latTrunc ?? null,
      lngTrunc: row.lngTrunc ?? null,
      ip: row.ip ?? null,
      userAgent: row.userAgent ?? null,
      createdAt: iso(row.createdAt),
    })),
    experiments: assignments.map((assignment) => ({
      key: experimentKeys.get(assignment.experimentId) ?? null,
      variant: assignment.variant,
      assignedAt: iso(assignment.assignedAt),
    })),
    activityDays: activityDays.map((row) => row.day.toISOString().slice(0, 10)),
    deletionRequests: deletionRequests.map((row) => ({
      status: row.status,
      reason: row.reason ?? null,
      requestedAt: iso(row.requestedAt),
      executableAt: iso(row.executableAt),
      startedAt: iso(row.startedAt),
      completedAt: iso(row.completedAt),
      cancelledAt: iso(row.cancelledAt),
      blockedAt: iso(row.blockedAt),
    })),
    invitesIssued: invitesIssued.map((row) => ({
      usesCount: row.usesCount,
      maxUses: row.maxUses ?? null,
      createdAt: iso(row.createdAt),
      expiresAt: iso(row.expiresAt),
      revokedAt: iso(row.revokedAt),
    })),
  };
}

export type AccountExportSections = Awaited<ReturnType<typeof loadAccountExportSections>>;
