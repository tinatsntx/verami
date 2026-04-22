import { describe, expect, it } from 'vitest';

import {
  buildJourneyExperimentExposureId,
  buildJourneyExperimentHint,
  getJourneyExperimentContext,
} from './journeyExperiments';

describe('journeyExperiments', () => {
  it('returns the keyed member-safe experiment context', () => {
    const experiments = {
      warmIntroGuidance: {
        key: 'warm_intro_guidance_v1' as const,
        variant: 'affirming_bridge',
        copyFamily: 'affirming',
      },
      conversationReengagement: {
        key: 'conversation_reengagement_v1' as const,
        variant: 'gentle_reconnect',
        copyFamily: 'gentle',
      },
      proposalAssist: {
        key: 'proposal_assist_v1' as const,
        variant: 'specific_proposal',
        copyFamily: 'specific',
      },
    };

    expect(getJourneyExperimentContext(experiments, 'warm_intro_guidance_v1')).toEqual(
      experiments.warmIntroGuidance,
    );
    expect(getJourneyExperimentContext(experiments, 'conversation_reengagement_v1')).toEqual(
      experiments.conversationReengagement,
    );
    expect(getJourneyExperimentContext(experiments, 'proposal_assist_v1')).toEqual(
      experiments.proposalAssist,
    );
  });

  it('maps copy families to member-safe hint text', () => {
    expect(
      buildJourneyExperimentHint({
        key: 'warm_intro_guidance_v1',
        variant: 'direct_open',
        copyFamily: 'direct',
      }),
    ).toEqual({
      badge: 'Direct opener framing',
      note: 'This version leans toward one clear first move instead of extra warm-up language.',
    });

    expect(
      buildJourneyExperimentHint({
        key: 'conversation_reengagement_v1',
        variant: 'plan_forward',
        copyFamily: 'plan_forward',
      }),
    ).toEqual({
      badge: 'Plan-forward framing',
      note: 'This version emphasizes a concrete next step if the conversation already has enough momentum.',
    });

    expect(
      buildJourneyExperimentHint({
        key: 'proposal_assist_v1',
        variant: 'light_bridge',
        copyFamily: 'light',
      }),
    ).toEqual({
      badge: 'Light-bridge proposal framing',
      note: 'This version keeps the ask low-pressure before it turns into a specific plan.',
    });
  });

  it('builds stable exposure ids by key, surface, and match', () => {
    expect(
      buildJourneyExperimentExposureId({
        matchId: 'match-42',
        key: 'proposal_assist_v1',
        surface: 'dashboard_messages_plan_readiness',
      }),
    ).toBe('proposal_assist_v1:dashboard_messages_plan_readiness:match-42');
  });
});
