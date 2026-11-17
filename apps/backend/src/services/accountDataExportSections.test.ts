import { describe, expect, it } from 'vitest';

import { loadAccountExportSections } from './accountDataExportSections';

// Synthetic fixture: the member, another member they matched with, and a stranger.
const memberId = '00000000-0000-0000-0000-0000000000e1';
const otherId = '00000000-0000-0000-0000-0000000000e2';
const strangerId = '00000000-0000-0000-0000-0000000000e3';
const memberEmail = 'export_member@example.test';
// Differs from the member's email only where the member has `_` (a LIKE wildcard).
const lookAlikeEmail = 'exportXmember@example.test';
const matchId = '00000000-0000-0000-0000-00000000aa01';
const strangerMatchId = '00000000-0000-0000-0000-00000000aa02';
const planId = '00000000-0000-0000-0000-00000000bb01';
const threadId = '00000000-0000-0000-0000-00000000cc01';
const otherThreadId = '00000000-0000-0000-0000-00000000cc02';
const sessionId = '00000000-0000-0000-0000-00000000dd01';
const experimentId = '00000000-0000-0000-0000-00000000ee01';

const t = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));

// Sentinels that must never appear anywhere in the export.
const SECRET = {
  passwordHash: 'SECRET_password_hash',
  otpCodeHash: 'SECRET_otp_code_hash',
  credentialTokenHash: 'SECRET_credential_token_hash',
  inviteTokenHash: 'SECRET_invite_token_hash',
  sessionToken: 'SECRET_session_token',
  downloadToken: 'SECRET_download_token',
  faceEmbedding: 'SECRET_face_embedding',
  chemistryEmbedding: 'SECRET_chemistry_embedding',
  profileVector: 'SECRET_profile_vector',
  stepNonce: 'SECRET_step_nonce',
  stepHash: 'SECRET_step_hash',
  challengeStep: 'SECRET_challenge_step',
  processingError: 'SECRET_processing_error',
  otherMessage: 'SECRET_other_member_message',
  otherDisplayName: 'SECRET_other_display_name',
  otherEmail: 'secret.other@example.test',
  lookAlikeName: 'SECRET_look_alike_name',
  lookAlikePhone: '+15550007777',
  lookAlikeIp: '192.0.2.99',
  reportAboutMember: 'SECRET_report_about_member',
  reportMetadata: 'SECRET_report_metadata',
  disputeSummary: 'SECRET_dispute_summary',
  intendedEmail: 'secret.invitee@example.test',
  intendedPhone: '+15550009999',
  slateData: 'SECRET_slate_data',
  compatibilityVector: 'SECRET_compatibility_vector',
  abuseSignal: 'SECRET_abuse_signal',
  moderationSignal: 'SECRET_moderation_signal',
  launchRiskFlag: 'SECRET_launch_risk_flag',
  moderationReason: 'SECRET_moderation_reason',
  adminNotes: 'SECRET_admin_verification_notes',
  adminAudit: 'SECRET_admin_audit',
  aiFlag: 'SECRET_ai_flag',
  constructScore: 'SECRET_construct_score',
  validityReport: 'SECRET_validity_report',
  stripePi: 'SECRET_stripe_pi',
  paypalOrder: 'SECRET_paypal_order',
  paypalAuthorization: 'SECRET_paypal_authorization',
  paypalSubscriptionId: 'SECRET_paypal_subscription_id',
  paypalPayer: 'SECRET_paypal_payer',
  paypalRaw: 'SECRET_paypal_raw',
  stripeCustomer: 'SECRET_stripe_customer',
  twilioSid: 'SECRET_twilio_sid',
  providerCheckId: 'SECRET_provider_check_id',
  storageKey: 'SECRET_storage_key',
  selfieUrl: 'SECRET_selfie_url',
  snapshotData: 'SECRET_snapshot_data_blob',
  conversationMetadata: 'SECRET_conversation_metadata',
  emailKey: 'SECRET_waitlist_email_key',
  rcfaSeed: 987654321,
  responseTimeMs: 7654321,
};

function fixtureTables(): Record<string, Record<string, unknown>[]> {
  return {
    user: [
      {
        id: memberId,
        email: memberEmail,
        phone: '+15550001111',
        phoneNumber: '+15550001111',
        phoneVerified: true,
        phoneVerifiedAt: t(1),
        verifiedAt: t(2),
        selfieStatus: 'approved',
        selfieUploadedAt: t(3),
        selfieUrl: SECRET.selfieUrl,
        membershipStatus: 'ACTIVE',
        membershipSource: 'PAYPAL',
        launchRegionKey: 'region-1',
        launchMode: 'IN_PILOT',
        launchRiskFlags: { flag: SECRET.launchRiskFlag },
        inviteConsumedAt: t(4),
        rcfaStatus: 'COMPLETED',
        chemistryConsentAt: t(5),
        lastActivityIp: '203.0.113.7',
        lastActivityUserAgent: 'SyntheticAgent/1.0',
        passwordHash: SECRET.passwordHash,
        faceEmbeddingJson: { v: SECRET.faceEmbedding },
        chemistryEmbeddingJson: { v: SECRET.chemistryEmbedding },
        moderationState: 'RESTRICTED',
        moderationReason: SECRET.moderationReason,
        solicitationStrikes: 3,
        stripeCustomerId: SECRET.stripeCustomer,
        paypalPayerId: SECRET.paypalPayer,
      },
      { id: otherId, email: SECRET.otherEmail, passwordHash: SECRET.passwordHash },
    ],
    profile: [
      {
        userId: memberId,
        displayName: 'Member',
        gender: 'woman',
        educationLevel: 'bachelors',
        financialComfort: 'comfortable',
        spendingStyle: 'balanced',
        workIntensity: 'steady',
        educationPreferenceStrictness: 'flexible',
        lifestylePreferences: { pets: 'yes' },
        industry: 'technology',
        workStyle: 'hybrid',
        visibility: 'standard',
        consentMatchmaking: true,
        consentVerification: false,
      },
      { userId: otherId, displayName: SECRET.otherDisplayName, gender: 'man' },
    ],
    conversationThread: [
      { id: threadId, userId: memberId, kind: 'concierge', createdAt: t(10), updatedAt: t(12) },
      { id: otherThreadId, userId: otherId, kind: 'concierge', createdAt: t(9), updatedAt: t(9) },
    ],
    conversationMessage: [
      { id: 'm2', threadId, role: 'assistant', text: 'Hello back', metadata: { m: SECRET.conversationMetadata }, createdAt: t(12) },
      { id: 'm1', threadId, role: 'user', text: 'Hello concierge', metadata: null, createdAt: t(11) },
      { id: 'm3', threadId: otherThreadId, role: 'user', text: SECRET.otherMessage, createdAt: t(9) },
    ],
    conciergeSnapshot: [
      {
        id: 's1',
        email: 'Export_Member@Example.TEST',
        name: 'Member',
        intakeSummary: 'Looking for something steady',
        snapshot: { valuesMap: { pace: 'slow' } },
        data: { calendar: { confirmations: [{ withName: SECRET.snapshotData }] } },
        lastSessionAt: t(13),
        createdAt: t(13),
        updatedAt: t(14),
      },
      { id: 's2', email: SECRET.otherEmail, name: SECRET.otherDisplayName, createdAt: t(1) },
      { id: 's3', email: lookAlikeEmail, name: SECRET.lookAlikeName, intakeSummary: SECRET.lookAlikeName, createdAt: t(2) },
    ],
    match: [
      {
        id: matchId,
        a: otherId,
        b: memberId,
        status: 'chat_open',
        createdAt: t(20),
        closesAt: t(90),
        aChatConfirmedAt: t(21),
        bChatConfirmedAt: t(22),
        chatOpenedAt: t(23),
      },
      { id: strangerMatchId, a: otherId, b: strangerId, status: 'chat_open', createdAt: t(19) },
    ],
    matchMessage: [
      { id: 'mm2', matchId, senderId: memberId, body: 'See you Friday', createdAt: t(26) },
      { id: 'mm1', matchId, senderId: otherId, body: SECRET.otherMessage, createdAt: t(25) },
      { id: 'mm0', matchId, senderId: memberId, body: 'Hi there', createdAt: t(24) },
    ],
    matchFeedback: [
      { id: 'f1', email: 'EXPORT_member@example.test', matchId, action: 'more_like_this', createdAt: t(27) },
      { id: 'f2', email: SECRET.otherEmail, matchId, action: 'hard_no', createdAt: t(27) },
      { id: 'f3', email: lookAlikeEmail, matchId: SECRET.lookAlikeName, action: 'hard_no', createdAt: t(28) },
    ],
    feedback: [
      { id: 'fb1', dateId: planId, fromUser: memberId, scores: { overall: 4 }, notes: 'Nice time', createdAt: t(40) },
      { id: 'fb2', dateId: planId, fromUser: otherId, scores: { overall: 1 }, notes: SECRET.otherMessage, createdAt: t(40) },
    ],
    datePlan: [
      { id: planId, matchId, activity: 'coffee', venue: 'Cafe', startsAt: t(35), status: 'confirmed', updatedAt: t(30) },
      { id: 'plan-stranger', matchId: strangerMatchId, activity: SECRET.otherMessage, updatedAt: t(30) },
    ],
    datePlanResponse: [
      { id: 'r1', planId, userId: memberId, viewedAt: t(31), intent: 'confirm_interest', respondedAt: t(32), createdAt: t(31), updatedAt: t(32) },
      { id: 'r2', planId, userId: otherId, intent: SECRET.otherMessage, createdAt: t(31), updatedAt: t(31) },
    ],
    datePlanDayOfSignal: [
      { id: 'd1', planId, userId: memberId, viewedAt: t(33), kind: 'on_my_way', signaledAt: t(34), createdAt: t(33), updatedAt: t(34) },
    ],
    datePlanOutcomeResolution: [
      { id: 'o1', planId, userId: memberId, viewedAt: t(41), intent: 'we_met', respondedAt: t(42), createdAt: t(41), updatedAt: t(42) },
    ],
    datePlanNextStepDecision: [
      { id: 'n1', planId, userId: memberId, viewedAt: t(43), intent: 'see_again', respondedAt: t(44), createdAt: t(43), updatedAt: t(44) },
    ],
    report: [
      { id: 'rep1', reporter: memberId, reported: otherId, reason: 'rude', metadata: { m: SECRET.reportMetadata }, createdAt: t(50) },
      { id: 'rep2', reporter: otherId, reported: memberId, reason: SECRET.reportAboutMember, createdAt: t(51) },
    ],
    stake: [{ id: 'st1', userId: memberId, dateId: planId, amountCents: 2000, stripePi: SECRET.stripePi, state: 'held', createdAt: t(60) }],
    stakeIntent: [
      {
        id: 'si1',
        userId: memberId,
        amountCents: 2000,
        currency: 'USD',
        provider: 'paypal',
        paypalOrderId: SECRET.paypalOrder,
        paypalAuthorizationId: SECRET.paypalAuthorization,
        stripePaymentIntentId: SECRET.stripePi,
        status: 'authorized',
        authExpiresAt: t(70),
        createdAt: t(61),
        updatedAt: t(62),
      },
    ],
    dateStake: [
      {
        id: 'ds1',
        matchId,
        initiatorId: otherId,
        counterpartId: memberId,
        amountCents: 1500,
        currency: 'USD',
        status: 'authorized',
        paypalOrderId: SECRET.paypalOrder,
        paypalAuthorizationId: SECRET.paypalAuthorization,
        ruleOutcome: null,
        noShowUserId: otherId,
        authorizedAt: t(63),
        releasedAt: null,
        completedAt: null,
        createdAt: t(63),
        updatedAt: t(64),
        initiatorOptIn: true,
        counterpartOptIn: false,
      },
    ],
    paypalSubscription: [
      {
        id: 'ps1',
        userId: memberId,
        subscriptionId: SECRET.paypalSubscriptionId,
        payerId: SECRET.paypalPayer,
        status: 'ACTIVE',
        planId: 'P-PLAN',
        nextBillingTime: t(99),
        raw: { r: SECRET.paypalRaw },
        createdAt: t(65),
        updatedAt: t(66),
      },
    ],
    creditLedger: [{ id: 'cl1', userId: memberId, type: 'REFERRAL', months: 1, metadata: { referredUserId: otherId }, createdAt: t(67) }],
    referral: [
      { id: 'ref1', referrerUserId: memberId, referredUserId: otherId, status: 'QUALIFIED', qualifiedAt: t(69), createdAt: t(68) },
    ],
    phoneVerification: [
      {
        id: 'pv1',
        userId: memberId,
        phone: '+15550001111',
        lineType: 'mobile',
        carrierName: 'Carrier',
        status: 'approved',
        latestVerificationSid: SECRET.twilioSid,
        latestCheckSid: SECRET.twilioSid,
        verifiedAt: t(71),
        createdAt: t(70),
        updatedAt: t(71),
      },
    ],
    credentialClaim: [
      {
        id: 'cc1',
        userId: memberId,
        type: 'work_email',
        label: 'Employer',
        domain: 'example.test',
        licenseState: null,
        licenseNumber: null,
        status: 'verified',
        method: 'email_link',
        verificationEmail: 'work@example.test',
        verificationTokenHash: SECRET.credentialTokenHash,
        verifiedAt: t(73),
        createdAt: t(72),
        updatedAt: t(73),
      },
    ],
    idAgeCheckSession: [
      { id: 'ia1', userId: memberId, token: SECRET.sessionToken, status: 'completed', providerCheckId: SECRET.providerCheckId, ageVerified: true, faceMatch: true, completedAt: t(75), createdAt: t(74) },
    ],
    selfieVerificationSession: [
      { id: 'sv1', userId: memberId, token: SECRET.sessionToken, status: 'completed', selfieUrl: SECRET.selfieUrl, completedAt: t(77), createdAt: t(76) },
    ],
    verificationStatus: [
      { id: 'vs1', userId: memberId, provider: 'stripe_identity', status: 'verified', reference: SECRET.providerCheckId, createdAt: t(78), updatedAt: t(79) },
    ],
    chemistryPhoto: [
      { id: 'cp1', userId: memberId, storageKey: SECRET.storageKey, status: 'processed', createdAt: t(80), processedAt: t(81), deleteAt: t(95) },
    ],
    rcfaAssessmentSession: [
      {
        id: sessionId,
        userId: memberId,
        form: 'QUICK',
        status: 'COMPLETED',
        language: 'en',
        seed: SECRET.rcfaSeed,
        totalItems: 44,
        responseCount: 2,
        totalResponseTimeMs: SECRET.responseTimeMs,
        medianResponseTimeMs: SECRET.responseTimeMs,
        startedAt: t(82),
        completedAt: t(85),
      },
    ],
    rcfaAssessmentResponse: [
      { id: 'ra2', sessionId, itemId: 'Q002', responsePayload: { value: 4 }, responseTimeMs: SECRET.responseTimeMs, createdAt: t(84) },
      { id: 'ra1', sessionId, itemId: 'Q001', responsePayload: { value: 2 }, responseTimeMs: SECRET.responseTimeMs, createdAt: t(83) },
    ],
    rcfaAssessmentResult: [
      {
        id: 'rr1',
        userId: memberId,
        sessionId,
        form: 'QUICK',
        interpretability: 'INTERPRETABLE',
        useStatus: 'ACTIVE',
        dataQualityScore: 92,
        normStatus: 'PRE_CALIBRATION',
        constructScores: { trait: SECRET.constructScore },
        preferenceProfile: { kids: 'wants' },
        validityReport: { flags: [SECRET.validityReport] },
        profileSummary: { headline: 'Steady and warm' },
        completedAt: t(85),
      },
    ],
    waitlistEntry: [
      {
        id: 'w1',
        createdAt: t(0),
        email: 'Export_Member@example.test',
        emailKey: SECRET.emailKey,
        phone: '+15550001111',
        phoneKey: SECRET.emailKey,
        intent: 'member',
        emailConsentAt: t(0),
        emailSuppressedAt: null,
        source: 'landing',
        ip: '198.51.100.4',
        userAgent: 'SyntheticAgent/0.9',
        ipCountry: 'US',
        ipRegion: 'CA',
        ipCity: 'Oakland',
        latTrunc: 37.8,
        lngTrunc: -122.2,
        zip: '94607',
      },
      { id: 'w2', createdAt: t(0), email: SECRET.otherEmail },
      { id: 'w3', createdAt: t(1), email: lookAlikeEmail, phone: SECRET.lookAlikePhone, ip: SECRET.lookAlikeIp },
    ],
    experimentAssignment: [{ id: 'ea1', experimentId, userId: memberId, variant: 'B', reason: 'auto', assignedAt: t(86) }],
    experiment: [{ id: experimentId, key: 'concierge_tone', description: 'internal description', allocation: { a: 50 } }],
    userActivityDay: [
      { id: 'ad2', userId: memberId, day: new Date('2026-01-03T00:00:00.000Z'), createdAt: t(88) },
      { id: 'ad1', userId: memberId, day: new Date('2026-01-02T00:00:00.000Z'), createdAt: t(87) },
    ],
    accountDeletionRequest: [
      {
        id: 'del1',
        userId: memberId,
        status: 'cancelled',
        reason: 'taking a break',
        requestedAt: t(89),
        executableAt: t(98),
        startedAt: null,
        completedAt: null,
        cancelledAt: t(90),
        blockedAt: null,
        metadata: { deletedIdentityHash: 'SECRET_identity_hash' },
        createdAt: t(89),
      },
    ],
    invite: [
      {
        id: 'inv1',
        tokenHash: SECRET.inviteTokenHash,
        referrerUserId: memberId,
        usesCount: 1,
        maxUses: 1,
        intendedEmail: SECRET.intendedEmail,
        intendedPhone: SECRET.intendedPhone,
        expiresAt: t(97),
        revokedAt: null,
        createdAt: t(91),
      },
    ],
    // Populated tables the export must never read.
    matchSlate: [{ id: 'slate', userId: memberId, data: { d: SECRET.slateData } }],
    profileEmbedding: [{ userId: memberId, vector: { v: SECRET.profileVector } }],
    faceCheckAttempt: [
      { id: 'fc1', userId: memberId, stepNonces: [SECRET.stepNonce], stepHashes: [SECRET.stepHash], challengeSteps: [SECRET.challengeStep], processingError: SECRET.processingError },
    ],
    otpToken: [{ id: 'otp', email: memberEmail, codeHash: SECRET.otpCodeHash }],
    accountDataExportJob: [{ id: 'job', userId: memberId, downloadToken: SECRET.downloadToken }],
    rcfaCompatibilityCache: [{ id: 'cache', userAId: memberId, userBId: otherId, vector: { v: SECRET.compatibilityVector } }],
    abuseSignal: [{ id: 'ab', userId: memberId, metadata: { m: SECRET.abuseSignal } }],
    moderationSignal: [{ id: 'ms', userId: memberId, reasons: [SECRET.moderationSignal] }],
    moderationSignalFeedback: [{ id: 'msf', userId: memberId, context: { c: SECRET.moderationSignal } }],
    moderationCase: [{ id: 'mc', subjectUserId: memberId, resolutionSummary: SECRET.reportAboutMember }],
    adminDispute: [{ id: 'ad', userId: memberId, resolutionSummary: SECRET.disputeSummary }],
    adminVerification: [{ id: 'av', userId: memberId, notes: SECRET.adminNotes }],
    adminAudit: [{ id: 'aa', entityId: memberId, notes: SECRET.adminAudit }],
    adminAiFlag: [{ id: 'af', objectId: memberId, explanation: SECRET.aiFlag }],
  };
}

/** Emulates Postgres ILIKE (Prisma 5.22 renders insensitive equals this way): `_`, `%` wildcards, `\` escape. */
function ilike(value: string, pattern: string): boolean {
  const literal = (char: string) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let regex = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === '\\' && i + 1 < pattern.length) {
      i += 1;
      regex += literal(pattern[i]);
    } else if (char === '_') regex += '.';
    else if (char === '%') regex += '.*';
    else regex += literal(char);
  }
  return new RegExp(`^${regex}$`, 'is').test(value);
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
    const c = condition as Record<string, unknown>;
    if ('in' in c) return (c.in as unknown[]).includes(value);
    if ('equals' in c) {
      if (c.mode === 'insensitive') return typeof value === 'string' && ilike(value, String(c.equals));
      return value === c.equals;
    }
    throw new Error(`unsupported where condition ${JSON.stringify(condition)}`);
  }
  return value === condition;
}

function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'OR') return (condition as Record<string, unknown>[]).some((w) => matchesWhere(row, w));
    return matchesCondition(row[key], condition);
  });
}

function sortRows(rows: Record<string, unknown>[], orderBy: unknown) {
  const orders = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []) as Record<string, 'asc' | 'desc'>[];
  return [...rows].sort((left, right) => {
    for (const order of orders) {
      const [field, direction] = Object.entries(order)[0];
      const a = left[field] instanceof Date ? (left[field] as Date).getTime() : (left[field] as any);
      const b = right[field] instanceof Date ? (right[field] as Date).getTime() : (right[field] as any);
      if (a === b) continue;
      if (a === null || a === undefined) return 1;
      if (b === null || b === undefined) return -1;
      return (a < b ? -1 : 1) * (direction === 'desc' ? -1 : 1);
    }
    return 0;
  });
}

/** In-memory fake that filters by `where` but ignores `select`, returning full rows. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const queried: string[] = [];
  const wheres: { model: string; where: unknown }[] = [];
  const db = new Proxy(
    {},
    {
      get(_target, model: string) {
        const rows = () => tables[model] ?? [];
        const findMany = async (args: any = {}) => {
          queried.push(model);
          wheres.push({ model, where: args.where });
          return sortRows(rows().filter((row) => matchesWhere(row, args.where)), args.orderBy);
        };
        const findFirst = async (args: any = {}) => (await findMany(args))[0] ?? null;
        return { findMany, findFirst, findUnique: findFirst };
      },
    },
  );
  return { db, queried, wheres };
}

async function exportFixture() {
  const { db, queried, wheres } = fakeDb(fixtureTables());
  const sections = await loadAccountExportSections(db as never, { userId: memberId, email: memberEmail });
  return { sections, queried, wheres };
}

describe('loadAccountExportSections', () => {
  it('emits the member account, profile and concierge sections as JSON-safe values', async () => {
    const { sections } = await exportFixture();

    expect(JSON.parse(JSON.stringify(sections))).toEqual(sections);
    expect(sections.account).toEqual({
      phone: '+15550001111',
      phoneNumber: '+15550001111',
      phoneVerified: true,
      phoneVerifiedAt: t(1).toISOString(),
      verifiedAt: t(2).toISOString(),
      selfieStatus: 'approved',
      selfieUploadedAt: t(3).toISOString(),
      membershipStatus: 'ACTIVE',
      membershipSource: 'PAYPAL',
      launchRegionKey: 'region-1',
      launchMode: 'IN_PILOT',
      inviteConsumedAt: t(4).toISOString(),
      rcfaStatus: 'COMPLETED',
      chemistryConsentAt: t(5).toISOString(),
      lastActivityIp: '203.0.113.7',
      lastActivityUserAgent: 'SyntheticAgent/1.0',
    });
    expect(sections.profileDetails).toMatchObject({ gender: 'woman', industry: 'technology', consentMatchmaking: true });
    expect(sections.conciergeConversations).toEqual([
      {
        kind: 'concierge',
        createdAt: t(10).toISOString(),
        updatedAt: t(12).toISOString(),
        messages: [
          { role: 'user', text: 'Hello concierge', createdAt: t(11).toISOString() },
          { role: 'assistant', text: 'Hello back', createdAt: t(12).toISOString() },
        ],
      },
    ]);
    expect(sections.conciergeSnapshots).toEqual([
      {
        name: 'Member',
        intakeSummary: 'Looking for something steady',
        snapshot: { valuesMap: { pace: 'slow' } },
        lastSessionAt: t(13).toISOString(),
        createdAt: t(13).toISOString(),
        updatedAt: t(14).toISOString(),
      },
    ]);
  });

  it('emits only the member side of matches, messages, feedback, plans and reports', async () => {
    const { sections } = await exportFixture();

    expect(sections.matches).toEqual([
      {
        id: matchId,
        status: 'chat_open',
        createdAt: t(20).toISOString(),
        closesAt: t(90).toISOString(),
        chatOpenedAt: t(23).toISOString(),
        chatConfirmedAt: t(22).toISOString(),
      },
    ]);
    expect(sections.messagesSent).toEqual([
      { matchId, body: 'Hi there', createdAt: t(24).toISOString() },
      { matchId, body: 'See you Friday', createdAt: t(26).toISOString() },
    ]);
    expect(sections.matchFeedback).toEqual([{ matchId, action: 'more_like_this', createdAt: t(27).toISOString() }]);
    expect(sections.dateFeedback).toEqual([
      { dateId: planId, scores: { overall: 4 }, notes: 'Nice time', createdAt: t(40).toISOString() },
    ]);
    expect(sections.datePlans.plans).toEqual([
      {
        id: planId,
        matchId,
        activity: 'coffee',
        venue: 'Cafe',
        startsAt: t(35).toISOString(),
        status: 'confirmed',
        updatedAt: t(30).toISOString(),
      },
    ]);
    expect(sections.datePlans.responses).toHaveLength(1);
    expect(sections.datePlans.dayOfSignals[0]).toMatchObject({ planId, kind: 'on_my_way' });
    expect(sections.datePlans.outcomeResolutions[0]).toMatchObject({ planId, intent: 'we_met' });
    expect(sections.datePlans.nextStepDecisions[0]).toMatchObject({ planId, intent: 'see_again' });
    expect(sections.reportsFiled).toEqual([{ reason: 'rude', createdAt: t(50).toISOString() }]);
  });

  it('emits payments, verification, questionnaire and account history without provider internals', async () => {
    const { sections } = await exportFixture();

    expect(sections.payments.stakes).toEqual([{ amountCents: 2000, state: 'held', createdAt: t(60).toISOString() }]);
    expect(sections.payments.stakeIntents[0]).toMatchObject({ amountCents: 2000, currency: 'USD', status: 'authorized' });
    expect(sections.payments.dateStakes).toEqual([
      {
        role: 'counterpart',
        optedIn: false,
        amountCents: 1500,
        currency: 'USD',
        status: 'authorized',
        ruleOutcome: null,
        authorizedAt: t(63).toISOString(),
        releasedAt: null,
        completedAt: null,
        createdAt: t(63).toISOString(),
        updatedAt: t(64).toISOString(),
      },
    ]);
    expect(sections.payments.paypalSubscriptions[0]).toMatchObject({ status: 'ACTIVE', planId: 'P-PLAN' });
    expect(sections.payments.creditLedger).toEqual([{ type: 'REFERRAL', months: 1, createdAt: t(67).toISOString() }]);
    expect(sections.payments.referrals).toEqual([
      { role: 'referrer', status: 'QUALIFIED', qualifiedAt: t(69).toISOString(), createdAt: t(68).toISOString() },
    ]);
    expect(sections.verification.phoneVerification).toEqual({
      phone: '+15550001111',
      status: 'approved',
      lineType: 'mobile',
      verifiedAt: t(71).toISOString(),
    });
    expect(sections.verification.credentialClaims[0]).toMatchObject({ label: 'Employer', verificationEmail: 'work@example.test' });
    expect(sections.verification.idAgeCheckSessions[0]).toMatchObject({ status: 'completed', ageVerified: true });
    expect(sections.verification.selfieSessions[0]).toMatchObject({ status: 'completed' });
    expect(sections.verification.verificationStatus).toMatchObject({ provider: 'stripe_identity', status: 'verified' });
    expect(sections.verification.chemistryPhotos[0]).toMatchObject({ status: 'processed' });

    expect(sections.questionnaire.sessions).toEqual([
      { sessionId, form: 'QUICK', status: 'COMPLETED', startedAt: t(82).toISOString(), completedAt: t(85).toISOString() },
    ]);
    expect(sections.questionnaire.answers.map((answer) => answer.itemId)).toEqual(['Q001', 'Q002']);
    expect(sections.questionnaire.answers[0]).toMatchObject({ sessionId, response: { value: 2 }, answeredAt: t(83).toISOString() });
    expect(Object.keys(sections.questionnaire.answers[0]).sort()).toEqual(
      ['answeredAt', 'itemId', 'itemText', 'response', 'sessionId'],
    );
    expect(sections.questionnaire.results).toEqual([
      {
        form: 'QUICK',
        completedAt: t(85).toISOString(),
        interpretability: 'INTERPRETABLE',
        useStatus: 'ACTIVE',
        dataQualityScore: 92,
        normStatus: 'PRE_CALIBRATION',
        profileSummary: { headline: 'Steady and warm' },
      },
    ]);

    expect(sections.waitlist).toEqual([
      {
        email: 'Export_Member@example.test',
        phone: '+15550001111',
        intent: 'member',
        emailConsentAt: t(0).toISOString(),
        source: 'landing',
        zip: '94607',
        ipCountry: 'US',
        ipRegion: 'CA',
        ipCity: 'Oakland',
        latTrunc: 37.8,
        lngTrunc: -122.2,
        ip: '198.51.100.4',
        userAgent: 'SyntheticAgent/0.9',
        createdAt: t(0).toISOString(),
      },
    ]);
    expect(sections.experiments).toEqual([{ key: 'concierge_tone', variant: 'B', assignedAt: t(86).toISOString() }]);
    expect(sections.activityDays).toEqual(['2026-01-02', '2026-01-03']);
    expect(sections.deletionRequests).toEqual([
      {
        status: 'cancelled',
        reason: 'taking a break',
        requestedAt: t(89).toISOString(),
        executableAt: t(98).toISOString(),
        startedAt: null,
        completedAt: null,
        cancelledAt: t(90).toISOString(),
        blockedAt: null,
      },
    ]);
    expect(sections.invitesIssued).toEqual([
      { usesCount: 1, maxUses: 1, createdAt: t(91).toISOString(), expiresAt: t(97).toISOString(), revokedAt: null },
    ]);
  });

  it('matches the member email exactly, escaping LIKE wildcards, and never a look-alike address', async () => {
    const { sections, wheres } = await exportFixture();

    const escaped = { email: { equals: 'export\\_member@example.test', mode: 'insensitive' } };
    for (const model of ['conciergeSnapshot', 'matchFeedback', 'waitlistEntry']) {
      expect(wheres.find((entry) => entry.model === model)?.where, model).toEqual(escaped);
    }
    expect(sections.conciergeSnapshots).toHaveLength(1);
    expect(sections.matchFeedback).toHaveLength(1);
    expect(sections.waitlist).toHaveLength(1);
    const serialized = JSON.stringify(sections);
    expect(serialized).not.toContain(lookAlikeEmail);
  });

  it('never emits secrets, embeddings, other members, moderation or RCFA internals', async () => {
    const { sections, queried } = await exportFixture();
    const serialized = JSON.stringify(sections);

    for (const [name, sentinel] of Object.entries(SECRET)) {
      expect(serialized, `export leaked ${name}`).not.toContain(String(sentinel));
    }
    expect(serialized).not.toContain(otherId);
    expect(serialized).not.toContain(strangerId);
    for (const forbiddenKey of [
      'passwordHash',
      'codeHash',
      'tokenHash',
      'verificationTokenHash',
      'downloadToken',
      'tokenVersion',
      'token',
      'faceEmbeddingJson',
      'chemistryEmbeddingJson',
      'embed',
      'vector',
      'stepNonces',
      'stepHashes',
      'challengeSteps',
      'processingError',
      'intendedEmail',
      'intendedPhone',
      'launchRiskFlags',
      'solicitationStrikes',
      'moderationState',
      'moderationReason',
      'constructScores',
      'validityReport',
      'seed',
      'responseTimeMs',
      'stripePi',
      'paypalOrderId',
      'paypalAuthorizationId',
      'subscriptionId',
      'payerId',
      'raw',
      'storageKey',
      'noShowUserId',
    ]) {
      expect(serialized, `export contains key ${forbiddenKey}`).not.toContain(`"${forbiddenKey}"`);
    }
    for (const model of [
      'matchSlate',
      'profileEmbedding',
      'faceCheckAttempt',
      'otpToken',
      'accountDataExportJob',
      'rcfaCompatibilityCache',
      'abuseSignal',
      'moderationSignal',
      'moderationSignalFeedback',
      'moderationCase',
      'adminDispute',
      'adminVerification',
      'adminAudit',
      'adminAiFlag',
      'emailPreference',
    ]) {
      expect(queried, `export read ${model}`).not.toContain(model);
    }
  });
});
