import type {
  DashboardMatchPlan,
  DashboardSummary,
  DashboardWarmIntroPacket,
} from '../api/dashboard';
import type { MatchJourneyAction, MatchJourneyQuickStart } from './matchJourney';
import {
  buildConversationMomentumModel,
  buildConversationMomentumWarmIntro,
  type ConversationMomentumInput,
  type ConversationMomentumModel,
} from './conversationMomentum';

export type PlanReadinessState =
  | 'not_ready_for_plan'
  | 'warming_up'
  | 'ready_for_light_plan_ask'
  | 'ready_for_specific_plan_proposal'
  | 'plan_already_exists'
  | 'reengage_before_proposal'
  | 'conversation_closed';

export type PlanReadinessPromptFamily =
  | 'keep_talking_bridge'
  | 'light_plan_ask'
  | 'specific_plan_proposal'
  | 'reengagement_before_plan'
  | 'plan_confirmation_nudge'
  | 'none';

export type PlanReadinessTone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate';

export type PlanReadinessModel = {
  state: PlanReadinessState;
  label: string;
  title: string;
  summary: string;
  whyThisSuggestion: string;
  suggestedPromptFamily: PlanReadinessPromptFamily;
  conciergeHelpRecommended: boolean;
  safetyToolsEmphasized: boolean;
  notes: string[];
  nextAction: MatchJourneyAction | null;
  quickStarts: MatchJourneyQuickStart[];
  momentum: ConversationMomentumModel;
};

export type PlanReadinessInput = {
  partnerName: string;
  matchId?: string | null;
  conversation?: ConversationMomentumInput['conversation'] | null;
  warmIntro?: DashboardWarmIntroPacket | ReturnType<typeof buildConversationMomentumWarmIntro> | null;
  plan?: Pick<DashboardMatchPlan, 'status' | 'isPast' | 'activity' | 'venue' | 'startsAt'> | null;
  dateStake?: DashboardSummary['messages']['matches'][number]['dateStake'];
  safetyHold?: boolean;
  paths?: {
    matches?: string;
    messages?: string | null;
    stakes?: string | null;
  };
};

const DEFAULT_PATHS = {
  matches: '/dashboard/matches',
  messages: '/dashboard/messages?tab=matches',
  stakes: '/dashboard/stakes',
};

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

function buildPaths(input: PlanReadinessInput) {
  const encodedMatchId = input.matchId ? encodeURIComponent(input.matchId) : null;
  const defaultMessages = encodedMatchId
    ? `${DEFAULT_PATHS.messages}&matchId=${encodedMatchId}`
    : DEFAULT_PATHS.messages;
  const defaultStakes = encodedMatchId
    ? `${DEFAULT_PATHS.stakes}?matchId=${encodedMatchId}`
    : DEFAULT_PATHS.stakes;
  return {
    matches:
      input.paths && 'matches' in input.paths
        ? (input.paths.matches ?? DEFAULT_PATHS.matches)
        : DEFAULT_PATHS.matches,
    messages:
      input.paths && 'messages' in input.paths
        ? (input.paths.messages ?? defaultMessages)
        : defaultMessages,
    stakes:
      input.paths && 'stakes' in input.paths
        ? (input.paths.stakes ?? defaultStakes)
        : defaultStakes,
  };
}

function normalizeWarmIntro(
  warmIntro: PlanReadinessInput['warmIntro'],
): ReturnType<typeof buildConversationMomentumWarmIntro> | null {
  if (!warmIntro) {
    return null;
  }
  if ('viewerState' in warmIntro) {
    return buildConversationMomentumWarmIntro(warmIntro);
  }
  return warmIntro;
}

function buildQuickStarts(
  partnerName: string,
  state: PlanReadinessState,
): MatchJourneyQuickStart[] {
  switch (state) {
    case 'not_ready_for_plan':
      return [
        {
          key: 'keep_talking_before_plan',
          label: 'Keep chatting first',
          prompt: `Help me keep the conversation with ${partnerName} warm for another turn or two before I suggest a plan.`,
          mode: 'comms',
        },
        {
          key: 'ask_concierge_for_bridge',
          label: 'Ask concierge for a bridge',
          prompt: `Help me bridge this conversation with ${partnerName} toward a more natural next step without proposing a date too early.`,
          mode: 'coach',
        },
      ];
    case 'warming_up':
      return [
        {
          key: 'deepen_before_plan',
          label: 'Deepen the exchange',
          prompt: `Give me one better follow-up for ${partnerName} so the conversation feels warm enough for a light plan ask later.`,
          mode: 'comms',
        },
        {
          key: 'plan_readiness_check',
          label: 'Check readiness with concierge',
          prompt: `Help me decide what signal I still need from ${partnerName} before I suggest a simple first plan.`,
          mode: 'coach',
        },
      ];
    case 'ready_for_light_plan_ask':
      return [
        {
          key: 'draft_light_plan_ask',
          label: 'Draft a light plan ask',
          prompt: `Help me send ${partnerName} a low-pressure first-date suggestion that feels easy to answer.`,
          mode: 'planner',
        },
        {
          key: 'ask_concierge_for_plan_help',
          label: 'Ask concierge for proposal help',
          prompt: `Help me move this conversation with ${partnerName} into one simple public next step without sounding heavy or overplanned.`,
          mode: 'planner',
        },
      ];
    case 'ready_for_specific_plan_proposal':
      return [
        {
          key: 'draft_specific_proposal',
          label: 'Draft a specific proposal',
          prompt: `Help me turn the conversation with ${partnerName} into one concrete plan suggestion with a time window and a public place.`,
          mode: 'planner',
        },
        {
          key: 'tighten_the_details',
          label: 'Tighten the details',
          prompt: `Help me make the next-step message to ${partnerName} specific enough to lock a real plan without sounding rigid.`,
          mode: 'planner',
        },
      ];
    case 'reengage_before_proposal':
      return [
        {
          key: 'reengage_before_plan',
          label: 'Re-engage first',
          prompt: `Write a gentle re-open I can send to ${partnerName} before I even think about suggesting a plan.`,
          mode: 'comms',
        },
        {
          key: 'decide_if_it_is_worth_it',
          label: 'Decide if it is worth it',
          prompt: `Help me decide whether this conversation with ${partnerName} is still worth reviving before I suggest a next step.`,
          mode: 'coach',
        },
      ];
    case 'plan_already_exists':
      return [
        {
          key: 'refine_existing_plan',
          label: 'Refine the existing plan',
          prompt: `Help me confirm or tighten the existing plan with ${partnerName} without making it feel like a booking workflow.`,
          mode: 'planner',
        },
      ];
    default:
      return [];
  }
}

export function planReadinessPriority(state: PlanReadinessState): number {
  switch (state) {
    case 'ready_for_specific_plan_proposal':
      return 100;
    case 'ready_for_light_plan_ask':
      return 92;
    case 'reengage_before_proposal':
      return 88;
    case 'plan_already_exists':
      return 80;
    case 'warming_up':
      return 55;
    case 'not_ready_for_plan':
      return 35;
    case 'conversation_closed':
      return 0;
    default:
      return 0;
  }
}

export function planReadinessTone(state: PlanReadinessState): PlanReadinessTone {
  switch (state) {
    case 'ready_for_light_plan_ask':
    case 'ready_for_specific_plan_proposal':
      return 'emerald';
    case 'reengage_before_proposal':
      return 'amber';
    case 'plan_already_exists':
      return 'indigo';
    case 'conversation_closed':
      return 'rose';
    case 'not_ready_for_plan':
      return 'slate';
    default:
      return 'indigo';
  }
}

export function buildPlanReadinessModel(input: PlanReadinessInput): PlanReadinessModel {
  const paths = buildPaths(input);
  const warmIntro = normalizeWarmIntro(input.warmIntro);
  const momentum = buildConversationMomentumModel({
    partnerName: input.partnerName,
    matchId: input.matchId,
    conversation: input.conversation,
    warmIntro,
    plan: input.plan ?? null,
    dateStake: input.dateStake,
    safetyHold: input.safetyHold,
    paths: {
      matches: paths.matches,
      messages: paths.messages,
    },
  });

  const viewerMessageCount = Math.max(0, input.conversation?.viewerMessageCount ?? 0);
  const otherMemberMessageCount = Math.max(0, input.conversation?.otherMemberMessageCount ?? 0);
  const messageCount = Math.max(
    0,
    input.conversation?.messageCount ?? viewerMessageCount + otherMemberMessageCount,
  );
  const reciprocalExchange = viewerMessageCount > 0 && otherMemberMessageCount > 0;
  const stakeStatus = normalizeStatus(input.dateStake?.status);
  const planStatus = normalizeStatus(input.plan?.status);
  const activePlanExists =
    Boolean(input.plan) &&
    !input.plan?.isPast &&
    !['CANCELED', 'CANCELLED'].includes(planStatus);
  const stakeInFlight = ['PENDING', 'AUTHORIZED', 'RELEASED_ONE', 'RELEASED_BOTH'].includes(
    stakeStatus,
  );
  const matureProposalSignal =
    reciprocalExchange &&
    viewerMessageCount >= 2 &&
    otherMemberMessageCount >= 2 &&
    messageCount >= 6;
  const lightProposalSignal =
    reciprocalExchange &&
    messageCount >= 3 &&
    ['planning_ready', 'meaningful_exchange_active'].includes(momentum.state);

  let state: PlanReadinessState;
  let label: string;
  let title: string;
  let summary: string;
  let whyThisSuggestion: string;
  let suggestedPromptFamily: PlanReadinessPromptFamily;
  let conciergeHelpRecommended = false;
  let safetyToolsEmphasized = false;
  let nextAction: MatchJourneyAction | null = null;
  const notes: string[] = [];

  if (momentum.state === 'conversation_closed') {
    state = 'conversation_closed';
    label = 'Conversation closed';
    title = 'This thread is no longer a live place to propose a plan';
    summary =
      'The match is no longer an active conversation, so a plan ask would overstate what is actually live here.';
    whyThisSuggestion =
      'Proposal guidance only makes sense once a thread is still open and both people can actually respond.';
    suggestedPromptFamily = 'none';
    nextAction = {
      label: 'Review other matches',
      detail: 'Put your energy into the conversations that are still live.',
      href: paths.matches,
    };
  } else if (activePlanExists || stakeInFlight) {
    state = 'plan_already_exists';
    label = 'Plan already in motion';
    title = 'A real next step already exists';
    summary = `You already have a real plan path with ${input.partnerName}, so the best move is confirming or refining that plan instead of proposing a brand-new one.`;
    whyThisSuggestion =
      stakeInFlight || activePlanExists
        ? 'The existing plan or Date Stakes record is stronger truth than another proposal draft.'
        : 'There is already enough plan truth here that another ask would just create noise.';
    suggestedPromptFamily = 'plan_confirmation_nudge';
    conciergeHelpRecommended = true;
    safetyToolsEmphasized = true;
    nextAction = {
      label: 'Open messages',
      detail: 'Keep the existing plan clear and easy to follow through on.',
      href: paths.messages,
    };
    notes.push(
      'Keep first plans public and use report or manual block tools if anything about the plan starts to feel coercive or off.',
    );
  } else if (momentum.state === 'reengagement_ready' || momentum.state === 'momentum_at_risk' || momentum.state === 'conversation_quiet') {
    state = 'reengage_before_proposal';
    label = 'Re-engage first';
    title = 'Revive the thread before you suggest a plan';
    summary = `This conversation with ${input.partnerName} cooled off enough that a plan ask would feel rushed right now.`;
    whyThisSuggestion =
      'When the thread is cooling or already quiet, the truthful next move is one gentle re-open or a decision to let it rest.';
    suggestedPromptFamily = 'reengagement_before_plan';
    conciergeHelpRecommended = true;
    safetyToolsEmphasized = true;
    nextAction = {
      label: 'Open messages',
      detail: 'Start with one gentle re-open instead of jumping straight into logistics.',
      href: paths.messages,
    };
    notes.push('Keep any re-open optional, low-pressure, and easy to ignore.');
  } else if (matureProposalSignal || (momentum.state === 'planning_ready' && messageCount >= 5)) {
    state = 'ready_for_specific_plan_proposal';
    label = 'Ready for a specific proposal';
    title = 'This looks ready for one concrete next step';
    summary = `There is enough real back-and-forth with ${input.partnerName} to suggest one specific public plan instead of more vague checking-in.`;
    whyThisSuggestion =
      'Both sides have already contributed more than once, so a clear time window or public plan idea is grounded in the conversation rather than wishful thinking.';
    suggestedPromptFamily = 'specific_plan_proposal';
    conciergeHelpRecommended = true;
    safetyToolsEmphasized = true;
    nextAction = {
      label: 'Open messages',
      detail: 'Use one concrete option and keep it easy to answer.',
      href: paths.messages,
    };
    notes.push('Stay with one public option and one time window rather than pitching a whole itinerary.');
  } else if (lightProposalSignal) {
    state = 'ready_for_light_plan_ask';
    label = 'Ready for a light plan ask';
    title = 'This looks ready for a low-pressure next step';
    summary = `The conversation with ${input.partnerName} is warm enough to try one light plan ask, as long as you keep it simple and easy to answer.`;
    whyThisSuggestion =
      'The thread is already reciprocal and still live, but the safest truthful move is a soft invitation rather than a rigid proposal.';
    suggestedPromptFamily = 'light_plan_ask';
    conciergeHelpRecommended = true;
    safetyToolsEmphasized = true;
    nextAction = {
      label: 'Open messages',
      detail: 'Try one soft public plan idea instead of circling in chat.',
      href: paths.messages,
    };
    notes.push('Frame the invite like a conversation opener, not a booking request.');
  } else if (momentum.state === 'early_exchange_building' || momentum.state === 'meaningful_exchange_active') {
    state = 'warming_up';
    label = 'Warming up';
    title = 'Keep warming this up before you lock the next step';
    summary = `This conversation is moving in the right direction, but it still needs another grounded turn before a plan ask will feel natural.`;
    whyThisSuggestion =
      momentum.state === 'meaningful_exchange_active'
        ? 'The thread has momentum, but the available truth still points to one more warm exchange before you tighten it into logistics.'
        : 'You have enough signal to keep going, but not enough to assume a plan ask will land well yet.';
    suggestedPromptFamily = 'keep_talking_bridge';
    conciergeHelpRecommended = true;
    nextAction = {
      label: 'Open messages',
      detail: 'Use one better follow-up before you pivot into timing.',
      href: paths.messages,
    };
  } else {
    state = 'not_ready_for_plan';
    label = 'Keep chatting first';
    title = 'Keep the conversation simple before you suggest a plan';
    summary = `There is not enough live exchange with ${input.partnerName} yet to treat this like a plan-ready conversation.`;
    whyThisSuggestion =
      'When one side has barely replied or the opener is still fresh, the better move is building comfort first rather than pushing logistics.';
    suggestedPromptFamily = 'keep_talking_bridge';
    conciergeHelpRecommended = Boolean(warmIntro?.viewerAskedForHelp) || momentum.flags.includes('concierge_help_recommended');
    nextAction = {
      label: 'Open messages',
      detail: 'Focus on one easy reply or one better question first.',
      href: paths.messages,
    };
  }

  if (momentum.flags.includes('plan_path_available') && state !== 'plan_already_exists') {
    notes.push('There is enough live signal to suggest one simple public plan once the tone feels right.');
  }
  if (warmIntro?.viewerAskedForHelp && state !== 'conversation_closed') {
    conciergeHelpRecommended = true;
    notes.push('Concierge help is already a good fit here if you want help shaping the next move.');
  }

  return {
    state,
    label,
    title,
    summary,
    whyThisSuggestion,
    suggestedPromptFamily,
    conciergeHelpRecommended,
    safetyToolsEmphasized,
    notes,
    nextAction,
    quickStarts: buildQuickStarts(input.partnerName, state),
    momentum,
  };
}
