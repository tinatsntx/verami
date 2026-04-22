import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  resolveExperimentContextMock,
  experimentExposureFindFirstMock,
  experimentExposureCreateMock,
  experimentExposureFindManyMock,
  experimentOutcomeFindManyMock,
  experimentOutcomeCreateMock,
} = vi.hoisted(() => ({
  resolveExperimentContextMock: vi.fn(),
  experimentExposureFindFirstMock: vi.fn(),
  experimentExposureCreateMock: vi.fn(),
  experimentExposureFindManyMock: vi.fn(),
  experimentOutcomeFindManyMock: vi.fn(),
  experimentOutcomeCreateMock: vi.fn(),
}));

vi.mock('./experimentService', () => ({
  resolveExperimentContext: resolveExperimentContextMock,
}));

vi.mock('../db/prisma', () => ({
  prisma: {
    experimentExposure: {
      findFirst: experimentExposureFindFirstMock,
      findMany: experimentExposureFindManyMock,
      create: experimentExposureCreateMock,
    },
    experimentOutcome: {
      findMany: experimentOutcomeFindManyMock,
      create: experimentOutcomeCreateMock,
    },
  },
}));

import {
  loadJourneyExperimentActivitySummaries,
  recordJourneyExperimentExposure,
  recordJourneyExperimentOutcome,
  resolveMemberJourneyExperimentContexts,
} from './journeyExperimentService';

describe('journeyExperimentService', () => {
  beforeEach(() => {
    resolveExperimentContextMock.mockReset();
    experimentExposureFindFirstMock.mockReset();
    experimentExposureCreateMock.mockReset();
    experimentExposureFindManyMock.mockReset();
    experimentOutcomeFindManyMock.mockReset();
    experimentOutcomeCreateMock.mockReset();
  });

  it('returns member-safe contexts only for active member experiments', async () => {
    resolveExperimentContextMock
      .mockResolvedValueOnce({
        experimentId: 'exp-warm',
        key: 'warm_intro_guidance_v1',
        variant: 'affirming_bridge',
        reason: 'auto',
      })
      .mockResolvedValueOnce({
        experimentId: 'exp-conversation',
        key: 'conversation_reengagement_v1',
        variant: 'plan_forward',
        reason: 'auto',
      })
      .mockResolvedValueOnce({
        experimentId: null,
        key: 'proposal_assist_v1',
        variant: 'control',
        reason: 'inactive',
      });

    const contexts = await resolveMemberJourneyExperimentContexts('11111111-1111-1111-1111-111111111111');

    expect(contexts).toEqual({
      warmIntroGuidance: {
        key: 'warm_intro_guidance_v1',
        variant: 'affirming_bridge',
        copyFamily: 'affirming',
      },
      conversationReengagement: {
        key: 'conversation_reengagement_v1',
        variant: 'plan_forward',
        copyFamily: 'plan_forward',
      },
      proposalAssist: null,
    });
  });

  it('logs experiment exposures once per dedupe surface token', async () => {
    resolveExperimentContextMock.mockResolvedValue({
      experimentId: 'exp-warm',
      key: 'warm_intro_guidance_v1',
      variant: 'control',
      reason: 'auto',
    });
    experimentExposureFindFirstMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'existing-exposure' });

    await recordJourneyExperimentExposure({
      key: 'warm_intro_guidance_v1',
      userId: '11111111-1111-1111-1111-111111111111',
      surface: 'dashboard_matches_warm_intro',
      dedupeKey: 'match-1',
    });
    await recordJourneyExperimentExposure({
      key: 'warm_intro_guidance_v1',
      userId: '11111111-1111-1111-1111-111111111111',
      surface: 'dashboard_matches_warm_intro',
      dedupeKey: 'match-1',
    });

    expect(experimentExposureCreateMock).toHaveBeenCalledTimes(1);
    expect(experimentExposureCreateMock).toHaveBeenCalledWith({
      data: {
        experimentId: 'exp-warm',
        userId: '11111111-1111-1111-1111-111111111111',
        variant: 'control',
        surface: 'intro_guidance.exposed:dashboard_matches_warm_intro:match-1',
      },
    });
  });

  it('logs experiment outcomes once per dedupe key', async () => {
    resolveExperimentContextMock.mockResolvedValue({
      experimentId: 'exp-proposal',
      key: 'proposal_assist_v1',
      variant: 'light_bridge',
      reason: 'auto',
    });
    experimentOutcomeFindManyMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'existing-outcome', meta: { eventKey: 'plan-1:confirm_interest' } }]);

    await recordJourneyExperimentOutcome({
      key: 'proposal_assist_v1',
      userId: '11111111-1111-1111-1111-111111111111',
      type: 'proposal_assist.responded',
      dedupeKey: 'plan-1:confirm_interest',
      meta: { matchId: 'match-1', planId: 'plan-1', intent: 'confirm_interest' },
    });
    await recordJourneyExperimentOutcome({
      key: 'proposal_assist_v1',
      userId: '11111111-1111-1111-1111-111111111111',
      type: 'proposal_assist.responded',
      dedupeKey: 'plan-1:confirm_interest',
      meta: { matchId: 'match-1', planId: 'plan-1', intent: 'confirm_interest' },
    });

    expect(experimentOutcomeCreateMock).toHaveBeenCalledTimes(1);
    expect(experimentOutcomeCreateMock).toHaveBeenCalledWith({
      data: {
        experimentId: 'exp-proposal',
        userId: '11111111-1111-1111-1111-111111111111',
        variant: 'light_bridge',
        type: 'proposal_assist.responded',
        meta: {
          eventKey: 'plan-1:confirm_interest',
          intent: 'confirm_interest',
          matchId: 'match-1',
          planId: 'plan-1',
        },
      },
    });
  });

  it('builds operator summaries from latest exposure and outcome activity', async () => {
    resolveExperimentContextMock
      .mockResolvedValueOnce({
        experimentId: 'exp-warm',
        key: 'warm_intro_guidance_v1',
        variant: 'direct_open',
        reason: 'auto',
      })
      .mockResolvedValueOnce({
        experimentId: 'exp-proposal',
        key: 'proposal_assist_v1',
        variant: 'specific_proposal',
        reason: 'auto',
      });
    experimentExposureFindManyMock.mockResolvedValue([
      {
        experimentId: 'exp-warm',
        userId: '11111111-1111-1111-1111-111111111111',
        variant: 'direct_open',
        surface: 'intro_guidance.exposed:dashboard_matches_warm_intro:match-1',
        createdAt: new Date('2026-04-20T12:00:00.000Z'),
      },
    ]);
    experimentOutcomeFindManyMock.mockResolvedValue([
      {
        experimentId: 'exp-proposal',
        userId: '11111111-1111-1111-1111-111111111111',
        variant: 'specific_proposal',
        type: 'proposal_assist.plan_confirmed',
        createdAt: new Date('2026-04-20T13:00:00.000Z'),
      },
    ]);

    const summaries = await loadJourneyExperimentActivitySummaries({
      userIds: ['11111111-1111-1111-1111-111111111111'],
      keys: ['warm_intro_guidance_v1', 'proposal_assist_v1'],
    });

    expect(summaries.get('11111111-1111-1111-1111-111111111111')).toEqual([
      {
        key: 'warm_intro_guidance_v1',
        userId: '11111111-1111-1111-1111-111111111111',
        variant: 'direct_open',
        assignmentUnit: 'user',
        memberVisible: true,
        copyFamily: 'direct',
        latestExposureSurface: 'intro_guidance.exposed:dashboard_matches_warm_intro:match-1',
        latestExposureAt: '2026-04-20T12:00:00.000Z',
        latestOutcomeType: null,
        latestOutcomeAt: null,
      },
      {
        key: 'proposal_assist_v1',
        userId: '11111111-1111-1111-1111-111111111111',
        variant: 'specific_proposal',
        assignmentUnit: 'user',
        memberVisible: true,
        copyFamily: 'specific',
        latestExposureSurface: null,
        latestExposureAt: null,
        latestOutcomeType: 'proposal_assist.plan_confirmed',
        latestOutcomeAt: '2026-04-20T13:00:00.000Z',
      },
    ]);
  });
});
