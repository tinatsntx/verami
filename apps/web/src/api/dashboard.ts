import { readErrorEnvelope } from './errorEnvelope';
import {
  deleteMemberJSON,
  getJSON,
  getMemberJSON,
  HttpError,
  MEMBER_API,
  patchMemberJSON,
  postJSON,
  postMemberFormData,
  postMemberJSON,
} from './http';

export type DashboardSummary = {
  ok: true;
  user: {
    id: string;
    name: string;
    email: string | null;
  };
  launchGate: {
    mode: string | null;
    checkedAt: string | null;
  };
  intake: {
    status: 'not_started' | 'in_progress' | 'submitted';
    lastUpdatedAt: string | null;
  };
  nextBestActions: DashboardNextBestAction[];
  profileReadinessPercent: number;
  relationshipProfile: {
    band: 'FOUNDATION' | 'GROWING' | 'HIGH_SIGNAL';
    overallScore: number;
    trustScore: number;
    outcomeScore: number;
    explicitSignals: {
      relationshipIntent: string | null;
      valuesCount: number;
      interestsCount: number;
      dealbreakerCount: number;
      politicsConsent: boolean;
    };
    verification: {
      phoneVerified: boolean;
      selfieApproved: boolean;
      faceCheckPassed: boolean;
    };
    chemistry: {
      status: string;
      hasInsights: boolean;
      tagCount: number;
    };
    rcfa: {
      status: string;
      interpretability: 'INTERPRETABLE' | 'CAUTION' | 'NOT_INTERPRETABLE' | null;
      dataQualityScore: number | null;
      highlights: string[];
    };
    behavior: {
      activeDays30: number;
      chatsOpened30: number;
      messagesSent30: number;
      successfulDates90: number;
      noShowOrFailedDates90: number;
      reportsAgainst90: number;
      outcomeScore: number;
    };
    summaryBullets: string[];
  };
  profile: {
    snapshotSummary: {
      relationshipIntent: string | null;
      ageRange: { min: number | null; max: number | null } | null;
      distanceKm: number | null;
      values: string[];
      interests: string[];
      dealbreakers: string[];
      politicsConsent: boolean;
      politics: {
        leaning: string;
        importance: string;
        openness: string;
      } | null;
    };
    photos: string[];
    photoCount: number;
    photoLimit: number;
  };
  verification: {
    phoneVerified: boolean;
    phoneVerifiedAt: string | null;
    selfieStatus: string;
    selfieReviewReason: string | null;
    faceCheck?: {
      enabled: boolean;
      mode: 'off' | 'optional' | 'required_for_matching' | 'required_for_messaging';
      status: 'not_started' | 'pending' | 'passed' | 'failed' | 'needs_retry';
      lastReason: string | null;
      passedAt: string | null;
      duplicateRiskScore: number | null;
      latestAttemptId: string | null;
      nextAction: 'start' | 'retry' | 'wait' | 'complete';
    };
  };
  chemistry?: {
    enabled: boolean;
    status: 'off' | 'pending' | 'ready' | 'error';
    updatedAt: string | null;
    photoCount: number;
    maxPhotos: number;
    consentAt: string | null;
    hasInsights: boolean;
  };
  membership: {
    status: string;
    tier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
    membershipSource: 'PAYPAL' | 'FOUNDING' | 'REFERRAL' | null;
    membershipActiveUntil: string | null;
    paypalSubscriptionId: string | null;
  };
  dateStakes: {
    pendingCount: number;
    activeCount: number;
  };
  counts: {
    unreadMessages: number;
    newMatches: number;
  };
  messages: {
    concierge: {
      threadId: string;
      lastMessage: {
        role: string;
        text: string;
        createdAt: string;
      } | null;
    } | null;
    matches: Array<{
      matchId: string;
      partnerId: string;
      partnerName: string;
      status: string;
      createdAt: string;
      chatOpenedAt?: string | null;
      closesAt: string | null;
      introWindowClosed: boolean;
      unread: boolean;
      messageCount?: number;
      viewerMessageCount?: number;
      otherMemberMessageCount?: number;
      dateStake?: DashboardMatchProfile['dateStake'];
      plan?: DashboardMatchPlan | null;
      warmIntro?: DashboardWarmIntroPacket | null;
      chemistryRerank?: DashboardChemistryRerankSummary | null;
      experiments?: DashboardMatchExperiments;
      lastMessage: {
        id: string;
        text: string;
        createdAt: string;
        isYou?: boolean;
      } | null;
    }>;
  };
  operatingMetrics: {
    personal: {
      userId: string;
      activeDays30: number;
      chatsOpened30: number;
      messagesSent30: number;
      successfulDates90: number;
      noShowOrFailedDates90: number;
      reportsAgainst90: number;
      outcomeScore: number;
    };
    system: {
      windowDays: number;
      verifiedActiveUsers: number;
      chatsOpened: number;
      matchesWithFirstMessage: number;
      successfulDates: number;
      positiveFeedbackCount: number;
      hardNoFeedbackCount: number;
      successfulDatesPer100VerifiedActiveUsers: number | null;
    };
  };
  agentFlags?: {
    concierge: {
      mode: 'off' | 'discovery' | 'inbox' | 'post_match' | 'all';
      enabled: boolean;
      maxSuggestions: number;
      requireTapToSend: boolean;
      copyVariantsVersion: string;
    };
    sentinel: {
      faceCheckMode: 'off' | 'optional' | 'required_for_matching' | 'required_for_messaging';
      faceCheckThresholdsVersion: string;
      riskEngineMode: 'off' | 'observe' | 'enforce';
      riskCooldownSecondsDefault: number;
      linkInterstitialAllowlistVersion: string;
    };
  };
  matchDrop: {
    generatedAt: string;
    nextDropAt: string;
    tier: string;
  } | null;
};

export type DashboardJourneyExperimentKey =
  | 'warm_intro_guidance_v1'
  | 'conversation_reengagement_v1'
  | 'proposal_assist_v1';

export type DashboardJourneyExperimentContext = {
  key: DashboardJourneyExperimentKey;
  variant: string;
  copyFamily: string;
};

export type DashboardMatchExperiments = {
  warmIntroGuidance: DashboardJourneyExperimentContext | null;
  conversationReengagement: DashboardJourneyExperimentContext | null;
  proposalAssist: DashboardJourneyExperimentContext | null;
};

export type DashboardChemistryRerankSummary = {
  eligible: boolean;
  applied: boolean;
  state: 'inactive' | 'eligible' | 'applied';
  reason:
    | 'feature_disabled'
    | 'control'
    | 'not_available'
    | 'low_signal'
    | 'outside_window'
    | 'applied';
  confidenceBucket: 'medium' | 'high' | null;
  boostBand: 'none' | 'small' | 'medium';
};

export type DashboardNextBestAction = {
  key: string;
  category: 'matching' | 'verification' | 'profile' | 'assessment' | 'planning' | 'membership';
  title: string;
  detail: string;
  ctaLabel: string;
  ctaPath: string;
  conciergeMode: 'coach' | 'comms' | 'planner' | 'profile';
  conciergePrompt: string;
  priority: number;
};

export type DashboardProfile = {
  displayName: string;
  email: string | null;
  pronouns: string | null;
  city: string | null;
  state: string | null;
  headline: string | null;
  lookingFor: string | null;
  bio: string | null;
  photos: string[];
  photoIds: string[];
  photoLimit: number;
  snapshotSummary: DashboardSummary['profile']['snapshotSummary'];
};

export type DashboardMatchPlanFeedback = {
  id: string;
  submittedAt: string;
  followUpInterest: 'yes' | 'maybe' | 'no' | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

export type DashboardPlanResponseIntent =
  | 'confirm_interest'
  | 'need_different_time'
  | 'need_more_chat_first'
  | 'not_interested_in_this_plan'
  | 'ask_concierge_for_help';

export type DashboardPlanResponseState =
  | 'no_plan_response_needed'
  | 'awaiting_my_plan_response'
  | 'plan_response_ready'
  | 'needs_new_time'
  | 'not_ready_to_confirm'
  | 'reconfirming_plan'
  | 'plan_confirmed'
  | 'follow_up_after_plan'
  | 'conversation_closed';

export type DashboardPlanViewerResponse = {
  status: DashboardPlanResponseState;
  viewedAt: string | null;
  intent: DashboardPlanResponseIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
} | null;

export type DashboardPlanDayOfSignalKind =
  | 'still_on'
  | 'running_late'
  | 'need_new_time'
  | 'help_me'
  | 'report_no_show';

export type DashboardPlanDayOfState =
  | 'plan_upcoming'
  | 'day_of_check_in_needed'
  | 'all_set_for_plan'
  | 'running_late_or_change_requested'
  | 'needs_day_of_help'
  | 'possible_no_show_help_available'
  | 'post_plan_reflection_ready'
  | 'conversation_closed';

export type DashboardPlanDayOfViewerState = {
  status: DashboardPlanDayOfState;
  viewedAt: string | null;
  kind: DashboardPlanDayOfSignalKind | null;
  signaledAt: string | null;
  needsCheckIn: boolean;
  needsRecovery: boolean;
} | null;

export type DashboardOutcomeResolutionIntent =
  | 'happened_and_interested'
  | 'happened_not_sure'
  | 'happened_not_continuing'
  | 'did_not_happen_need_recovery'
  | 'did_not_happen_not_continuing'
  | 'need_concierge_help'
  | 'felt_unsafe';

export type DashboardOutcomeResolutionState =
  | 'no_outcome_resolution_needed'
  | 'awaiting_my_outcome_resolution'
  | 'outcome_resolution_ready'
  | 'plan_happened'
  | 'plan_did_not_happen'
  | 'needs_recovery'
  | 'interested_in_second_date'
  | 'not_sure_yet'
  | 'graceful_close'
  | 'safety_follow_up'
  | 'conversation_closed';

export type DashboardOutcomeResolutionViewerState = {
  status: DashboardOutcomeResolutionState;
  viewedAt: string | null;
  intent: DashboardOutcomeResolutionIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
} | null;

export type DashboardOutcomeAlignmentState =
  | 'no_alignment_needed'
  | 'awaiting_other_outcome'
  | 'mutual_second_date_ready'
  | 'mutual_not_sure'
  | 'one_sided_interest'
  | 'needs_concierge_follow_up'
  | 'graceful_close_ready'
  | 'safety_follow_up'
  | 'conversation_closed';

export type DashboardOutcomeAlignmentSummary = {
  status: DashboardOutcomeAlignmentState;
  title: string;
  summary: string;
  recommendedAction: string;
  canAskConciergeHelp: boolean;
  canDraftSecondDateMessage: boolean;
  canPause: boolean;
  canClose: boolean;
  showSafetyReminder: boolean;
};

export type DashboardNextStepIntent =
  | 'help_me_plan_second_date'
  | 'i_want_more_chat_first'
  | 'not_ready_yet'
  | 'help_me_close_kindly'
  | 'i_need_concierge_help';

export type DashboardNextStepState =
  | 'no_next_step_needed'
  | 'second_date_possible'
  | 'ready_for_second_date_proposal'
  | 'keep_it_light_for_now'
  | 'waiting_on_more_time'
  | 'graceful_close_recommended'
  | 'concierge_follow_up_available'
  | 'safety_follow_up_active'
  | 'conversation_closed';

export type DashboardNextStepViewerState = {
  viewedAt: string | null;
  intent: DashboardNextStepIntent | null;
  respondedAt: string | null;
  needsReview: boolean;
  canRespond: boolean;
  wantsSecondDateHelp: boolean;
  wantsMoreChatFirst: boolean;
  wantsToPause: boolean;
  wantsClosureHelp: boolean;
  wantsConciergeHelp: boolean;
} | null;

export type DashboardNextStepSummary = {
  status: DashboardNextStepState;
  title: string;
  summary: string;
  recommendedAction: string;
  showSafetyReminder: boolean;
} | null;

export type DashboardMatchPlan = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  updatedAt: string;
  isPast: boolean;
  currentUserFeedback: DashboardMatchPlanFeedback | null;
  viewerResponse: DashboardPlanViewerResponse;
  viewerDayOf: DashboardPlanDayOfViewerState;
  viewerOutcomeResolution: DashboardOutcomeResolutionViewerState;
  outcomeAlignment?: DashboardOutcomeAlignmentSummary | null;
  viewerNextStep: DashboardNextStepViewerState;
  nextStepAlignment: DashboardNextStepSummary;
};

export type DashboardWarmIntroLifecycleStatus =
  | 'intro_pending_view'
  | 'intro_response_needed'
  | 'intro_interested'
  | 'intro_need_help'
  | 'intro_not_now'
  | 'intro_pass'
  | 'intro_archived';

export type DashboardWarmIntroResponseIntent = 'interested' | 'need_help' | 'not_now' | 'pass';

export type DashboardWarmIntroViewerState = {
  lifecycleStatus: DashboardWarmIntroLifecycleStatus;
  viewedAt: string | null;
  responseIntent: DashboardWarmIntroResponseIntent | null;
  respondedAt: string | null;
};

export type DashboardWarmIntroResolutionStatus =
  | 'intro_pending_response'
  | 'intro_waiting_on_other_member'
  | 'intro_mutual_interest'
  | 'intro_help_requested'
  | 'opener_ready'
  | 'opener_sent_or_chat_started'
  | 'intro_passed'
  | 'intro_closed';

export type DashboardWarmIntroResolution = {
  status: DashboardWarmIntroResolutionStatus;
  waitingOn: 'viewer' | 'other_member' | 'none';
  otherMemberResponded: boolean;
  otherMemberViewedAt: string | null;
  otherMemberRespondedAt: string | null;
  mutualInterest: boolean;
  openerReady: boolean;
  openerSentOrChatStarted: boolean;
  viewerAskedForHelp: boolean;
  closedReason: 'archived' | 'not_now' | 'pass' | null;
  conversationStartedAt: string | null;
  lastMessageAt: string | null;
};

export type DashboardWarmIntroPacket = {
  id: string;
  status: 'draft' | 'ready' | 'superseded' | 'archived';
  audience: 'member_a' | 'member_b' | 'both';
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
  updatedAt: string;
  viewerState: DashboardWarmIntroViewerState;
  resolution: DashboardWarmIntroResolution;
};

export type DashboardMatchProfile = {
  matchId: string;
  partnerId: string;
  status: string;
  displayName: string;
  age: number | null;
  city: string | null;
  state: string | null;
  bio: string | null;
  photos: string[];
  verification?: {
    phoneVerified?: boolean;
    selfieVerified?: boolean;
  } | null;
  dateStake?: {
    id: string;
    status: string;
    amountCents: number;
    currency: string;
    graceWindowHours: number;
    ruleOutcome?: string | null;
    createdAt: string;
    updatedAt: string;
    authorizedAt?: string | null;
    releasedAt?: string | null;
    completedAt?: string | null;
  } | null;
  plan?: DashboardMatchPlan | null;
  warmIntro?: DashboardWarmIntroPacket | null;
  chemistryRerank?: DashboardChemistryRerankSummary | null;
  experiments?: DashboardMatchExperiments;
  snapshotSummary: DashboardSummary['profile']['snapshotSummary'];
};

type DashboardProfileResponse = {
  ok: true;
  profile: DashboardProfile;
};

type DashboardMatchProfileResponse = {
  ok: true;
  profile: DashboardMatchProfile;
};

type DashboardProfilePhotosResponse = {
  ok: true;
  photos: string[];
  photoIds: string[];
  limit: number;
  remaining: number;
  tier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
};

export type DashboardChemistryModules = {
  visualAttraction: boolean;
  styleTrendFit: boolean;
  premiumPolishCues: boolean;
  bodyPresentation: boolean;
};

export type DashboardChemistryPhoto = {
  id: string;
  url: string;
};

export type DashboardChemistryConsent = {
  enabled: boolean;
  version: 'v2';
  capturedAt: string;
  bodyConsentAt: string | null;
  modules: DashboardChemistryModules;
  selectedPhotoIds: string[];
};

export type DashboardChemistryState = {
  enabled: boolean;
  v2Enabled: boolean;
  status: 'off' | 'pending' | 'ready' | 'error';
  updatedAt: string | null;
  photoCount: number;
  maxPhotos: number;
  consentAt: string | null;
  hasInsights: boolean;
  consentVersion: 'v2' | null;
  modules: DashboardChemistryModules;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: DashboardChemistryPhoto[];
  insightsVersion: 'v2' | null;
  scan: {
    status: string;
    createdAt: string | null;
    expiresAt: string | null;
    uploadedCount: number;
    mobileDeepLink: string | null;
    mobileWebLink: string | null;
    sessionTtlMinutes: number;
  };
};

type DashboardChemistryResponse = {
  ok: true;
  chemistry: DashboardChemistryState;
};

type ConciergeThreadResponse = {
  ok: boolean;
  thread: {
    id: string;
    messages: Array<{
      id: string;
      role: 'user' | 'assistant' | string;
      text: string;
      createdAt: string;
    }>;
  };
};

export type GodModeTier = 'FREE_CORE' | 'FOUNDING' | 'MEMBER';

export type GodModeStatus = {
  ok: true;
  enabled: boolean;
  tier: GodModeTier | null;
};

export type GodModeSeedDemoMatchesResponse = {
  ok: true;
  seeded: true;
  matchCount: number;
  matches: Array<{
    matchId: string;
    partnerId: string;
    partnerName: string;
    messageCount: number;
  }>;
};

type ConciergeMessageResponse = {
  ok: boolean;
  assistantText: string;
  suggestions?: string[];
  threadMessage: {
    id: string;
    role: 'assistant' | string;
    text: string;
    createdAt: string;
  };
};

function normalizeStoredPhotoPath(pathValue: string): string {
  const trimmed = pathValue.trim();
  if (!trimmed.length) {
    return trimmed;
  }
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${MEMBER_API}${trimmed}`;
  }
  if (trimmed.startsWith('profile-photos/')) {
    const encodedPath = trimmed
      .replace(/^profile-photos\//, '')
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${MEMBER_API}/uploads/profile-photos/${encodedPath}`;
  }
  return `${MEMBER_API}/${trimmed.replace(/^\/+/, '')}`;
}

// Normalize URLs in place: filtering or sorting them alone would detach photo IDs from indices.
function normalizeProfilePhotos(profile: DashboardProfile): DashboardProfile {
  return {
    ...profile,
    photos: profile.photos.map(normalizeStoredPhotoPath),
    photoIds: profile.photoIds ?? [],
  };
}

function normalizeProfilePhotoResponse(
  response: DashboardProfilePhotosResponse,
): DashboardProfilePhotosResponse {
  return {
    ...response,
    photos: response.photos.map(normalizeStoredPhotoPath),
    photoIds: response.photoIds ?? [],
  };
}

export const PHOTO_SELECTION_STALE_MESSAGE = 'Your photos changed. Check and try again.';

export async function readStaleProfilePhotos(error: unknown): Promise<{
  photos: string[];
  photoIds: string[];
  limit?: number;
} | null> {
  if (!(error instanceof HttpError) || error.response.status !== 409) return null;
  const envelope = await readErrorEnvelope(error);
  if (envelope?.code !== 'PHOTO_SELECTION_STALE') return null;
  const details = envelope.details;
  if (
    !Array.isArray(details?.photos) ||
    !Array.isArray(details?.photoIds) ||
    details.photos.length !== details.photoIds.length ||
    !details.photos.every((photo) => typeof photo === 'string') ||
    !details.photoIds.every((id) => typeof id === 'string')
  ) return null;
  return {
    photos: details.photos.map(normalizeStoredPhotoPath),
    photoIds: details.photoIds,
    limit: typeof details.limit === 'number' ? details.limit : undefined,
  };
}

function shouldFallbackToPrimaryApi(error: unknown): boolean {
  if (!(error instanceof HttpError)) {
    return false;
  }
  return (
    error.response.status === 404 || error.response.status === 405 || error.response.status === 501
  );
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  return getMemberJSON<DashboardSummary>('/v1/me/dashboard');
}

export async function fetchGodModeStatus(): Promise<GodModeStatus> {
  return getMemberJSON<GodModeStatus>('/v1/me/god-mode');
}

export async function setGodModeTier(tier: GodModeTier): Promise<GodModeStatus> {
  return postMemberJSON<GodModeStatus>('/v1/me/god-mode/tier', { tier });
}

export async function seedGodModeDemoMatches(): Promise<GodModeSeedDemoMatchesResponse> {
  return postMemberJSON<GodModeSeedDemoMatchesResponse>('/v1/me/god-mode/seed-demo-matches', {});
}

export async function fetchDashboardProfile(): Promise<DashboardProfile> {
  const payload = await getMemberJSON<DashboardProfileResponse>('/v1/me/profile');
  return normalizeProfilePhotos(payload.profile);
}

export async function fetchDashboardMatchProfile(matchId: string): Promise<DashboardMatchProfile> {
  const payload = await getMemberJSON<DashboardMatchProfileResponse>(
    `/v1/me/matches/${encodeURIComponent(matchId)}/profile`,
  );
  return {
    ...payload.profile,
    photos: payload.profile.photos.map(normalizeStoredPhotoPath),
  };
}

export async function logDashboardWarmIntroViewed(matchId: string): Promise<{
  ok: true;
  warmIntro: DashboardWarmIntroPacket | null;
}> {
  return postMemberJSON(`/v1/me/matches/${encodeURIComponent(matchId)}/warm-intro-viewed`, {});
}

export async function logDashboardJourneyExperimentExposure(
  matchId: string,
  payload: {
    key: DashboardJourneyExperimentKey;
    surface:
      | 'dashboard_overview_warm_intro'
      | 'dashboard_matches_warm_intro'
      | 'dashboard_messages_warm_intro'
      | 'dashboard_overview_conversation_momentum'
      | 'dashboard_matches_conversation_momentum'
      | 'dashboard_messages_conversation_momentum'
      | 'dashboard_overview_plan_readiness'
      | 'dashboard_matches_plan_readiness'
      | 'dashboard_messages_plan_readiness';
  },
): Promise<{ ok: true }> {
  return postMemberJSON('/v1/me/experiments/exposure', {
    ...payload,
    matchId,
  });
}

export async function respondToDashboardWarmIntro(
  matchId: string,
  intent: DashboardWarmIntroResponseIntent,
): Promise<{
  ok: true;
  warmIntro: DashboardWarmIntroPacket | null;
}> {
  return postMemberJSON(`/v1/me/matches/${encodeURIComponent(matchId)}/warm-intro-response`, {
    intent,
  });
}

export async function patchDashboardProfile(payload: {
  displayName?: string;
  pronouns?: string | null;
  city?: string | null;
  state?: string | null;
  headline?: string | null;
  lookingFor?: string | null;
  bio?: string | null;
}): Promise<DashboardProfile> {
  const response = await patchMemberJSON<DashboardProfileResponse>('/v1/me/profile', payload);
  return normalizeProfilePhotos(response.profile);
}

export async function fetchDashboardProfilePhotos() {
  const response = await getMemberJSON<DashboardProfilePhotosResponse>('/v1/me/profile/photos');
  return normalizeProfilePhotoResponse(response);
}

export async function addDashboardProfilePhoto(url: string) {
  const response = await postMemberJSON<DashboardProfilePhotosResponse>('/v1/me/profile/photos', {
    url,
  });
  return normalizeProfilePhotoResponse(response);
}

export async function uploadDashboardProfilePhoto(file: File) {
  const formData = new FormData();
  formData.append('file', file);
  const response = await postMemberFormData<DashboardProfilePhotosResponse>(
    '/v1/me/profile/photos/upload',
    formData,
  );
  return normalizeProfilePhotoResponse(response);
}

export async function removeDashboardProfilePhoto(index: number, photoId: string) {
  if (!photoId) throw new Error('A photo ID is required to remove a photo.');
  const response = await deleteMemberJSON<DashboardProfilePhotosResponse>(
    `/v1/me/profile/photos/${encodeURIComponent(String(index))}`,
    { photoId },
  );
  return normalizeProfilePhotoResponse(response);
}

export async function fetchDashboardChemistry() {
  return getMemberJSON<DashboardChemistryResponse>('/v1/me/chemistry');
}

export async function createDashboardChemistryMobileSession(
  payload:
    | {
        selectedPhotoIds: string[];
        modules: DashboardChemistryModules;
        bodyPresentationConfirmed?: boolean;
      }
    | undefined,
) {
  return postMemberJSON<{
    ok: true;
    token: string;
    expiresAt: string;
    mobileDeepLink: string;
    mobileWebLink: string;
    sessionTtlMinutes: number;
    consent: DashboardChemistryConsent | null;
  }>('/v1/me/chemistry/mobile-session', payload ?? {});
}

export async function resetDashboardChemistry() {
  return deleteMemberJSON<{ ok: true; reset: true }>('/v1/me/chemistry');
}

export async function fetchConciergeThread(limit?: number) {
  const query = typeof limit === 'number' ? `?limit=${encodeURIComponent(String(limit))}` : '';
  const path = `/v1/concierge/thread${query}`;
  try {
    return await getMemberJSON<ConciergeThreadResponse>(path);
  } catch (error) {
    if (!shouldFallbackToPrimaryApi(error)) {
      throw error;
    }
    return getJSON<ConciergeThreadResponse>(path);
  }
}

export async function sendConciergeMessage(payload: {
  text: string;
  mode?: 'coach' | 'comms' | 'planner' | 'profile';
  context?: Record<string, unknown>;
  selectedActionKey?: string;
}) {
  const path = '/v1/concierge/message';
  try {
    return await postMemberJSON<ConciergeMessageResponse>(path, payload);
  } catch (error) {
    if (!shouldFallbackToPrimaryApi(error)) {
      throw error;
    }
    return postJSON<ConciergeMessageResponse>(path, payload);
  }
}

export async function confirmDashboardMatchPlan(
  matchId: string,
  payload: {
    activity: string;
    venue: string;
    startsAt: string;
  },
) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/plan`, payload);
}

export async function submitDashboardMatchPlanFeedback(
  matchId: string,
  payload: {
    followUpInterest: 'yes' | 'maybe' | 'no';
    connection: number;
    logistics: number;
    feltSafe: number;
    notes?: string | null;
  },
) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/plan-feedback`, payload);
}

export async function logDashboardPlanResponseViewed(matchId: string) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/plan-response-viewed`, {});
}

export async function logDashboardDateDayViewed(matchId: string) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/date-day-viewed`, {});
}

export async function logDashboardOutcomeResolutionViewed(matchId: string) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/outcome-resolution-viewed`, {});
}

export async function logDashboardNextStepViewed(matchId: string) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/next-step-viewed`, {});
}

export async function respondToDashboardPlan(matchId: string, intent: DashboardPlanResponseIntent) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/plan-response`, {
    intent,
  });
}

export async function signalDashboardMatchDateDay(
  matchId: string,
  kind: DashboardPlanDayOfSignalKind,
) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/date-day-signal`, {
    kind,
  });
}

export async function submitDashboardOutcomeResolution(
  matchId: string,
  intent: DashboardOutcomeResolutionIntent,
) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/outcome-resolution`, {
    intent,
  });
}

export async function submitDashboardNextStep(matchId: string, intent: DashboardNextStepIntent) {
  return postMemberJSON<{
    ok: true;
    plan: DashboardMatchPlan | null;
  }>(`/v1/me/matches/${encodeURIComponent(matchId)}/next-step`, {
    intent,
  });
}
