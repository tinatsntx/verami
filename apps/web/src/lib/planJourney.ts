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

export type MatchOutcomeState =
  | 'plan_confirmed_waiting_for_check_in'
  | 'reflection_available'
  | 'reflection_saved'
  | 'follow_up_recommended'
  | 'conversation_resumed_after_plan'
  | 'conversation_went_cold_after_plan'
  | 'stake_completed_no_reflection'
  | 'safety_follow_up_recommended'
  | 'closed_without_follow_up';

export type MatchOutcomeReliabilityStatus =
  | 'pending_check_in'
  | 'completed_check_in'
  | 'follow_up_recommended'
  | 'cooled_after_plan'
  | 'safety_follow_up';

export type MatchOutcomeBrief = {
  title: string;
  summary: string;
  bullets: string[];
};

export type MatchOutcomeModel = {
  state: MatchOutcomeState;
  label: string;
  title: string;
  summary: string;
  notes: string[];
  nextAction: MatchJourneyAction | null;
  quickStarts: MatchJourneyQuickStart[];
  reliabilityStatus: MatchOutcomeReliabilityStatus;
  reliabilityLabel: string;
  reliabilitySummary: string;
  reliabilityNotes: string[];
  privateNotes: string | null;
  visibilityNote: string;
  safetyNote: string;
  conciergeBrief: MatchOutcomeBrief;
};

type MatchPlanInput = {
  partnerName: string;
  matchId?: string | null;
  thread?: {
    status?: string | null;
    introWindowClosed?: boolean;
    planningEligible?: boolean;
    lastActivityAt?: string | null;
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
  const defaultMessages = encodedMatchId
    ? `${DEFAULT_PATHS.messages}&matchId=${encodedMatchId}`
    : DEFAULT_PATHS.messages;
  const defaultStakes = encodedMatchId
    ? `${DEFAULT_PATHS.stakes}?matchId=${encodedMatchId}`
    : DEFAULT_PATHS.stakes;
  const matches =
    input.paths && "matches" in input.paths
      ? input.paths.matches === undefined
        ? DEFAULT_PATHS.matches
        : input.paths.matches
      : DEFAULT_PATHS.matches;
  const messages =
    input.paths && "messages" in input.paths
      ? input.paths.messages === undefined
        ? defaultMessages
        : input.paths.messages
      : defaultMessages;
  const stakes =
    input.paths && "stakes" in input.paths
      ? input.paths.stakes === undefined
        ? defaultStakes
        : input.paths.stakes
      : defaultStakes;

  return {
    matches,
    messages,
    stakes,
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

function hoursSince(target: Date): number {
  return (Date.now() - target.getTime()) / (1000 * 60 * 60);
}

function isTimestampAfter(value: string | null | undefined, reference: Date | null): boolean {
  if (!value || !reference) {
    return false;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return parsed.getTime() > reference.getTime();
}

function normalizeFeedbackScore(value: number | null | undefined): number | null {
  if (!Number.isInteger(value) || value == null || value < 1 || value > 5) {
    return null;
  }
  return value;
}

function describeConnectionScore(value: number | null): string | null {
  if (value == null) {
    return null;
  }
  if (value >= 4) {
    return 'You marked the connection as strong.';
  }
  if (value <= 2) {
    return 'You marked the connection as weak or uncertain.';
  }
  return 'You marked the connection as mixed.';
}

function describeLogisticsScore(value: number | null): string | null {
  if (value == null) {
    return null;
  }
  if (value >= 4) {
    return 'Logistics felt easy to manage.';
  }
  if (value <= 2) {
    return 'Logistics felt shaky enough to matter.';
  }
  return 'Logistics were manageable but not seamless.';
}

function describeSafetyScore(value: number | null): string | null {
  if (value == null) {
    return null;
  }
  if (value >= 4) {
    return 'You recorded the experience as feeling safe.';
  }
  if (value <= 2) {
    return 'You recorded a safety concern in your private check-in.';
  }
  return 'Safety felt mixed enough to keep an eye on.';
}

function describeFollowUpInterest(value: 'yes' | 'maybe' | 'no' | null): string | null {
  if (value === 'yes') {
    return 'You said you are open to another date.';
  }
  if (value === 'maybe') {
    return 'You said you might want another date if the next step feels clear.';
  }
  if (value === 'no') {
    return 'You said you do not want another date right now.';
  }
  return null;
}

function slugify(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'plan';
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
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

function buildPlanUtility(
  plan: DashboardMatchPlan | null,
  partnerName: string,
): MatchPlanUtility | null {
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

function reliabilityLabel(status: MatchOutcomeReliabilityStatus): string {
  switch (status) {
    case 'completed_check_in':
      return 'Private check-in saved';
    case 'follow_up_recommended':
      return 'Follow-up likely';
    case 'cooled_after_plan':
      return 'Momentum cooled';
    case 'safety_follow_up':
      return 'Safety follow-up';
    default:
      return 'Pending private check-in';
  }
}

function buildOutcomeQuickStarts(
  partnerName: string,
  state: MatchOutcomeState,
): MatchJourneyQuickStart[] {
  switch (state) {
    case 'plan_confirmed_waiting_for_check_in':
      return [
        {
          key: 'day_of_plan_follow_through',
          label: 'Draft a day-of follow-up',
          prompt: `Help me send ${partnerName} a calm day-of confirmation that keeps the plan clear without sounding heavy.`,
          mode: 'planner',
        },
      ];
    case 'reflection_available':
    case 'stake_completed_no_reflection':
      return [
        {
          key: 'post_plan_follow_up',
          label: 'Draft a post-plan follow-up',
          prompt: `Help me draft a thoughtful follow-up for ${partnerName} after the scheduled plan time passed.`,
          mode: 'comms',
        },
        {
          key: 'decide_whether_to_continue',
          label: 'Decide whether to keep this open',
          prompt: `Help me decide whether I want to keep talking to ${partnerName} after the scheduled plan time passed.`,
          mode: 'coach',
        },
      ];
    case 'conversation_resumed_after_plan':
    case 'follow_up_recommended':
      return [
        {
          key: 'shape_the_next_step',
          label: 'Shape the next step',
          prompt: `Help me decide the best next message to ${partnerName} now that there is already post-plan context.`,
          mode: 'coach',
        },
        {
          key: 'draft_second_date_message',
          label: 'Draft the next invite',
          prompt: `Help me draft a clear next-step message to ${partnerName} if I want to see them again.`,
          mode: 'comms',
        },
      ];
    case 'conversation_went_cold_after_plan':
      return [
        {
          key: 'revive_after_plan',
          label: 'Revive it carefully',
          prompt: `Help me decide whether to revive the conversation with ${partnerName} now that the scheduled plan time passed and things went quiet.`,
          mode: 'coach',
        },
        {
          key: 'close_the_loop_kindly',
          label: 'Close the loop kindly',
          prompt: `Help me write a kind close-the-loop message to ${partnerName} if I do not want to keep this open.`,
          mode: 'comms',
        },
      ];
    case 'safety_follow_up_recommended':
      return [
        {
          key: 'boundary_message',
          label: 'Draft a boundary-setting note',
          prompt: `Help me write a boundary-setting closeout to ${partnerName} that stays calm and direct.`,
          mode: 'comms',
        },
        {
          key: 'safety_decision',
          label: 'Think through the next step',
          prompt: `Help me think through whether I should disengage, block, or report ${partnerName} after my private check-in.`,
          mode: 'coach',
        },
      ];
    case 'closed_without_follow_up':
      return [
        {
          key: 'debrief_closed_thread',
          label: 'Debrief the closed thread',
          prompt: `Help me make sense of what happened with ${partnerName} now that the thread is effectively closed.`,
          mode: 'coach',
        },
      ];
    case 'reflection_saved':
    default:
      return [
        {
          key: 'turn_reflection_into_next_message',
          label: 'Turn the reflection into a next message',
          prompt: `Help me use my private check-in to decide what to say next to ${partnerName}.`,
          mode: 'coach',
        },
      ];
  }
}

function buildOutcomeConciergeBrief(params: {
  partnerName: string;
  state: MatchOutcomeState;
  summary: string;
  reliabilitySummary: string;
  reliabilityNotes: string[];
  followUpInterest: 'yes' | 'maybe' | 'no' | null;
  privateNotes: string | null;
  plan: DashboardMatchPlan;
  dateStake: DashboardMatchProfile['dateStake'] | null | undefined;
  resumedConversation: boolean;
}): MatchOutcomeBrief {
  const bullets = [
    `Outcome state: ${params.state}.`,
    params.plan.startsAt
      ? `Scheduled time: ${params.plan.startsAt}.`
      : 'Scheduled time is not explicit yet.',
    params.dateStake?.status
      ? `Date Stake status: ${params.dateStake.status}.`
      : 'No Date Stake on file.',
    params.followUpInterest
      ? `Follow-up interest: ${params.followUpInterest}.`
      : 'No private follow-up preference saved yet.',
    params.resumedConversation
      ? 'Messages resumed after the scheduled time.'
      : 'No post-plan message activity is visible yet.',
    ...params.reliabilityNotes.slice(0, 3),
  ];

  if (params.privateNotes) {
    bullets.push(`Private note saved: ${params.privateNotes}`);
  }

  return {
    title: `Post-plan memory for ${params.partnerName}`,
    summary: `${params.summary} ${params.reliabilitySummary}`,
    bullets,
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
        notes: [
          'This records only your check-in. It does not auto-score or label the other person.',
        ],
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
        detail:
          'Use the thread to see whether this should stay in chat or move toward a real plan.',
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

export function buildMatchOutcomeModel(input: MatchPlanInput): MatchOutcomeModel | null {
  const paths = buildPaths(input);
  const rawPlan = input.plan ?? null;
  const rawPlanStatus = normalizeStatus(rawPlan?.status);
  const plan = rawPlan && rawPlanStatus !== 'CANCELED' ? rawPlan : null;

  if (!plan) {
    return null;
  }

  const startsAt = parsePlanDate(plan.startsAt);
  const feedback = plan.currentUserFeedback;
  const connection = normalizeFeedbackScore(feedback?.connection);
  const logistics = normalizeFeedbackScore(feedback?.logistics);
  const feltSafe = normalizeFeedbackScore(feedback?.feltSafe);
  const privateNotes = feedback?.notes?.trim() || null;
  const followUpInterest = feedback?.followUpInterest ?? null;
  const introWindowClosed = Boolean(input.thread?.introWindowClosed);
  const threadStatus = normalizeStatus(input.thread?.status);
  const conversationClosed =
    introWindowClosed || (threadStatus.length > 0 && threadStatus !== 'CHAT_OPEN');
  const resumedConversation = isTimestampAfter(input.thread?.lastActivityAt, startsAt);
  const stakeStatus = normalizeStatus(input.dateStake?.status);
  const stakeCompleted = Boolean(
    input.dateStake?.completedAt ||
      input.dateStake?.releasedAt ||
      input.dateStake?.ruleOutcome ||
      stakeStatus === 'COMPLETED' ||
      stakeStatus === 'RELEASED',
  );
  const cooledAfterPlan =
    Boolean(plan.isPast) &&
    !resumedConversation &&
    Boolean(startsAt ? hoursSince(startsAt) >= 24 : true);
  const safetyConcern = feltSafe != null && feltSafe <= 2;

  const notes: string[] = [];
  if (startsAt) {
    notes.push(`Scheduled time: ${formatAbsolutePlanTime(startsAt)}.`);
  } else if (plan.startsAt) {
    notes.push(`Scheduled time is recorded as ${plan.startsAt}, but it may need to be re-checked.`);
  } else {
    notes.push('The scheduled time is still too fuzzy for a reliable post-plan read.');
  }
  if (stakeCompleted) {
    notes.push('A Date Stake record completed, released, or otherwise settled after the plan.');
  } else if (input.dateStake?.status) {
    notes.push(`Date Stakes status: ${input.dateStake.status}.`);
  }

  const reliabilityNotes = [
    describeFollowUpInterest(followUpInterest),
    describeConnectionScore(connection),
    describeLogisticsScore(logistics),
    describeSafetyScore(feltSafe),
    resumedConversation
      ? 'Messages resumed after the scheduled time.'
      : plan.isPast
        ? 'No post-plan message activity is visible yet.'
        : 'Post-plan follow-through will become clearer after the scheduled time.',
    privateNotes ? 'You saved a private note for yourself.' : null,
  ].filter((value): value is string => Boolean(value));

  let state: MatchOutcomeState;
  let label: string;
  let title: string;
  let summary: string;
  let nextAction: MatchJourneyAction | null;
  let reliabilityStatus: MatchOutcomeReliabilityStatus;
  let reliabilitySummary: string;
  let safetyNote: string;

  if (!plan.isPast) {
    state = 'plan_confirmed_waiting_for_check_in';
    label = 'Plan confirmed';
    title = 'This plan is live, so the real memory comes next';
    summary = `A concrete plan with ${input.partnerName} is on the books. After the scheduled time, add a private check-in so Verami can help you decide what happens next.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Keep the details clear in chat and use Concierge if the plan shifts.',
      href: paths.messages,
    };
    reliabilityStatus = 'pending_check_in';
    reliabilitySummary =
      'Reliability stays provisional until the scheduled time passes and you decide whether to save a private check-in.';
    safetyNote =
      'A confirmed plan does not automatically mean a safe outcome. Keep first plans public and use report or block tools if anything starts to feel off.';
  } else if (safetyConcern) {
    state = 'safety_follow_up_recommended';
    label = 'Safety follow-up';
    title = 'Your private check-in suggests caution before any reply';
    summary = `You already saved a private check-in for ${input.partnerName}, and your safety read suggests slowing down before you reopen the thread.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Only return to chat if you want to set a boundary or close this out clearly.',
      href: paths.messages,
    };
    reliabilityStatus = 'safety_follow_up';
    reliabilitySummary =
      'The most important signal right now is safety, not momentum. Treat this as a pause point until you decide whether to disengage, block, or report.';
    safetyNote =
      'Use report or manual block tools before you reply if the plan felt coercive, misleading, or unsafe.';
  } else if (resumedConversation) {
    state = 'conversation_resumed_after_plan';
    label = 'Conversation resumed';
    title = 'The thread picked back up after the scheduled time';
    summary = `Messages resumed after the plan window with ${input.partnerName}, which is the clearest truthful signal that the connection did not simply disappear.`;
    nextAction = {
      label: 'Open messages',
      detail:
        'Use your private memory and the live thread together before you suggest another plan.',
      href: paths.messages,
    };
    reliabilityStatus =
      feedback && (followUpInterest === 'yes' || followUpInterest === 'maybe')
        ? 'follow_up_recommended'
        : feedback
          ? 'completed_check_in'
          : 'pending_check_in';
    reliabilitySummary =
      'A resumed thread is a positive follow-through signal, but it still needs your judgment about whether the next step should be another date, a reset, or a clean close.';
    safetyNote =
      'Even when a conversation resumes, safety tools stay live. Use them before deepening the thread if the plan itself raised any concern.';
  } else if (feedback && (followUpInterest === 'yes' || followUpInterest === 'maybe')) {
    state = 'follow_up_recommended';
    label = 'Follow-up likely';
    title = 'Your private check-in points toward a next step';
    summary = `You already checked in privately on ${input.partnerName}, and your own answer suggests there may be a follow-up worth clarifying.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Draft the next message while the reflection is still fresh.',
      href: paths.messages,
    };
    reliabilityStatus = 'follow_up_recommended';
    reliabilitySummary =
      'Your saved reflection suggests there is still enough signal here to decide the next step deliberately instead of letting the thread drift.';
    safetyNote =
      'If the follow-up feels uncertain because of pressure, discomfort, or mixed logistics, use safety tools before you send anything.';
  } else if (feedback && followUpInterest === 'no' && conversationClosed) {
    state = 'closed_without_follow_up';
    label = 'Closed out';
    title = 'This thread looks finished from your side';
    summary = `Your private check-in is saved, you are not looking for another date right now, and the conversation with ${input.partnerName} is no longer active.`;
    nextAction = {
      label: 'Review matches',
      detail: 'Leave this thread alone and put your attention on live matches instead.',
      href: paths.matches,
    };
    reliabilityStatus = 'completed_check_in';
    reliabilitySummary =
      'You already closed the loop privately, so there is no need to force more motion here unless you want a clean closing message.';
    safetyNote =
      'If anything about the plan still deserves a report, you can do that even after deciding not to continue.';
  } else if (feedback) {
    state = 'reflection_saved';
    label = 'Reflection saved';
    title = 'Your private read is already on file';
    summary = `You already saved a private check-in for ${input.partnerName}, so the useful move now is turning that reflection into a deliberate next step.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Use chat only if you want to follow up, reschedule, or close things clearly.',
      href: paths.messages,
    };
    reliabilityStatus = 'completed_check_in';
    reliabilitySummary =
      'A saved private check-in is a strong follow-through signal because you closed the loop for yourself instead of leaving the experience undefined.';
    safetyNote =
      'Reflection stays private, and safety tools stay available even after you have already checked in.';
  } else if (stakeCompleted) {
    state = 'stake_completed_no_reflection';
    label = 'Reflection still missing';
    title = 'The trust layer finished, but your own read is still missing';
    summary = `There is already a completed Date Stakes trail for ${input.partnerName}, but you have not saved a private check-in yet.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Add the private check-in or ask Concierge to help you close the loop.',
      href: paths.messages,
    };
    reliabilityStatus = 'pending_check_in';
    reliabilitySummary =
      'The plan generated real follow-through signals, but your own private read is still the missing piece.';
    safetyNote =
      'A completed hold is not the same as a good or safe outcome. Use report or block tools if the experience deserves it.';
  } else if (conversationClosed) {
    state = 'closed_without_follow_up';
    label = 'Conversation closed';
    title = 'The thread is effectively closed';
    summary = `The conversation with ${input.partnerName} is no longer active, and there is no private follow-up saved yet.`;
    nextAction = {
      label: 'Review matches',
      detail:
        'Shift attention to other live conversations unless you still need a private note or safety report here.',
      href: paths.matches,
    };
    reliabilityStatus = 'cooled_after_plan';
    reliabilitySummary =
      'This looks like a closed loop without a saved reflection, which is a useful signal for Concierge but not a public judgment.';
    safetyNote =
      'You can still report, block, or save a private note even if the thread itself has already gone quiet.';
  } else if (cooledAfterPlan) {
    state = 'conversation_went_cold_after_plan';
    label = 'Momentum cooled';
    title = 'The scheduled time passed and the thread has gone quiet';
    summary = `The plan window with ${input.partnerName} has passed, and there is still no visible follow-up in chat or a saved private check-in.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Use Concierge if you want help deciding whether to revive this or leave it alone.',
      href: paths.messages,
    };
    reliabilityStatus = 'cooled_after_plan';
    reliabilitySummary =
      'No post-plan motion is visible yet, so the truthful read is that momentum cooled rather than assuming the date went well or badly.';
    safetyNote =
      'Quiet after a plan can still hide uncomfortable experiences. Use report or block tools if silence is not the whole story.';
  } else {
    state = 'reflection_available';
    label = 'Private check-in available';
    title = 'The scheduled time passed, so your own read matters now';
    summary = `The plan window with ${input.partnerName} has passed. Save a private check-in whenever you are ready, even if the date changed or never happened.`;
    nextAction = {
      label: 'Open messages',
      detail: 'Check in privately first, then decide whether chat still deserves your energy.',
      href: paths.messages,
    };
    reliabilityStatus = 'pending_check_in';
    reliabilitySummary =
      'The most useful missing signal right now is your own private check-in, not a guess about how the other person feels.';
    safetyNote =
      'Keep reflection private, and keep report or block tools visible if the plan itself raised any concern.';
  }

  const quickStarts = buildOutcomeQuickStarts(input.partnerName, state);
  const conciergeBrief = buildOutcomeConciergeBrief({
    partnerName: input.partnerName,
    state,
    summary,
    reliabilitySummary,
    reliabilityNotes,
    followUpInterest,
    privateNotes,
    plan,
    dateStake: input.dateStake,
    resumedConversation,
  });

  return {
    state,
    label,
    title,
    summary,
    notes,
    nextAction,
    quickStarts,
    reliabilityStatus,
    reliabilityLabel: reliabilityLabel(reliabilityStatus),
    reliabilitySummary,
    reliabilityNotes,
    privateNotes,
    visibilityNote:
      'This memory stays private to you and Verami guidance. It is not a public badge, score, or ranking.',
    safetyNote,
    conciergeBrief,
  };
}
