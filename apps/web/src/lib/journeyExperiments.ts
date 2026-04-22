import type {
  DashboardJourneyExperimentContext,
  DashboardJourneyExperimentKey,
  DashboardMatchExperiments,
} from '../api/dashboard';

export type JourneyExperimentHint = {
  badge: string;
  note: string;
};

export function getJourneyExperimentContext(
  experiments: DashboardMatchExperiments | null | undefined,
  key: DashboardJourneyExperimentKey,
): DashboardJourneyExperimentContext | null {
  if (!experiments) {
    return null;
  }
  if (key === 'warm_intro_guidance_v1') {
    return experiments.warmIntroGuidance;
  }
  if (key === 'conversation_reengagement_v1') {
    return experiments.conversationReengagement;
  }
  return experiments.proposalAssist;
}

export function buildJourneyExperimentExposureId(params: {
  matchId: string;
  key: DashboardJourneyExperimentKey;
  surface: string;
}): string {
  return `${params.key}:${params.surface}:${params.matchId}`;
}

export function buildJourneyExperimentHint(
  context: DashboardJourneyExperimentContext | null | undefined,
): JourneyExperimentHint | null {
  if (!context) {
    return null;
  }

  if (context.key === 'warm_intro_guidance_v1') {
    if (context.copyFamily === 'affirming') {
      return {
        badge: 'Confidence-first framing',
        note: 'This version keeps the opener grounded in what already feels easy and mutual.',
      };
    }
    if (context.copyFamily === 'direct') {
      return {
        badge: 'Direct opener framing',
        note: 'This version leans toward one clear first move instead of extra warm-up language.',
      };
    }
    return {
      badge: 'Balanced intro framing',
      note: 'This version keeps the intro warm, specific, and low-pressure.',
    };
  }

  if (context.key === 'conversation_reengagement_v1') {
    if (context.copyFamily === 'gentle') {
      return {
        badge: 'Gentle reconnect framing',
        note: 'This version favors a softer re-entry when the thread is cooling but not closed.',
      };
    }
    if (context.copyFamily === 'plan_forward') {
      return {
        badge: 'Plan-forward framing',
        note: 'This version emphasizes a concrete next step if the conversation already has enough momentum.',
      };
    }
    return {
      badge: 'Balanced momentum framing',
      note: 'This version balances reconnection with a realistic path toward planning.',
    };
  }

  if (context.copyFamily === 'light') {
    return {
      badge: 'Light-bridge proposal framing',
      note: 'This version keeps the ask low-pressure before it turns into a specific plan.',
    };
  }
  if (context.copyFamily === 'specific') {
    return {
      badge: 'Specific proposal framing',
      note: 'This version nudges toward one clear time-and-place proposal when readiness is already strong.',
    };
  }
  return {
    badge: 'Balanced proposal framing',
    note: 'This version balances confidence with room for both members to slow the pace if needed.',
  };
}
