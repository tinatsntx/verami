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

export type MatchPlanUtility = {
  timingLabel: string;
  detailSummary: string;
  reminderSummary: string;
  googleCalendarHref: string | null;
  icsHref: string | null;
  icsFilename: string | null;
  copyDetails: string | null;
  incompleteReason: string | null;
};

export type MatchPlanRecovery = {
  title: string;
  summary: string;
  canEdit: boolean;
  messageHref: string | null;
  stakesHref: string | null;
};

export type MatchPlanReflection = {
  title: string;
  summary: string;
  helper: string | null;
  canRemindLater: boolean;
};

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
  utility: MatchPlanUtility | null;
  recovery: MatchPlanRecovery | null;
  reflection: MatchPlanReflection | null;
  safetyNote: string;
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

type MatchPlanBase = Omit<
  MatchPlanModel,
  'quickStarts' | 'utility' | 'recovery' | 'reflection' | 'safetyNote'
>;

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

function parsePlanDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

function formatAbsolutePlanTime(value: Date): string {
  return value.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isSameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function isTomorrow(value: Date, now: Date): boolean {
  const tomorrow = new Date(now);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return isSameLocalDay(value, tomorrow);
}

function humanizeTimeUntil(target: Date, now: Date): string {
  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) {
    return 'now';
  }
  const minutes = Math.ceil(diffMs / 60_000);
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const days = Math.ceil(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

function slugify(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'plan';
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function formatCalendarStamp(value: Date): string {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  const hour = String(value.getUTCHours()).padStart(2, '0');
  const minute = String(value.getUTCMinutes()).padStart(2, '0');
  const second = String(value.getUTCSeconds()).padStart(2, '0');
  return `${year}${month}${day}T${hour}${minute}${second}Z`;
}

function buildPlanCopyDetails(
  partnerName: string,
  plan: DashboardMatchPlan,
  startsAt: Date,
): string {
  const activity = plan.activity?.trim() || `Plan with ${partnerName}`;
  const venue = plan.venue?.trim() || 'Place still being confirmed in chat';
  return [
    `Verami reminder for ${partnerName}`,
    `Activity: ${activity}`,
    `Place: ${venue}`,
    `Time: ${formatAbsolutePlanTime(startsAt)}`,
    'Personal reminder only. Reconfirm details in chat.',
  ].join('\n');
}

function buildPlanUtility(plan: DashboardMatchPlan | null, partnerName: string): MatchPlanUtility | null {
  if (!plan) {
    return null;
  }

  const startsAt = parsePlanDate(plan.startsAt);
  if (!startsAt) {
    return {
      timingLabel: 'Plan timing still needs clarity',
      detailSummary: `This plan with ${partnerName} still needs a confirmed time before it can turn into a useful reminder.`,
      reminderSummary:
        'Verami does not send calendar invites automatically, so wait until the time is explicit before saving a reminder.',
      googleCalendarHref: null,
      icsHref: null,
      icsFilename: null,
      copyDetails: null,
      incompleteReason: 'Add a confirmed time before using calendar helpers.',
    };
  }

  const activity = plan.activity?.trim() || `Plan with ${partnerName}`;
  const venue = plan.venue?.trim() || null;
  const now = new Date();
  const formattedTime = formatAbsolutePlanTime(startsAt);
  const locationText = venue ? ` at ${venue}` : '';
  const timingLabel = plan.isPast
    ? 'Scheduled time passed'
    : isSameLocalDay(startsAt, now)
      ? 'Happening today'
      : isTomorrow(startsAt, now)
        ? 'Happening tomorrow'
        : 'Upcoming plan';
  const detailSummary = plan.isPast
    ? `${activity}${locationText} was set for ${formattedTime}.`
    : `${activity}${locationText} is set for ${formattedTime} (${humanizeTimeUntil(startsAt, now)} from now).`;
  const reminderSummary = plan.isPast
    ? 'This is only the plan that was on the books. It does not prove the date happened.'
    : 'Calendar helpers create a personal reminder only. Verami does not send the other person an invite or mark the plan complete.';
  const copyDetails = buildPlanCopyDetails(partnerName, plan, startsAt);

  if (plan.isPast) {
    return {
      timingLabel,
      detailSummary,
      reminderSummary,
      googleCalendarHref: null,
      icsHref: null,
      icsFilename: null,
      copyDetails,
      incompleteReason: null,
    };
  }

  const calendarTitle = `Verami reminder: ${activity}`;
  const calendarDescription = [
    `Personal reminder for your plan with ${partnerName}.`,
    'Reconfirm details in chat before you go.',
    venue ? `Place: ${venue}.` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const startStamp = formatCalendarStamp(startsAt);
  const reminderStamp = `${startStamp}/${startStamp}`;
  const googleCalendarHref = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: calendarTitle,
    dates: reminderStamp,
    details: calendarDescription,
    location: venue ?? '',
  }).toString()}`;
  const icsFilename = `verami-plan-${slugify(partnerName)}.ics`;
  const icsBody = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Verami//Plan Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(plan.id)}@verami.app`,
    `DTSTAMP:${formatCalendarStamp(new Date())}`,
    `DTSTART:${startStamp}`,
    `DTEND:${startStamp}`,
    `SUMMARY:${escapeIcsText(calendarTitle)}`,
    `DESCRIPTION:${escapeIcsText(calendarDescription)}`,
    `LOCATION:${escapeIcsText(venue ?? '')}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  return {
    timingLabel,
    detailSummary,
    reminderSummary,
    googleCalendarHref,
    icsHref: `data:text/calendar;charset=utf-8,${encodeURIComponent(icsBody)}`,
    icsFilename,
    copyDetails,
    incompleteReason: null,
  };
}

function buildRecoveryModel(
  state: MatchPlanState,
  paths: ReturnType<typeof buildPaths>,
): MatchPlanRecovery | null {
  switch (state) {
    case 'ready_to_confirm_plan':
      return {
        title: 'Keep the invite clean',
        summary:
          'If the time or place is still fuzzy, tighten the basics before you over-explain. A simple public plan works better than a big pitch.',
        canEdit: true,
        messageHref: paths.messages,
        stakesHref: null,
      };
    case 'plan_confirmed':
      return {
        title: 'Need to change plans?',
        summary:
          'Update the details here or ask Concierge for a cleaner re-proposal. Verami records the new plan, but it does not send a shared invite for you.',
        canEdit: true,
        messageHref: paths.messages,
        stakesHref: null,
      };
    case 'stake_pending':
    case 'stake_confirmed':
      return {
        title: 'Keep the plan and the hold aligned',
        summary:
          'If the time or place changes, update the plan and then re-check Date Stakes so the trust layer still matches what both people expect.',
        canEdit: true,
        messageHref: paths.messages,
        stakesHref: paths.stakes,
      };
    case 'follow_up_after_plan':
      return {
        title: 'If the plan drifted, name that honestly',
        summary:
          'Use your private check-in to record whether the plan happened, changed, or fizzled. Then decide whether messages still deserve your energy.',
        canEdit: false,
        messageHref: paths.messages,
        stakesHref: null,
      };
    case 'feedback_submitted':
      return {
        title: 'Decide whether this stays open',
        summary:
          'Your check-in is already saved. If you want another step, reopen messages. If not, you can simply leave this thread alone.',
        canEdit: false,
        messageHref: paths.messages,
        stakesHref: null,
      };
    default:
      return null;
  }
}

function buildReflectionModel(state: MatchPlanState): MatchPlanReflection | null {
  if (state === 'follow_up_after_plan') {
    return {
      title: 'Private check-in',
      summary:
        'After the scheduled time passes, record your own read on connection, logistics, and safety. This prompt does not assume the date happened.',
      helper: 'Use “Remind me later” if you only want to hide this prompt on this device for now.',
      canRemindLater: true,
    };
  }
  if (state === 'feedback_submitted') {
    return {
      title: 'Private check-in saved',
      summary:
        'Only your own submission is shown here. It does not reveal the other person’s response or create a public reliability score.',
      helper: null,
      canRemindLater: false,
    };
  }
  return null;
}

function buildSafetyNote(state: MatchPlanState): string {
  if (state === 'follow_up_after_plan' || state === 'feedback_submitted') {
    return 'If the plan felt coercive, misleading, or unsafe, use report or manual block tools before you decide whether to keep talking.';
  }
  if (state === 'plan_confirmed' || state === 'stake_pending' || state === 'stake_confirmed') {
    return 'Keep first plans public, keep updates explicit in chat, and use report or manual block tools if the plan changes in a way that feels coercive or off.';
  }
  return 'Safety tools stay separate from compatibility and planning. Use them any time the match feels off, not only when a conversation is already open.';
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
        {
          key: 'redraft_plan_change',
          label: 'Redraft a plan change',
          prompt: `Help me send ${partnerName} a clear, respectful change-of-plan message without sounding flaky.`,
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
        {
          key: 'reframe_plan_change',
          label: 'Redraft the update',
          prompt: `Help me update ${partnerName} on a plan change while keeping the tone warm and direct.`,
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

function finalizeModel(
  base: MatchPlanBase,
  partnerName: string,
  paths: ReturnType<typeof buildPaths>,
): MatchPlanModel {
  return {
    ...base,
    quickStarts: buildQuickStarts(partnerName, base.state),
    utility: buildPlanUtility(base.plan, partnerName),
    recovery: buildRecoveryModel(base.state, paths),
    reflection: buildReflectionModel(base.state),
    safetyNote: buildSafetyNote(base.state),
  };
}

export function buildMatchPlanModel(input: MatchPlanInput): MatchPlanModel {
  const paths = buildPaths(input);
  const rawPlan = input.plan ?? null;
  const rawPlanStatus = normalizeStatus(rawPlan?.status);
  const plan = rawPlan && rawPlanStatus !== 'CANCELED' ? rawPlan : null;
  const stakeStatus = normalizeStatus(input.dateStake?.status);
  const introWindowClosed = Boolean(input.thread?.introWindowClosed);
  const readyToPlan =
    normalizeStatus(input.thread?.status) === 'CHAT_OPEN' &&
    !introWindowClosed &&
    Boolean(input.thread?.planningEligible);
  const feedbackSubmitted = Boolean(plan?.currentUserFeedback);
  const planIsPast = Boolean(plan?.isPast);
  const planConfirmed = Boolean(plan) && !feedbackSubmitted && !planIsPast;
  const canConfirmPlan = readyToPlan && !plan;
  const canSubmitFeedback = Boolean(plan) && planIsPast && !feedbackSubmitted;

  if (introWindowClosed) {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: false,
        canSubmitFeedback: false,
      },
      input.partnerName,
      paths,
    );
  }

  if (feedbackSubmitted) {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: false,
        canSubmitFeedback: false,
      },
      input.partnerName,
      paths,
    );
  }

  if (canSubmitFeedback) {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: false,
        canSubmitFeedback: true,
      },
      input.partnerName,
      paths,
    );
  }

  if (stakeStatus === 'AUTHORIZED') {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: false,
        canSubmitFeedback: false,
      },
      input.partnerName,
      paths,
    );
  }

  if (stakeStatus === 'PENDING') {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: false,
        canSubmitFeedback: false,
      },
      input.partnerName,
      paths,
    );
  }

  if (planConfirmed) {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: false,
        canSubmitFeedback: false,
      },
      input.partnerName,
      paths,
    );
  }

  if (canConfirmPlan) {
    return finalizeModel(
      {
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
        plan,
        canConfirmPlan: true,
        canSubmitFeedback: false,
      },
      input.partnerName,
      paths,
    );
  }

  return finalizeModel(
    {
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
      plan,
      canConfirmPlan: false,
      canSubmitFeedback: false,
    },
    input.partnerName,
    paths,
  );
}
