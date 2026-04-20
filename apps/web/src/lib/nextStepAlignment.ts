import type {
  DashboardMatchPlan,
  DashboardNextStepIntent,
  DashboardNextStepState,
} from '../api/dashboard';

export type NextStepAlignmentAction = {
  label: string;
  href: string;
};

export type NextStepAlignmentModel = {
  state: DashboardNextStepState;
  label: string;
  title: string;
  summary: string;
  recommendedAction: string;
  notes: string[];
  privateNote: string;
  currentIntent: DashboardNextStepIntent | null;
  canMarkViewed: boolean;
  canRespond: boolean;
  showSafetyReminder: boolean;
  primaryAction: NextStepAlignmentAction | null;
  secondaryActions: NextStepAlignmentAction[];
};

type BuildNextStepAlignmentModelInput = {
  partnerName: string;
  matchId: string;
  plan: DashboardMatchPlan | null;
};

function formatStateLabel(value: DashboardNextStepState): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatIntentLabel(value: DashboardNextStepIntent): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatPlanTime(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function buildConciergeHref(
  mode: 'coach' | 'comms',
  prompt: string,
): NextStepAlignmentAction['href'] {
  return `/dashboard/messages?tab=concierge&conciergeMode=${mode}&conciergePrefill=${encodeURIComponent(prompt)}`;
}

export function buildNextStepAlignmentModel(
  input: BuildNextStepAlignmentModelInput,
): NextStepAlignmentModel | null {
  const plan = input.plan;
  const nextStep = plan?.nextStepAlignment ?? null;
  const viewerState = plan?.viewerNextStep ?? null;

  if (!plan || !nextStep || nextStep.status === 'no_next_step_needed' || !viewerState) {
    return null;
  }

  const planTime = formatPlanTime(plan.startsAt);
  const messagesHref = `/dashboard/messages?tab=matches&matchId=${encodeURIComponent(input.matchId)}`;
  const notes = [
    [plan.activity, plan.venue].filter(Boolean).join(' • '),
    planTime ? `Original plan: ${planTime}` : null,
    viewerState.intent ? `Saved choice: ${formatIntentLabel(viewerState.intent)}` : null,
  ].filter((value): value is string => Boolean(value));

  const conciergeHelpAction: NextStepAlignmentAction = {
    label: 'Ask concierge for help',
    href: buildConciergeHref(
      'coach',
      `Help me choose the cleanest next step with ${input.partnerName} after our first date. Keep it private, low-pressure, and grounded in what already happened.`,
    ),
  };
  const secondDateAction: NextStepAlignmentAction = {
    label: 'Draft second-date help',
    href: buildConciergeHref(
      'comms',
      `Help me draft one low-pressure second-date follow-up to ${input.partnerName}. Keep it grounded in the first date and make the invitation easy to answer without assuming certainty.`,
    ),
  };
  const keepLightAction: NextStepAlignmentAction = {
    label: 'Draft a lighter bridge',
    href: buildConciergeHref(
      'comms',
      `Help me write one low-pressure follow-up to ${input.partnerName} that keeps things light after our first date instead of forcing clarity too quickly.`,
    ),
  };
  const closeAction: NextStepAlignmentAction = {
    label: 'Draft a graceful close',
    href: buildConciergeHref(
      'comms',
      `Help me write a short, respectful close to ${input.partnerName} after our first date. Keep it clear, calm, and do not overexplain.`,
    ),
  };
  const openMessagesAction: NextStepAlignmentAction = {
    label: 'Open messages',
    href: messagesHref,
  };

  let primaryAction: NextStepAlignmentAction | null = null;
  const secondaryActions: NextStepAlignmentAction[] = [openMessagesAction];

  if (
    nextStep.status === 'second_date_possible' ||
    nextStep.status === 'ready_for_second_date_proposal'
  ) {
    primaryAction = secondDateAction;
    secondaryActions.push(conciergeHelpAction);
  } else if (
    nextStep.status === 'keep_it_light_for_now' ||
    nextStep.status === 'waiting_on_more_time'
  ) {
    primaryAction = keepLightAction;
    secondaryActions.push(conciergeHelpAction);
  } else if (nextStep.status === 'graceful_close_recommended') {
    primaryAction = closeAction;
    secondaryActions.push(conciergeHelpAction);
  } else if (
    nextStep.status === 'concierge_follow_up_available' ||
    nextStep.status === 'safety_follow_up_active'
  ) {
    primaryAction = conciergeHelpAction;
  }

  const filteredSecondaryActions = secondaryActions.filter(
    (action, index, collection) =>
      action.href !== primaryAction?.href &&
      collection.findIndex((candidate) => candidate.href === action.href) === index,
  );

  return {
    state: nextStep.status,
    label: formatStateLabel(nextStep.status),
    title: nextStep.title,
    summary: nextStep.summary,
    recommendedAction: nextStep.recommendedAction,
    notes,
    privateNote:
      'Private to you. This does not reveal the other member’s private answer and does not create a shared second-date agreement by itself.',
    currentIntent: viewerState.intent,
    canMarkViewed: viewerState.needsReview,
    canRespond: viewerState.canRespond,
    showSafetyReminder: nextStep.showSafetyReminder,
    primaryAction,
    secondaryActions: filteredSecondaryActions,
  };
}
