export const JOURNEY_EXPERIMENT_KEYS = [
  'warm_intro_guidance_v1',
  'conversation_reengagement_v1',
  'proposal_assist_v1',
  'chemistry_rerank_v1',
  'concierge_queue_strategy_v1',
] as const;

export type JourneyExperimentKey = (typeof JOURNEY_EXPERIMENT_KEYS)[number];

export type JourneyExperimentDefinition = {
  key: JourneyExperimentKey;
  assignmentUnit: 'user';
  memberVisible: boolean;
  exposureEvent: string;
  variants: readonly string[];
  copyFamilyByVariant: Record<string, string>;
  exposureSurfaces: readonly string[];
  outcomeTypes: readonly string[];
};

export const JOURNEY_EXPERIMENTS: Record<JourneyExperimentKey, JourneyExperimentDefinition> = {
  warm_intro_guidance_v1: {
    key: 'warm_intro_guidance_v1',
    assignmentUnit: 'user',
    memberVisible: true,
    exposureEvent: 'intro_guidance.exposed',
    variants: ['control', 'affirming_bridge', 'direct_open'] as const,
    copyFamilyByVariant: {
      control: 'balanced',
      affirming_bridge: 'affirming',
      direct_open: 'direct',
    },
    exposureSurfaces: [
      'dashboard_overview_warm_intro',
      'dashboard_matches_warm_intro',
      'dashboard_messages_warm_intro',
    ] as const,
    outcomeTypes: [
      'intro_guidance.viewed',
      'intro_guidance.responded',
      'intro_guidance.chat_started',
    ] as const,
  },
  conversation_reengagement_v1: {
    key: 'conversation_reengagement_v1',
    assignmentUnit: 'user',
    memberVisible: true,
    exposureEvent: 'conversation_reengagement.exposed',
    variants: ['control', 'gentle_reconnect', 'plan_forward'] as const,
    copyFamilyByVariant: {
      control: 'balanced',
      gentle_reconnect: 'gentle',
      plan_forward: 'plan_forward',
    },
    exposureSurfaces: [
      'dashboard_overview_conversation_momentum',
      'dashboard_matches_conversation_momentum',
      'dashboard_messages_conversation_momentum',
    ] as const,
    outcomeTypes: [
      'conversation_reengagement.reengaged',
      'conversation_reengagement.plan_ready',
    ] as const,
  },
  proposal_assist_v1: {
    key: 'proposal_assist_v1',
    assignmentUnit: 'user',
    memberVisible: true,
    exposureEvent: 'proposal_assist.exposed',
    variants: ['control', 'light_bridge', 'specific_proposal'] as const,
    copyFamilyByVariant: {
      control: 'balanced',
      light_bridge: 'light',
      specific_proposal: 'specific',
    },
    exposureSurfaces: [
      'dashboard_overview_plan_readiness',
      'dashboard_matches_plan_readiness',
      'dashboard_messages_plan_readiness',
    ] as const,
    outcomeTypes: ['proposal_assist.responded', 'proposal_assist.plan_confirmed'] as const,
  },
  chemistry_rerank_v1: {
    key: 'chemistry_rerank_v1',
    assignmentUnit: 'user',
    memberVisible: false,
    exposureEvent: 'chemistry_rerank.exposed',
    variants: ['control', 'assist'] as const,
    copyFamilyByVariant: {
      control: 'baseline',
      assist: 'bounded_assist',
    },
    exposureSurfaces: ['matches_curated_slate'] as const,
    outcomeTypes: [
      'chemistry_rerank.applied',
      'chemistry_rerank.match_opened',
      'chemistry_rerank.chat_started',
      'chemistry_rerank.plan_ready',
      'chemistry_rerank.plan_confirmed',
      'chemistry_rerank.follow_through_positive',
    ] as const,
  },
  concierge_queue_strategy_v1: {
    key: 'concierge_queue_strategy_v1',
    assignmentUnit: 'user',
    memberVisible: false,
    exposureEvent: 'concierge_queue_strategy.exposed',
    variants: ['control', 'intro_conversion_priority', 'follow_through_priority'] as const,
    copyFamilyByVariant: {
      control: 'follow_through',
      intro_conversion_priority: 'intro_conversion',
      follow_through_priority: 'follow_through',
    },
    exposureSurfaces: ['admin_concierge_workspace'] as const,
    outcomeTypes: [
      'concierge_queue_strategy.action_saved',
      'concierge_queue_strategy.action_claimed',
      'concierge_queue_strategy.action_completed',
    ] as const,
  },
};

export function isJourneyExperimentKey(value: string): value is JourneyExperimentKey {
  return JOURNEY_EXPERIMENT_KEYS.includes(value as JourneyExperimentKey);
}

export function getJourneyExperimentDefinition(
  key: JourneyExperimentKey,
): JourneyExperimentDefinition {
  return JOURNEY_EXPERIMENTS[key];
}
