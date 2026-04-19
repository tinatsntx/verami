import type { DashboardMatchPlan, DashboardMatchProfile } from '../api/dashboard';
import type { MatchJourneyAction, MatchJourneyQuickStart } from './matchJourney';

export type MatchPlanState =
  | 'no_plan_yet'
  | 'ready_to_confirm_plan'
  | 'plan_confirmed'
  | 'stake_pending'
  | 'stake_confirmed'
  | 'follow_up_after_plan'
  | 'feedback_submitted'
  | 'conversation_closed';

export type MatchPlanModel = {
  state: MatchPlanState;
  label: string;
  title: string;
  summary: string;
  notes: string[];
  nextAction: MatchJourneyAction | null;
  quickStarts: MatchJourneyQuickStart[];
  plan: DashboardMatchPlan | null;
  canConfirmPlan: boolean;
  canSubmitFeedback: boolean;
};

type MatchPlanInput = {
  partnerName: string;
  matchId?: string | null;
  thread?: {
    status?: string | null;
    introWindowClosed?: boolean;
    planningEligible?: boolean;
  } | null;
  dateStake?: DashboardMatchProfile['dateStake'] | null;
  plan?: DashboardMatchPlan | null;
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

function buildPaths(input: MatchPlanInput) {
  const encodedMatchId = input.matchId ? encodeURIComponent(input.matchId) : null;
  return {
    matches: input.paths?.matches ?? DEFAULT_PATHS.matches,
    messages:
      input.paths?.messages ??
      (encodedMatchId
        ? `${DEFAULT_PATHS.messages}&matchId=${encodedMatchId}`
        : DEFAULT_PATHS.messages),
    stakes:
      input.paths?.stakes ??
      (encodedMatchId ? `${DEFAULT_PATHS.stakes}?matchId=${encodedMatchId}` : DEFAULT_PATHS.stakes),
  };
}

function buildQuickStarts(partnerName: string, state: MatchPlanState): MatchJourneyQuickStart[] {
  switch (state) {
    case 'ready_to_confirm_plan':
      return [
        {
          key: 'draft_plan_confirmation',
          label: 'Draft the plan message',
          prompt: `Help me send ${partnerName} a clear plan-confirmation message once I know the activity, place, and time.`,
          mode: 'planner',
        },
        {
          key: 'nudge_to_decision',
          label: 'Turn timing into a yes/no',
          prompt: `Help me turn the conversation with ${partnerName} into a simple yes-or-no next step without sounding heavy.`,
          mode: 'planner',
        },
      ];
    case 'plan_confirmed':
      return [
        {
          key: 'day_of_follow_through',
          label: 'Draft a day-of check-in',
          prompt: `Help me send ${partnerName} a calm day-of follow-through message now that the plan is confirmed.`,
          mode: 'planner',
        },
      ];
    case 'stake_pending':
    case 'stake_confirmed':
      return [
        {
          key: 'confirm_day_of_details',
          label: 'Confirm the details cleanly',
          prompt: `Help me confirm the day-of details with ${partnerName} now that a Date Stake is involved.`,
          mode: 'planner',
        },
      ];
    case 'follow_up_after_plan':
      return [
        {
          key: 'post_plan_follow_up',
          label: 'Draft a post-date follow-up',
          prompt: `Help me draft a thoughtful follow-up for ${partnerName} after the scheduled plan time passed.`,
          mode: 'comms',
        },
        {
          key: 'decide_next_step_after_plan',
          label: 'Decide the next step',
          prompt: `Help me decide whether I want to see ${partnerName} again and what to say next.`,
          mode: 'coach',
        },
      ];
    case 'feedback_submitted':
      return [
        {
          key: 'after_feedback_next_step',
          label: 'Decide what to send next',
          prompt: `Help me decide the next message to ${partnerName} now that I have already checked in with Verami.`,
          mode: 'coach',
        },
      ];
    default:
      return [];
  }
}

export function buildMatchPlanModel(input: MatchPlanInput): MatchPlanModel {
  const paths = buildPaths(input);
  const plan = input.plan ?? null;
  const planStatus = normalizeStatus(plan?.status);
  const stakeStatus = normalizeStatus(input.dateStake?.status);
  const introWindowClosed = Boolean(input.thread?.introWindowClosed);
  const readyToPlan =
    normalizeStatus(input.thread?.status) === 'CHAT_OPEN' &&
    !introWindowClosed &&
    Boolean(input.thread?.planningEligible);
  const feedbackSubmitted = Boolean(plan?.currentUserFeedback);
  const planIsPast = Boolean(plan?.isPast);
  const planConfirmed =
    Boolean(plan) && !feedbackSubmitted && !planIsPast && planStatus !== 'CANCELED';
  const canConfirmPlan = readyToPlan && !plan;
  const canSubmitFeedback =
    Boolean(plan) && planIsPast && !feedbackSubmitted && planStatus !== 'CANCELED';

  if (introWindowClosed) {
    return {
      state: 'conversation_closed',
      label: 'Conversation closed',
      title: 'This intro closed before a plan was confirmed',
      summary: `The conversation window with ${input.partnerName} closed before the next step turned into a real plan.`,
      notes: ['Safety tools still stay visible even when the intro window closes.'],
      nextAction: {
        label: 'Review other matches',
        detail: 'Focus on the live conversations that still have momentum.',
        href: paths.matches,
      },
      quickStarts: [],
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: false,
    };
  }

  if (feedbackSubmitted) {
    return {
      state: 'feedback_submitted',
      label: 'Check-in submitted',
      title: 'You already closed the loop on this plan',
      summary: `Your own follow-through check-in for ${input.partnerName} is already on file, so the next step is deciding whether you want to keep the conversation moving.`,
      notes: ['This records only your check-in. It does not auto-score or label the other person.'],
      nextAction: {
        label: 'Open messages',
        detail: 'Decide whether this should turn into another conversation or stay closed.',
        href: paths.messages,
      },
      quickStarts: buildQuickStarts(input.partnerName, 'feedback_submitted'),
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: false,
    };
  }

  if (canSubmitFeedback) {
    return {
      state: 'follow_up_after_plan',
      label: 'Follow up after the plan',
      title: 'Close the loop after the scheduled time passes',
      summary: `The scheduled plan time with ${input.partnerName} has passed. Check in with what happened before the thread drifts.`,
      notes: [
        'A follow-through check-in is your own record of connection, logistics, and safety.',
        'It does not assume the date went well or badly on its own.',
      ],
      nextAction: {
        label: 'Open messages',
        detail: 'Use chat if you want to continue the conversation after you check in.',
        href: paths.messages,
      },
      quickStarts: buildQuickStarts(input.partnerName, 'follow_up_after_plan'),
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: true,
    };
  }

  if (stakeStatus === 'AUTHORIZED') {
    return {
      state: 'stake_confirmed',
      label: 'Stake confirmed',
      title: 'The trust layer is active for this plan',
      summary: `Date Stakes are already active for ${input.partnerName}, so the important move now is clean follow-through on the plan details.`,
      notes: [
        'Keep the time, place, and expectations clear so the hold supports the plan instead of distracting from it.',
      ],
      nextAction: {
        label: 'Open Date Stakes',
        detail: 'Review the live hold and confirm that both sides still know the plan.',
        href: paths.stakes,
      },
      quickStarts: buildQuickStarts(input.partnerName, 'stake_confirmed'),
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: false,
    };
  }

  if (stakeStatus === 'PENDING') {
    return {
      state: 'stake_pending',
      label: 'Stake pending',
      title: 'The plan exists, but the trust layer still needs attention',
      summary: `A plan with ${input.partnerName} is already on the table, and the next step is finishing the Date Stakes hold cleanly.`,
      notes: [
        'Use Date Stakes as a support layer only when both people are already aligned on the plan.',
      ],
      nextAction: {
        label: 'Open Date Stakes',
        detail: 'Finish the hold before you assume the plan is fully locked.',
        href: paths.stakes,
      },
      quickStarts: buildQuickStarts(input.partnerName, 'stake_pending'),
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: false,
    };
  }

  if (planConfirmed) {
    return {
      state: 'plan_confirmed',
      label: 'Plan confirmed',
      title: 'A concrete plan is already on the books',
      summary: `You have a real plan with ${input.partnerName}. The important thing now is keeping the follow-through clear and low-pressure.`,
      notes: ['Meet in a public place if this is your first time meeting offline.'],
      nextAction: {
        label: 'Open messages',
        detail: 'Use chat for a clean day-of confirmation instead of over-planning.',
        href: paths.messages,
      },
      quickStarts: buildQuickStarts(input.partnerName, 'plan_confirmed'),
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: false,
    };
  }

  if (canConfirmPlan) {
    return {
      state: 'ready_to_confirm_plan',
      label: 'Ready to confirm a plan',
      title: 'Turn the warm conversation into one real next step',
      summary: `The conversation with ${input.partnerName} is warm enough to lock a simple public plan instead of circling in chat.`,
      notes: [
        'Keep the first plan public, simple, and easy to confirm.',
        'If the plan changes later, keep the update explicit in chat.',
      ],
      nextAction: {
        label: 'Open messages',
        detail: 'Use chat and concierge together if you want help wording the invite.',
        href: paths.messages,
      },
      quickStarts: buildQuickStarts(input.partnerName, 'ready_to_confirm_plan'),
      plan,
      canConfirmPlan: true,
      canSubmitFeedback: false,
    };
  }

  return {
    state: 'no_plan_yet',
    label: 'No plan confirmed yet',
    title: 'Keep warming this up before you lock the next step',
    summary: `There is no confirmed plan with ${input.partnerName} yet, so keep the conversation moving until a specific next step feels natural.`,
    notes: [
      'Concierge can still help you draft a message or decide whether this match is worth the effort.',
    ],
    nextAction: {
      label: 'Open messages',
      detail: 'Use the thread to see whether this should stay in chat or move toward a real plan.',
      href: paths.messages,
    },
    quickStarts: [],
    plan,
    canConfirmPlan: false,
    canSubmitFeedback: false,
  };
}
