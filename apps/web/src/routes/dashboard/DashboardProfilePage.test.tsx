import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpError } from '../../api/http';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardProfilePage } from './DashboardProfilePage';
import * as dashboardApi from '../../api/dashboard';

vi.mock('../../components/ConversationPrompts', () => ({
  ConversationPrompts: () => <div data-testid="conversation-prompts" />,
}));

vi.mock('../../components/ProfileStrengthCard', () => ({
  ProfileStrengthCard: () => <div data-testid="profile-strength-card" />,
}));

const fetchDashboardProfileMock = vi.spyOn(dashboardApi, 'fetchDashboardProfile');
const fetchDashboardSummaryMock = vi.spyOn(dashboardApi, 'fetchDashboardSummary');
const removePhotoMock = vi.spyOn(dashboardApi, 'removeDashboardProfilePhoto');
const fetchDashboardChemistryMock = vi.spyOn(dashboardApi, 'fetchDashboardChemistry');

function buildProfile(
  overrides: Partial<dashboardApi.DashboardProfile> = {},
): dashboardApi.DashboardProfile {
  return {
    displayName: 'Test User',
    email: 'test@example.com',
    pronouns: 'she/her',
    city: 'Dallas',
    state: 'TX',
    headline: 'Live music and weekend trips.',
    lookingFor: 'A long-term relationship.',
    bio: 'Playful, direct, and steady.',
    photos: [],
    photoIds: [],
    photoLimit: 9,
    snapshotSummary: {
      relationshipIntent: 'long_term',
      ageRange: { min: 30, max: 45 },
      distanceKm: 25,
      values: ['kindness'],
      interests: ['music'],
      dealbreakers: [],
      politicsConsent: false,
      politics: null,
    },
    ...overrides,
  };
}

function buildSummary(
  overrides: Partial<dashboardApi.DashboardSummary> = {},
): dashboardApi.DashboardSummary {
  return {
    ok: true,
    user: { id: 'user-1', name: 'Test User', email: 'test@example.com' },
    launchGate: { mode: null, checkedAt: null },
    intake: { status: 'submitted', lastUpdatedAt: null },
    nextBestActions: [],
    profileReadinessPercent: 78,
    relationshipProfile: {
      band: 'GROWING',
      overallScore: 64,
      trustScore: 52,
      outcomeScore: 40,
      explicitSignals: {
        relationshipIntent: 'long_term',
        valuesCount: 1,
        interestsCount: 1,
        dealbreakerCount: 0,
        politicsConsent: false,
      },
      verification: {
        phoneVerified: true,
        selfieApproved: true,
        faceCheckPassed: true,
      },
      chemistry: {
        status: 'off',
        hasInsights: false,
        tagCount: 0,
      },
      rcfa: {
        status: 'NOT_STARTED',
        interpretability: null,
        dataQualityScore: null,
        highlights: [],
      },
      behavior: {
        activeDays30: 3,
        chatsOpened30: 1,
        messagesSent30: 2,
        successfulDates90: 0,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 40,
      },
      summaryBullets: [
        'Verification and profile completion are the fastest ways to increase match quality.',
      ],
    },
    profile: {
      snapshotSummary: {
        relationshipIntent: 'long_term',
        ageRange: { min: 30, max: 45 },
        distanceKm: 25,
        values: ['kindness'],
        interests: ['music'],
        dealbreakers: [],
        politicsConsent: false,
        politics: null,
      },
      photos: [],
      photoCount: 0,
      photoLimit: 9,
    },
    verification: {
      phoneVerified: true,
      phoneVerifiedAt: new Date().toISOString(),
      selfieStatus: 'approved',
      selfieReviewReason: null,
    },
    chemistry: {
      enabled: true,
      status: 'off',
      updatedAt: null,
      photoCount: 0,
      maxPhotos: 12,
      consentAt: null,
      hasInsights: false,
    },
    membership: {
      status: 'active',
      tier: 'MEMBER',
      membershipSource: 'FOUNDING',
      membershipActiveUntil: null,
      paypalSubscriptionId: null,
    },
    dateStakes: {
      pendingCount: 0,
      activeCount: 0,
    },
    counts: {
      unreadMessages: 0,
      newMatches: 0,
    },
    messages: {
      concierge: null,
      matches: [],
    },
    operatingMetrics: {
      personal: {
        userId: 'user-1',
        activeDays30: 3,
        chatsOpened30: 1,
        messagesSent30: 2,
        successfulDates90: 0,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 40,
      },
      system: {
        windowDays: 28,
        verifiedActiveUsers: 10,
        chatsOpened: 7,
        matchesWithFirstMessage: 6,
        successfulDates: 2,
        positiveFeedbackCount: 1,
        hardNoFeedbackCount: 1,
        successfulDatesPer100VerifiedActiveUsers: 20,
      },
    },
    matchDrop: null,
    ...overrides,
  };
}

type ChemistryOverrides = Partial<dashboardApi.DashboardChemistryState> & {
  modules?: Partial<dashboardApi.DashboardChemistryModules>;
  scan?: Partial<dashboardApi.DashboardChemistryState['scan']>;
};

function buildChemistry(overrides: ChemistryOverrides = {}): dashboardApi.DashboardChemistryState {
  return {
    enabled: true,
    v2Enabled: true,
    status: 'off',
    updatedAt: null,
    photoCount: 2,
    maxPhotos: 12,
    consentAt: null,
    hasInsights: false,
    consentVersion: null,
    modules: {
      visualAttraction: true,
      styleTrendFit: true,
      premiumPolishCues: true,
      bodyPresentation: false,
      ...overrides.modules,
    },
    selectedPhotoIds: [],
    bodyConsentAt: null,
    availablePhotos: [],
    insightsVersion: null,
    scan: {
      status: 'not_started',
      createdAt: null,
      expiresAt: null,
      uploadedCount: 0,
      mobileDeepLink: null,
      mobileWebLink: null,
      sessionTtlMinutes: 20,
      ...overrides.scan,
    },
    ...overrides,
  };
}

describe('DashboardProfilePage', () => {
  beforeEach(() => {
    removePhotoMock.mockReset();
    fetchDashboardProfileMock.mockReset();
    fetchDashboardSummaryMock.mockReset();
    fetchDashboardChemistryMock.mockReset();

    fetchDashboardProfileMock.mockResolvedValue(buildProfile());
    fetchDashboardSummaryMock.mockResolvedValue(buildSummary());
  });

  it('filters deleted chemistry state down to current profile photos only', async () => {
    fetchDashboardChemistryMock.mockResolvedValue({
      ok: true,
      chemistry: buildChemistry({
        status: 'off',
        hasInsights: true,
        selectedPhotoIds: ['photo-1', 'photo-2'],
      }),
    });

    render(
      <MemoryRouter>
        <DashboardProfilePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Chemistry (optional)')).toBeInTheDocument();
    expect(screen.getByText('Member journey')).toBeInTheDocument();
    expect(screen.getByText('No profile photos')).toBeInTheDocument();
    expect(screen.getByText('Selected profile photos: 0')).toBeInTheDocument();
    expect(
      screen.getByText('Chemistry becomes available after you add profile photos above.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        'Chemistry insights are active and can softly rerank curated match drops when confidence is high enough.',
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Chemistry on phone' })).toBeDisabled();
  });

  it('sends the rendered ID and refreshes stale photos without retrying removal', async () => {
    fetchDashboardProfileMock.mockResolvedValue(buildProfile({
      photos: ['https://example.com/a.jpg', 'https://example.com/b.jpg'],
      photoIds: ['id-a', 'id-b'],
    }));
    fetchDashboardChemistryMock.mockResolvedValue({ ok: true, chemistry: buildChemistry() });
    removePhotoMock.mockRejectedValue(new HttpError(new Response(JSON.stringify({ error: {
      code: 'PHOTO_SELECTION_STALE', details: {
        photos: ['profile-photos/current.jpg'], photoIds: ['id-current'], limit: 3,
      },
    } }), { status: 409 })));
    render(<MemoryRouter><DashboardProfilePage /></MemoryRouter>);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Remove' }))[1]);
    expect(removePhotoMock).toHaveBeenCalledWith(1, 'id-b');
    expect(await screen.findByText('Your photos changed. Check and try again.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Profile 1' })).toHaveAttribute('src', expect.stringContaining('/uploads/profile-photos/current.jpg'));
    expect(screen.queryByRole('img', { name: 'Profile 2' })).not.toBeInTheDocument();
    expect(removePhotoMock).toHaveBeenCalledTimes(1);
    // Only a new, explicit click may delete the refreshed selection.
    removePhotoMock.mockResolvedValue({ ok: true, photos: [], photoIds: [], limit: 3, remaining: 3, tier: 'FREE_CORE' });
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(removePhotoMock).toHaveBeenLastCalledWith(0, 'id-current');
    expect(await screen.findByText('Photo removed.')).toBeInTheDocument();
  });

  it('disables removal for legacy photos without IDs', async () => {
    fetchDashboardProfileMock.mockResolvedValue(buildProfile({ photos: ['https://example.com/legacy.jpg'] }));
    fetchDashboardChemistryMock.mockResolvedValue({ ok: true, chemistry: buildChemistry() });
    render(<MemoryRouter><DashboardProfilePage /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeDisabled();
    expect(removePhotoMock).not.toHaveBeenCalled();
  });

});
