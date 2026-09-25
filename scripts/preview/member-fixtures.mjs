// Synthetic states for local visual review only. Never imported by the app build.
import { readFile } from 'node:fs/promises';

const now = '2026-09-22T15:00:00.000Z';
const steps = ['basics', 'location', 'preferences', 'dealbreakers', 'media', 'review', 'rcfa', 'chemistry'];
const memberStates = ['home', 'home-error', 'home-loading', 'matches', 'matches-error', 'introductions', 'verification', 'verification-error'];
const paths = {
  home: '/dashboard', 'home-error': '/dashboard', 'home-loading': '/dashboard',
  matches: '/dashboard/matches', 'matches-error': '/dashboard/matches',
  introductions: '/dashboard/matches?matchId=fictional-introduction',
  verification: '/dashboard/verification', 'verification-error': '/dashboard/verification',
  waitlist: '/waitlist', 'waitlist-error': '/waitlist', 'waitlist-texas': '/waitlist?state=TX',
  selfie: '/verify/selfie?token=synthetic-preview', 'selfie-invalid': '/verify/selfie?token=synthetic-expired',
  'id-check': '/verify/id-age-check?token=synthetic-preview', 'id-invalid': '/verify/id-age-check?token=synthetic-expired',
  'rcfa-error': '/intake/rcfa',
  'intake-submitted': '/intake/account',
};

export function configureMemberFixture(state) {
  const step = state.scenario.replace(/^intake-/, '');
  const target = state.scenario.startsWith('intake-') && steps.includes(step) ? `/intake/${step}` : paths[state.scenario];
  state.complete = memberStates.includes(state.scenario) || ['intake-submitted', 'intake-chemistry'].includes(state.scenario);
  state.rcfaAnswered = 0;
  state.introIntent = null;
  if (!target) return null;
  state.signedIn = !state.scenario.startsWith('waitlist');
  state.phoneVerified = state.signedIn;
  if (step === 'media') state.draft = { media: { photos: ['http://127.0.0.1:5173/api/__preview/photo.svg'] } };
  return target;
}

function identity(state) {
  return {
    phoneVerified: state.phoneVerified, phoneVerifiedAt: state.phoneVerified ? now : null,
    selfieStatus: 'not_started', selfieReviewReason: null,
    faceCheck: { enabled: true, mode: 'optional', status: 'not_started', lastReason: null, passedAt: null, latestAttemptId: null, nextAction: 'start' },
  };
}

function introduction(state) {
  return {
    id: 'fictional-design-example', status: 'ready', audience: 'both',
    headline: 'Fictional example · A shared love of slow Sundays.',
    whyThisCouldWork: ['In this example, both people value consistency and kindness.', 'Both prefer an easy first meeting in a public place.'],
    conversationStarter: 'What does your ideal Sunday look like?', goodNextStep: 'Start with one question. See where the conversation goes.',
    safetyNote: 'Keep first meetings in a public place.', updatedAt: now,
    viewerState: { lifecycleStatus: state.introIntent ? 'intro_interested' : 'intro_response_needed', viewedAt: now, responseIntent: state.introIntent, respondedAt: state.introIntent ? now : null },
    resolution: { status: state.introIntent ? 'intro_waiting_on_other_member' : 'intro_pending_response', waitingOn: state.introIntent ? 'other_member' : 'viewer', otherMemberResponded: false, otherMemberViewedAt: null, otherMemberRespondedAt: null, mutualInterest: false, openerReady: false, openerSentOrChatStarted: false, viewerAskedForHelp: false, closedReason: null, conversationStartedAt: null, lastMessageAt: null },
  };
}

function dashboard(state) {
  const emptyBehavior = { activeDays30: 0, chatsOpened30: 0, messagesSent30: 0, successfulDates90: 0, noShowOrFailedDates90: 0, reportsAgainst90: 0, outcomeScore: 0 };
  return {
    ok: true, user: { id: 'synthetic-review-only', name: 'Preview account', email: 'preview@example.com' },
    launchGate: { mode: 'IN_PILOT', checkedAt: now }, intake: { status: 'submitted', lastUpdatedAt: now },
    nextBestActions: [{ key: 'verify_selfie', category: 'verification', title: 'Finish your selfie check', detail: 'This fictional account has a selfie check left to complete.', ctaLabel: 'Open verification', ctaPath: '/dashboard/verification', conciergeMode: 'profile', conciergePrompt: null, priority: 1 }],
    profileReadinessPercent: 0,
    relationshipProfile: {
      band: 'FOUNDATION', overallScore: 0, trustScore: 0, outcomeScore: 0,
      explicitSignals: { relationshipIntent: null, valuesCount: 0, interestsCount: 0, dealbreakerCount: 0, politicsConsent: false },
      verification: { phoneVerified: state.phoneVerified, selfieApproved: false, faceCheckPassed: false },
      chemistry: { status: 'pending', hasInsights: false, tagCount: 0 },
      rcfa: { status: 'NOT_STARTED', interpretability: null, dataQualityScore: null, highlights: [] },
      behavior: emptyBehavior, summaryBullets: ['Fictional account for a local design review.'],
    },
    profile: { snapshotSummary: { relationshipIntent: null, ageRange: null, distanceKm: null, values: [], interests: [], dealbreakers: [], politicsConsent: false, politics: null }, photos: [], photoCount: 0, photoLimit: 9 },
    verification: identity(state), chemistry: { enabled: true, status: 'pending', updatedAt: null, photoCount: 0, maxPhotos: 3, consentAt: null, hasInsights: false },
    membership: { status: 'inactive', tier: 'FREE_CORE', membershipSource: null, membershipActiveUntil: null, paypalSubscriptionId: null },
    dateStakes: { pendingCount: 0, activeCount: 0 }, counts: { unreadMessages: 0, newMatches: 0 },
    messages: { concierge: null, matches: state.scenario === 'introductions' ? [{
      matchId: 'fictional-introduction', partnerId: 'fictional-example', partnerName: 'Fictional example',
      status: 'matched', createdAt: now, closesAt: null, introWindowClosed: false, unread: false,
      lastMessage: null, warmIntro: introduction(state), plan: null, dateStake: null,
    }] : [] }, matchDrop: null,
    operatingMetrics: { personal: { userId: 'synthetic-review-only', ...emptyBehavior }, system: { windowDays: 30, verifiedActiveUsers: 0, chatsOpened: 0, matchesWithFirstMessage: 0, successfulDates: 0, positiveFeedbackCount: 0, hardNoFeedbackCount: 0, successfulDatesPer100VerifiedActiveUsers: null } },
  };
}

// Read only participant-safe text. No scoring key, module name or item mapping is sent.
const participant = JSON.parse(await readFile(new URL('../../config/rcfa/rcfa_v1/participant_view.json', import.meta.url), 'utf8'));
const publicItems = participant.modules.flatMap(module => module.items).slice(0, 44).map(item => ({
  id: item.id, format: item.format, stem: item.stem, required: item.required ?? true,
  allowNotApplicable: item.allow_not_applicable ?? false,
  ...(Array.isArray(item.options) ? { options: item.options } : {}),
  ...(item.optionA ? { optionA: item.optionA, optionB: item.optionB } : {}),
  ...(item.format === 'likert5' ? { options: participant.option_sets.likert5 } : {}),
}));

export async function serveMemberFixture(req, res, state, json) {
  const p = new URL(req.url, 'http://127.0.0.1:5173').pathname;
  if (p === '/api/__preview/photo.svg') {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="560" viewBox="0 0 480 560"><rect width="480" height="560" fill="#e9ddf5"/><circle cx="240" cy="230" r="100" fill="#ffd8c2"/><text x="240" y="390" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#302033">Fictional photo</text><text x="240" y="430" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#302033">placeholder</text></svg>');
  } else if (p === '/v1/me/profile/photos') {
    json(res, { ok: true, photos: state.draft?.media?.photos ?? [], limit: 3 });
  } else if (p === '/v1/me/profile/photos/upload') {
    json(res, { message: 'Synthetic upload failure. The existing placeholder is preserved.' }, 503);
  } else if (p === '/v1/me/dashboard') {
    if (state.scenario === 'home-loading') await new Promise(resolve => setTimeout(resolve, 12_000));
    if (['home-error', 'verification-error', 'matches-error'].includes(state.scenario)) json(res, { message: 'Synthetic dashboard unavailable' }, 503);
    else json(res, dashboard(state));
  } else if (p === '/v1/me/god-mode') {
    json(res, { enabled: false, canSeed: false });
  } else if (p === '/v1/me/matches/fictional-introduction/profile') {
    json(res, { ok: true, profile: {
      matchId: 'fictional-introduction', partnerId: 'fictional-example', status: 'matched', displayName: 'Fictional example',
      age: null, city: null, state: null, bio: 'A fictional introduction for local design review. No real member.',
      photos: [], verification: { phoneVerified: false, selfieVerified: false }, warmIntro: introduction(state),
      snapshotSummary: dashboard(state).profile.snapshotSummary,
    } });
  } else if (p === '/v1/me/matches/fictional-introduction/warm-intro-viewed') {
    json(res, { ok: true, warmIntro: introduction(state) });
  } else if (p === '/v1/me/matches/fictional-introduction/warm-intro-response') {
    let payload = ''; for await (const chunk of req) { payload += chunk; if (payload.length > 10000) throw new Error('Fixture payload too large'); }
    const intent = JSON.parse(payload).intent;
    if (intent !== 'interested') json(res, { message: 'Only the interested response is simulated in this design preview.' }, 501);
    else { state.introIntent = intent; json(res, { ok: true, warmIntro: introduction(state) }); }
  } else if (p === '/api/identity/status' && state.scenario !== 'account' && !['login','save-error','draft-error'].includes(state.scenario)) {
    if (state.scenario === 'verification-error') json(res, { message: 'Synthetic verification unavailable' }, 503);
    else json(res, identity(state));
  } else if (p === '/v1/launch/waitlist') {
    await new Promise(resolve => setTimeout(resolve, 300));
    json(res, state.scenario === 'waitlist-error' ? { message: 'Synthetic waitlist unavailable' } : { ok: true, status: 'joined', mode: 'WAITLIST_ONLY', allowed: false }, state.scenario === 'waitlist-error' ? 503 : 200);
  } else if (/^\/api\/identity\/(selfie|id-age-check)\/session\/synthetic-/.test(p)) {
    json(res, { ok: !p.endsWith('expired') }, p.endsWith('expired') ? 410 : 200);
  } else if (p === '/v1/rcfa/start' || p === '/v1/rcfa/submit') {
    if (state.scenario === 'rcfa-error') json(res, { message: 'Synthetic assessment unavailable' }, 503);
    else {
      if (p.endsWith('/submit')) state.rcfaAnswered += 1;
      const answered = state.rcfaAnswered || 0;
      json(res, { ok: true, session: { sessionId: 'synthetic-layout-only', form: 'QUICK', status: 'IN_PROGRESS', item: publicItems[answered] ?? null, totalItems: publicItems.length, answered, recheckSuggested: false, completed: answered >= publicItems.length } });
    }
  } else if (p === '/v1/rcfa/status') {
    json(res, { ok: true, latest: { status: 'COMPLETED', completedAt: now }, session: null });
  } else if (p === '/v1/matches') {
    json(res, { ok: true, items: [], nextCursor: null });
  } else if (p === '/v1/verification/status') {
    json(res, { ok: true, phoneVerified: state.phoneVerified, selfieStatus: 'not_started', verificationLevel: 1, nextSteps: ['selfie'] });
  } else if (p === '/v1/me/chemistry') {
    json(res, { ok: true, chemistry: {
      enabled: true, v2Enabled: true, status: 'off', updatedAt: null, photoCount: 0, maxPhotos: 3,
      consentAt: null, hasInsights: false, consentVersion: null, selectedPhotoIds: [], bodyConsentAt: null,
        availablePhotos: [{ id: 'synthetic-photo', url: '/api/__preview/photo.svg' }], insightsVersion: null,
      modules: { visualAttraction: true, styleTrendFit: true, premiumPolishCues: true, bodyPresentation: false },
      scan: { status: 'not_started', createdAt: null, expiresAt: null, uploadedCount: 0, mobileDeepLink: null, mobileWebLink: null, sessionTtlMinutes: 15 },
    } });
  } else return false;
  return true;
}

export const memberReviewLinks = [
  ...steps.map(step => [`intake-${step}`, `Intake · ${step}`]),
  ['waitlist', 'Waitlist'], ['home', 'Member home · fictional account'], ['matches', 'Matches · honest empty state'], ['introductions', 'Introduction · fictional example'],
  ['verification', 'Verification · incomplete checks'], ['selfie', 'Selfie · camera unavailable'], ['id-check', 'ID check · fictional session'],
].map(([state, name]) => `<li><a href="http://127.0.0.1:5173/__fixture?state=${state}">${name}</a></li>`).join('');
