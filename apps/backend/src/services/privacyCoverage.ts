import type { Prisma } from '../prismaClient';

/**
 * Privacy decision per Prisma model for the self-serve paths
 * (processDueAccountDeletionRequests and requestDataExport).
 *
 * deletion:
 * - user_row: the users row itself.
 * - schema_cascade: schema.prisma declares onDelete: Cascade towards the user (nothing more is claimed).
 * - explicit: deleted by code in the self-serve deletion path.
 * - retained: kept on purpose; the note says why.
 * - open: not yet decided or production behaviour not verified.
 * - no_member_data: holds no member data.
 * export:
 * - included: read and emitted by the export.
 * - excluded: deliberately not exported; the note says why.
 * - open: not yet decided.
 * - no_member_data: holds no member data.
 *
 * privacyCoverage.test.ts fails when a model has no entry, so new models need a decision.
 */
export type PrivacyDeletionDecision = 'user_row' | 'schema_cascade' | 'explicit' | 'retained' | 'open' | 'no_member_data';
export type PrivacyExportDecision = 'included' | 'excluded' | 'open' | 'no_member_data';
export type PrivacyCoverageEntry = {
  deletion: PrivacyDeletionDecision;
  export: PrivacyExportDecision;
  note: string;
};

export const PRIVACY_COVERAGE: Record<Prisma.ModelName, PrivacyCoverageEntry> = {
  User: {
    deletion: 'user_row',
    export: 'included',
    note: 'Export emits basics plus `account`; passwordHash, embeddings, provider ids, moderation and launch risk fields are excluded.',
  },
  IntakeDraft: { deletion: 'schema_cascade', export: 'included', note: 'Existing export key intakeDraft.' },
  Profile: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Existing `profile` plus `profileDetails`; location is an Unsupported(geography) column Prisma cannot select.',
  },
  ValuesMap: { deletion: 'schema_cascade', export: 'included', note: 'Existing export emits `map`; the embed vector is excluded.' },
  Preferences: { deletion: 'schema_cascade', export: 'included', note: 'Existing export key preferences.' },
  ProfileEmbedding: { deletion: 'schema_cascade', export: 'excluded', note: 'Derived embedding vector, not member-supplied data.' },
  Match: {
    deletion: 'open',
    export: 'included',
    note: 'Shared with the other member; a/b have no onDelete (nullable FK). Export emits id/status/timestamps only, no partner fields.',
  },
  MatchSlate: { deletion: 'schema_cascade', export: 'excluded', note: 'Slate data describes other members (candidates).' },
  ConversationThread: { deletion: 'schema_cascade', export: 'included', note: 'Concierge threads (kind, timestamps).' },
  ConversationMessage: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Cascades via thread. Export emits role/text/createdAt; metadata excluded.',
  },
  BotNegotiation: { deletion: 'open', export: 'open', note: 'Match-scoped; follows the open Match decision.' },
  DatePlan: {
    deletion: 'open',
    export: 'included',
    note: 'Cascades from Match, whose deletion is open. Export covers plans for the member\'s matches.',
  },
  DatePlanResponse: { deletion: 'schema_cascade', export: 'included', note: 'Member\'s own rows only.' },
  DatePlanDayOfSignal: { deletion: 'schema_cascade', export: 'included', note: 'Member\'s own rows only.' },
  DatePlanOutcomeResolution: { deletion: 'schema_cascade', export: 'included', note: 'Member\'s own rows only.' },
  DatePlanNextStepDecision: { deletion: 'schema_cascade', export: 'included', note: 'Member\'s own rows only.' },
  Stake: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Payment record; whether it must be retained for accounting is not decided. Export omits stripePi.',
  },
  StakeIntent: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Payment record; retention not decided. Export omits Stripe/PayPal ids.',
  },
  DateStake: {
    deletion: 'open',
    export: 'included',
    note: 'Required FKs without onDelete (Restrict): deletion of a member with a date stake is not established. Export omits partner and provider ids.',
  },
  Report: {
    deletion: 'open',
    export: 'included',
    note: 'reporter/reported have no onDelete. Export: reports the member filed (reason, createdAt); reports about the member are never exported.',
  },
  Feedback: { deletion: 'open', export: 'included', note: 'fromUser has no onDelete. Export: the member\'s own date feedback.' },
  MatchFeedback: { deletion: 'explicit', export: 'included', note: 'No FK; keyed by email (case-insensitive).' },
  MatchMessage: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Sender FK cascades. Export: only messages the member sent.',
  },
  AbuseSignal: { deletion: 'schema_cascade', export: 'excluded', note: 'Internal anti-abuse signal.' },
  ModerationSignal: { deletion: 'schema_cascade', export: 'excluded', note: 'Internal moderation signal.' },
  ModerationSignalFeedback: { deletion: 'schema_cascade', export: 'excluded', note: 'Internal moderation feedback.' },
  OtpToken: { deletion: 'explicit', export: 'excluded', note: 'No FK; keyed by email. Short-lived login code hash (secret).' },
  StripeEvent: { deletion: 'no_member_data', export: 'no_member_data', note: 'Webhook idempotency ids only.' },
  PaypalSubscription: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Export: status, planId, next billing, timestamps; subscription/payer ids and raw JSON excluded.',
  },
  PaypalEvent: {
    deletion: 'open',
    export: 'excluded',
    note: 'Raw provider payloads not keyed to a member; may contain payer details. Raw provider JSON is never exported.',
  },
  PaypalWebhookEvent: {
    deletion: 'open',
    export: 'excluded',
    note: 'Raw provider payloads not keyed to a member; may contain payer details. Raw provider JSON is never exported.',
  },
  SelfieVerificationSession: { deletion: 'schema_cascade', export: 'included', note: 'Export: status/timestamps; token and selfie URL excluded.' },
  IdAgeCheckSession: { deletion: 'schema_cascade', export: 'included', note: 'Export: status/ageVerified/faceMatch/timestamps; token and provider id excluded.' },
  FaceCheckAttempt: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Existing export (agents.sentinel); liveness internals are not selected.',
  },
  AgentSuggestion: { deletion: 'schema_cascade', export: 'included', note: 'Existing export (agents.concierge).' },
  AgentFeedback: { deletion: 'schema_cascade', export: 'included', note: 'Existing export (agents.concierge).' },
  RiskDecision: { deletion: 'schema_cascade', export: 'included', note: 'Existing export (agents.sentinel).' },
  ChemistryPhoto: { deletion: 'schema_cascade', export: 'included', note: 'Export: status/timestamps; storage key excluded.' },
  ChemistryScanSession: { deletion: 'schema_cascade', export: 'open', note: 'Token plus scan metadata; export not decided.' },
  VerificationStatus: { deletion: 'schema_cascade', export: 'included', note: 'Export: provider/status/updatedAt; reference and redacted URL excluded.' },
  PhoneVerification: { deletion: 'schema_cascade', export: 'included', note: 'Export: phone/status/lineType/verifiedAt; Twilio SIDs excluded.' },
  CredentialClaim: { deletion: 'schema_cascade', export: 'included', note: 'Export excludes verificationTokenHash and meta.' },
  ConciergeSnapshot: {
    deletion: 'explicit',
    export: 'included',
    note: 'No FK; keyed by email (case-insensitive). Export excludes `data` (calendar entries name the partner).',
  },
  AdminVerification: { deletion: 'open', export: 'excluded', note: 'FK is SetNull, so the row survives. Staff notes are internal.' },
  AdminDispute: { deletion: 'open', export: 'excluded', note: 'FKs are SetNull. Involves another member; internal.' },
  AdminAiFlag: { deletion: 'open', export: 'excluded', note: 'objectId may reference the member without an FK; internal.' },
  AdminAudit: { deletion: 'open', export: 'excluded', note: 'Staff audit trail; awaiting product decision.' },
  ConciergeAction: {
    deletion: 'explicit',
    export: 'open',
    note: 'Member-typed actions (targetId = user id) are deleted; match-typed actions stay with the open Match decision.',
  },
  ModerationCase: {
    deletion: 'open',
    export: 'excluded',
    note: 'Subject FK cascades but reporter FK is SetNull and the case links a Report. Moderation cases are internal.',
  },
  ModerationCaseEvent: { deletion: 'open', export: 'excluded', note: 'Follows ModerationCase; internal.' },
  DomainEvent: { deletion: 'open', export: 'open', note: 'Payloads may carry member ids; awaiting product decision.' },
  RegionLaunchConfig: { deletion: 'no_member_data', export: 'no_member_data', note: 'Region configuration.' },
  InviteCampaign: { deletion: 'no_member_data', export: 'no_member_data', note: 'Campaign definitions.' },
  Invite: {
    deletion: 'open',
    export: 'included',
    note: 'Referrer FK is SetNull. Export: invites the member issued, counts/dates only; token hash and invitee email/phone excluded.',
  },
  CreditLedger: { deletion: 'schema_cascade', export: 'included', note: 'Export: type/months/createdAt; metadata excluded.' },
  Referral: { deletion: 'schema_cascade', export: 'included', note: 'Export: member role/status/dates; the other member\'s id excluded.' },
  Experiment: {
    deletion: 'no_member_data',
    export: 'included',
    note: 'Definitions only; the export reads the key of experiments the member is assigned to.',
  },
  ExperimentAssignment: { deletion: 'schema_cascade', export: 'included', note: 'Export: key/variant/assignedAt.' },
  ExperimentExposure: { deletion: 'schema_cascade', export: 'open', note: 'Analytics; export not decided.' },
  ExperimentOutcome: { deletion: 'schema_cascade', export: 'open', note: 'Analytics; export not decided.' },
  UserActivityDay: { deletion: 'schema_cascade', export: 'included', note: 'Export: days.' },
  ReferralConfig: { deletion: 'no_member_data', export: 'no_member_data', note: 'Region configuration.' },
  PilotKpiDaily: { deletion: 'no_member_data', export: 'no_member_data', note: 'Aggregate metrics.' },
  WaitlistEntry: {
    deletion: 'explicit',
    export: 'included',
    note: 'No FK; deleted by email (case-insensitive) via suppressEmailForDeletion. Export excludes emailKey/phoneKey.',
  },
  RcfaAssessmentSession: {
    deletion: 'open',
    export: 'included',
    note: 'schema.prisma declares no onDelete (migration SQL says CASCADE; a schema push would create RESTRICT). Export: form/status/dates; seed and timings excluded.',
  },
  RcfaAssessmentResponse: {
    deletion: 'open',
    export: 'included',
    note: 'Follows RcfaAssessmentSession. Export: item id, item text and the member\'s response; response time excluded.',
  },
  RcfaAssessmentResult: {
    deletion: 'open',
    export: 'included',
    note: 'Follows RcfaAssessmentSession. Export: only the member-facing summary (toClientResultSummary).',
  },
  RcfaCompatibilityCache: { deletion: 'explicit', export: 'excluded', note: 'No FK; pair data involving another member.' },
  AccountDeletionRequest: {
    deletion: 'retained',
    export: 'included',
    note: 'No FK; kept as the deletion record with the deleted-identity hash. Export: status/reason/dates.',
  },
  AccountDataExportJob: {
    deletion: 'retained',
    export: 'excluded',
    note: 'No FK; marked expired with its payload pruned on deletion. It is the export itself and holds the download token.',
  },
  EmailPreference: {
    deletion: 'retained',
    export: 'included',
    note: 'Keyed by an HMAC of the email; kept as the suppression record. Existing export key communicationPreferences.',
  },
  RetentionJobRun: { deletion: 'no_member_data', export: 'no_member_data', note: 'Job run counts only.' },
  ProfilePhotoUpload: {
    deletion: 'explicit',
    export: 'excluded',
    note: 'Deleted after storage purge in the deletion transaction. Storage keys are internal.',
  },
  NativeAuthGrant: {
    deletion: 'schema_cascade',
    export: 'excluded',
    note: 'Two-minute iPhone sign-in grant; only the code hash and PKCE challenge are stored (secret).',
  },
  NativeSession: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Export key nativeSessions: id and created/expiry/revocation times.',
  },
  NativeRefreshToken: {
    deletion: 'schema_cascade',
    export: 'excluded',
    note: 'Cascades with its NativeSession. Refresh token hashes are credentials.',
  },
  MemberBlock: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Export key memberBlocks: blocks the member made only; blocks by other members are excluded.',
  },
  MobileDevice: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Export key mobileDevices: id/environment/enabled/updatedAt; the APNs token is excluded.',
  },
  NotificationPreference: { deletion: 'schema_cascade', export: 'included', note: 'Export key notificationPreferences.' },
  MobileEvent: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Export key mobileEvents: id/kind/matchId/createdAt; the dedupe key is excluded.',
  },
  MobileDelivery: {
    deletion: 'schema_cascade',
    export: 'included',
    note: 'Cascades with its event or device. Export key mobileDeliveries: status/attempts/deliveredAt/lastErrorCode.',
  },
  MatchReadState: { deletion: 'schema_cascade', export: 'included', note: 'Export key matchReadStates.' },
};
