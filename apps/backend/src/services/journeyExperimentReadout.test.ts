import { describe, expect, it } from 'vitest';

import { summarizeJourneyExperimentReadout } from './journeyExperimentReadout';

const now = new Date('2026-04-21T12:00:00.000Z');

describe('journeyExperimentReadout', () => {
  it('aggregates assignment, exposure, and outcome counts across shipped journey experiments', () => {
    const readout = summarizeJourneyExperimentReadout({
      now,
      featureEnabled: true,
      experiments: [
        {
          id: 'experiment-warm',
          key: 'warm_intro_guidance_v1',
          active: true,
          startAt: '2026-04-01T00:00:00.000Z',
          endAt: null,
        },
        {
          id: 'experiment-queue',
          key: 'concierge_queue_strategy_v1',
          active: true,
          startAt: '2026-04-01T00:00:00.000Z',
          endAt: null,
        },
      ],
      assignments: [
        { experimentId: 'experiment-warm', variant: 'control', _count: { _all: 4 } },
        { experimentId: 'experiment-warm', variant: 'affirming_bridge', _count: { _all: 6 } },
        {
          experimentId: 'experiment-queue',
          variant: 'follow_through_priority',
          _count: { _all: 3 },
        },
      ],
      exposures: [
        { experimentId: 'experiment-warm', variant: 'control', _count: { _all: 2 } },
        { experimentId: 'experiment-warm', variant: 'affirming_bridge', _count: { _all: 5 } },
        {
          experimentId: 'experiment-queue',
          variant: 'follow_through_priority',
          _count: { _all: 3 },
        },
      ],
      outcomes: [
        {
          experimentId: 'experiment-warm',
          variant: 'affirming_bridge',
          type: 'intro_guidance.chat_started',
          _count: { _all: 2 },
        },
        {
          experimentId: 'experiment-queue',
          variant: 'follow_through_priority',
          type: 'concierge_queue_strategy.action_saved',
          _count: { _all: 1 },
        },
      ],
      latestExposures: [
        {
          experimentId: 'experiment-warm',
          variant: 'affirming_bridge',
          surface: 'intro_guidance.exposed:dashboard_matches_warm_intro:match-should-not-surface',
          createdAt: '2026-04-21T11:00:00.000Z',
        },
      ],
      latestOutcomes: [
        {
          experimentId: 'experiment-warm',
          variant: 'affirming_bridge',
          type: 'intro_guidance.chat_started',
          createdAt: '2026-04-21T11:30:00.000Z',
        },
      ],
    });

    const warmIntro = readout.items.find((item) => item.key === 'warm_intro_guidance_v1');
    const queueStrategy = readout.items.find((item) => item.key === 'concierge_queue_strategy_v1');

    expect(readout.featureEnabled).toBe(true);
    expect(readout.totals).toEqual({
      experiments: 5,
      active: 2,
      assignments: 13,
      exposures: 10,
      outcomes: 3,
    });
    expect(warmIntro).toEqual(
      expect.objectContaining({
        active: true,
        memberVisible: true,
        totals: { assignments: 10, exposures: 7, outcomes: 2 },
        latestExposure: {
          variant: 'affirming_bridge',
          surface: 'dashboard_matches_warm_intro',
          createdAt: '2026-04-21T11:00:00.000Z',
        },
        latestOutcome: {
          variant: 'affirming_bridge',
          type: 'intro_guidance.chat_started',
          createdAt: '2026-04-21T11:30:00.000Z',
        },
      }),
    );
    expect(queueStrategy).toEqual(
      expect.objectContaining({
        active: true,
        memberVisible: false,
        totals: { assignments: 3, exposures: 3, outcomes: 1 },
      }),
    );
    expect(JSON.stringify(readout)).not.toMatch(
      /match-should-not-surface|meta|userId|embedding|vector/i,
    );
  });

  it('returns safe zero states when experiments are missing or inactive', () => {
    const readout = summarizeJourneyExperimentReadout({
      now,
      featureEnabled: false,
      experiments: [
        {
          id: 'experiment-proposal',
          key: 'proposal_assist_v1',
          active: true,
          startAt: '2026-04-01T00:00:00.000Z',
          endAt: null,
        },
        {
          id: 'experiment-chemistry',
          key: 'chemistry_rerank_v1',
          active: true,
          startAt: '2026-05-01T00:00:00.000Z',
          endAt: null,
        },
      ],
      assignments: [],
      exposures: [],
      outcomes: [],
      latestExposures: [],
      latestOutcomes: [],
    });

    expect(readout.featureEnabled).toBe(false);
    expect(readout.totals.active).toBe(0);
    expect(readout.items.every((item) => item.active === false)).toBe(true);
    expect(readout.items.find((item) => item.key === 'proposal_assist_v1')).toEqual(
      expect.objectContaining({
        experiment: expect.objectContaining({ key: 'proposal_assist_v1' }),
        totals: { assignments: 0, exposures: 0, outcomes: 0 },
      }),
    );
    expect(
      readout.items.find((item) => item.key === 'warm_intro_guidance_v1')?.experiment,
    ).toBeNull();
  });

  it('ignores malformed variants, unknown outcomes, and invalid timestamps safely', () => {
    const readout = summarizeJourneyExperimentReadout({
      now,
      featureEnabled: true,
      experiments: [
        {
          id: 'experiment-conversation',
          key: 'conversation_reengagement_v1',
          active: true,
          startAt: null,
          endAt: null,
        },
      ],
      assignments: [
        {
          experimentId: 'experiment-conversation',
          variant: 'unknown_variant',
          _count: { _all: 99 },
        },
        { experimentId: 'experiment-conversation', variant: null, _count: { _all: 99 } },
      ],
      exposures: [
        {
          experimentId: 'experiment-conversation',
          variant: 'gentle_reconnect',
          _count: { _all: -5 },
        },
      ],
      outcomes: [
        {
          experimentId: 'experiment-conversation',
          variant: 'gentle_reconnect',
          type: 'unknown.outcome',
          _count: { _all: 7 },
        },
      ],
      latestExposures: [
        {
          experimentId: 'experiment-conversation',
          variant: 'gentle_reconnect',
          surface: 'conversation_reengagement.exposed:dashboard_messages_conversation_momentum',
          createdAt: 'not-a-date',
        },
      ],
      latestOutcomes: [
        {
          experimentId: 'experiment-conversation',
          variant: 'gentle_reconnect',
          type: 'unknown.outcome',
          createdAt: '2026-04-21T11:30:00.000Z',
        },
      ],
    });

    const conversation = readout.items.find((item) => item.key === 'conversation_reengagement_v1');

    expect(conversation?.active).toBe(true);
    expect(conversation?.totals).toEqual({ assignments: 0, exposures: 0, outcomes: 0 });
    expect(conversation?.latestExposure).toBeNull();
    expect(conversation?.latestOutcome).toBeNull();
  });
});
