import type {
  DashboardMatchPlan,
  DashboardSummary,
  DashboardWarmIntroPacket,
} from '../api/dashboard';

export type ConversationMomentumState =
  | 'opener_ready'
  | 'opener_sent_waiting'
  | 'reply_received'
  | 'early_exchange_building'
  | 'meaningful_exchange_active'
  | 'momentum_at_risk'
  | 'reengagement_ready'
  | 'planning_ready'
  | 'conversation_quiet'
  | 'conversation_closed';

export type ConversationMomentumFlag =
  | 'awaiting_other_person'
  | 'your_turn_to_reply'
  | 'concierge_help_recommended'
  | 'safe_to_nudge'
  | 'plan_path_available';

export type ConversationMomentumQuickStart = {
  key: string;
  label: string;
  prompt: string;
  mode: 'coach' | 'comms' | 'planner' | 'profile';
};

export type ConversationMomentumAction = {
  label: string;
  detail: string;
  href: string | null;
};

export type ConversationMomentumTone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate';

export type ConversationMomentumModel = {
  state: ConversationMomentumState;
  label: string;
  title: string;
  summary: string;
  flags: ConversationMomentumFlag[];
  notes: string[];
  nextAction: ConversationMomentumAction | null;
  quickStarts: ConversationMomentumQuickStart[];
};

export type ConversationMomentumWarmIntro = {
  openerReady?: boolean;
  openerSentOrChatStarted?: boolean;
  viewerAskedForHelp?: boolean;
};

type ConversationMomentumPaths = {
  matches: string;
  messages: string | null;
};

export type ConversationMomentumInput = {
  partnerName: string;
  matchId?: string | null;
  conversation?: {
    status?: string | null;
    createdAt?: string | null;
    chatOpenedAt?: string | null;
    introWindowClosed?: boolean;
    unread?: boolean;
    lastMessageAt?: string | null;
    lastMessageIsYou?: boolean | null;
    messageCount?: number | null;
    viewerMessageCount?: number | null;
    otherMemberMessageCount?: number | null;
  } | null;
  warmIntro?: ConversationMomentumWarmIntro | null;
  plan?: Pick<DashboardMatchPlan, 'status' | 'isPast'> | null;
  dateStake?: DashboardSummary['messages']['matches'][number]['dateStake'];
  safetyHold?: boolean;
  paths?: Partial<ConversationMomentumPaths>;
};

const DEFAULT_PATHS: ConversationMomentumPaths = {
  matches: '/dashboard/matches',
  messages: '/dashboard/messages?tab=matches',
};

const MOMENTUM_AT_RISK_DAYS = 2;
const REENGAGEMENT_DAYS = 4;

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

function isOlderThan(value: string | null | undefined, days: number): boolean {
  if (!value) {
    return false;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  const diffDays = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= days;
}

function buildPaths(input: ConversationMomentumInput): ConversationMomentumPaths {
  const encodedMatchId = input.matchId ? encodeURIComponent(input.matchId) : null;
  const defaultMessages = encodedMatchId
    ? `${DEFAULT_PATHS.messages}&matchId=${encodedMatchId}`
    : DEFAULT_PATHS.messages;

  const matches =
    input.paths && 'matches' in input.paths
      ? input.paths.matches === undefined
        ? DEFAULT_PATHS.matches
        : input.paths.matches
      : DEFAULT_PATHS.matches;
  const messages =
    input.paths && 'messages' in input.paths
      ? input.paths.messages === undefined
        ? defaultMessages
        : input.paths.messages
      : defaultMessages;

  return {
    matches,
    messages,
  };
}

export function buildConversationMomentumWarmIntro(
  packet: DashboardWarmIntroPacket | null | undefined,
): ConversationMomentumWarmIntro | null {
  if (!packet) {
    return null;
  }
  return {
    openerReady: packet.resolution.openerReady,
    openerSentOrChatStarted: packet.resolution.openerSentOrChatStarted,
    viewerAskedForHelp: packet.resolution.viewerAskedForHelp,
  };
}

export function conversationMomentumPriority(state: ConversationMomentumState): number {
  switch (state) {
    case 'reply_received':
      return 100;
    case 'momentum_at_risk':
      return 95;
    case 'planning_ready':
      return 90;
    case 'reengagement_ready':
      return 85;
    case 'opener_ready':
      return 80;
    case 'meaningful_exchange_active':
      return 65;
    case 'early_exchange_building':
      return 55;
    case 'opener_sent_waiting':
      return 40;
    case 'conversation_quiet':
      return 20;
    case 'conversation_closed':
      return 0;
    default:
      return 0;
  }
}

export function conversationMomentumTone(state: ConversationMomentumState): ConversationMomentumTone {
  switch (state) {
    case 'planning_ready':
    case 'meaningful_exchange_active':
      return 'emerald';
    case 'momentum_at_risk':
    case 'reengagement_ready':
      return 'amber';
    case 'conversation_closed':
      return 'rose';
    case 'opener_sent_waiting':
    case 'conversation_quiet':
      return 'slate';
    default:
      return 'indigo';
  }
}

function buildNotes(flags: ConversationMomentumFlag[]): string[] {
  return flags.map((flag) => {
    switch (flag) {
      case 'awaiting_other_person':
        return 'Your last message is already in the thread, so the next move is patience unless the conversation starts cooling.';
      case 'your_turn_to_reply':
        return 'Their message is already waiting on you, so a timely reply matters more than a perfect one.';
      case 'concierge_help_recommended':
        return 'Concierge can help shape the next move without sending anything automatically.';
      case 'safe_to_nudge':
        return 'A light, low-pressure follow-up is reasonable if you still want to keep this thread alive.';
      case 'plan_path_available':
        return 'There is enough live signal here to suggest one simple public plan.';
      default:
        return '';
    }
  });
}

function buildQuickStarts(
  partnerName: string,
  state: ConversationMomentumState,
): ConversationMomentumQuickStart[] {
  switch (state) {
    case 'opener_ready':
      return [
        {
          key: 'draft_opener',
          label: 'Draft an opener',
          prompt: `Help me send the first message to ${partnerName} in a way that feels warm, low-pressure, and easy to answer.`,
          mode: 'comms',
        },
        {
          key: 'easy_question',
          label: 'Ask one easy question',
          prompt: `Give me one easy opening question I can send to ${partnerName} so the conversation starts naturally.`,
          mode: 'comms',
        },
      ];
    case 'opener_sent_waiting':
      return [
        {
          key: 'backup_follow_up',
          label: 'Write a backup follow-up',
          prompt: `Draft one backup follow-up I could send to ${partnerName} later if the thread stays quiet, but keep it low-pressure and brief.`,
          mode: 'comms',
        },
        {
          key: 'wait_or_nudge',
          label: 'Decide whether to wait',
          prompt: `Help me decide whether I should wait or send a follow-up to ${partnerName} if the thread stays quiet.`,
          mode: 'coach',
        },
      ];
    case 'reply_received':
      return [
        {
          key: 'draft_reply',
          label: 'Draft a reply',
          prompt: `Help me reply to ${partnerName} in a way that feels timely, warm, and easy to continue.`,
          mode: 'comms',
        },
        {
          key: 'better_follow_up',
          label: 'Ask a better follow-up',
          prompt: `Suggest one better follow-up message I can send to ${partnerName} so the conversation keeps moving naturally.`,
          mode: 'comms',
        },
      ];
    case 'early_exchange_building':
      return [
        {
          key: 'build_momentum',
          label: 'Build momentum',
          prompt: `Help me move the conversation with ${partnerName} from polite back-and-forth into something warmer and more memorable.`,
          mode: 'comms',
        },
        {
          key: 'deeper_question',
          label: 'Ask a deeper question',
          prompt: `Give me one question for ${partnerName} that builds a more meaningful exchange without forcing a date too early.`,
          mode: 'comms',
        },
      ];
    case 'meaningful_exchange_active':
      return [
        {
          key: 'keep_it_warm',
          label: 'Keep it warm',
          prompt: `Help me keep the momentum with ${partnerName} warm without sounding rehearsed or too intense.`,
          mode: 'comms',
        },
        {
          key: 'simple_plan_idea',
          label: 'Suggest one plan idea',
          prompt: `Give me one low-pressure public first-date idea I can suggest to ${partnerName} from this thread.`,
          mode: 'planner',
        },
      ];
    case 'momentum_at_risk':
      return [
        {
          key: 'low_pressure_follow_up',
          label: 'Write a low-pressure follow-up',
          prompt: `Write one low-pressure follow-up I can send to ${partnerName} so the conversation does not cool off completely.`,
          mode: 'comms',
        },
        {
          key: 'nudge_or_pause',
          label: 'Decide whether to pause',
          prompt: `Help me decide whether I should nudge ${partnerName} or leave the thread alone for now.`,
          mode: 'coach',
        },
      ];
    case 'reengagement_ready':
      return [
        {
          key: 'gentle_reopen',
          label: 'Revive gently',
          prompt: `Write a gentle re-open I can send to ${partnerName} if I decide this match is still worth reviving.`,
          mode: 'comms',
        },
        {
          key: 'is_it_worth_it',
          label: 'Decide if it is worth reviving',
          prompt: `Help me decide whether this conversation with ${partnerName} is still worth reviving or whether I should let it rest.`,
          mode: 'coach',
        },
      ];
    case 'planning_ready':
      return [
        {
          key: 'move_into_plan',
          label: 'Move chat into a plan',
          prompt: `Help me move the conversation with ${partnerName} toward one simple public plan and a message I can actually send.`,
          mode: 'planner',
        },
        {
          key: 'suggest_timing',
          label: 'Suggest timing',
          prompt: `Help me suggest timing to ${partnerName} for a simple first date in a way that feels easy to answer.`,
          mode: 'planner',
        },
        {
          key: 'confirm_details',
          label: 'Confirm details clearly',
          prompt: `Help me confirm the next-step details with ${partnerName} so the plan stays clear and easy to follow through on.`,
          mode: 'planner',
        },
      ];
    case 'conversation_quiet':
      return [
        {
          key: 'read_the_stall',
          label: 'Read the stall',
          prompt: `Help me understand why the conversation with ${partnerName} feels quiet and what my best next move actually is.`,
          mode: 'coach',
        },
      ];
    case 'conversation_closed':
      return [];
    default:
      return [];
  }
}

export function buildConversationMomentumModel(
  input: ConversationMomentumInput,
): ConversationMomentumModel {
  const paths = buildPaths(input);
  const conversation = input.conversation ?? null;
  const status = normalizeStatus(conversation?.status);
  const introWindowClosed = Boolean(conversation?.introWindowClosed);

  let viewerMessageCount = Math.max(0, conversation?.viewerMessageCount ?? 0);
  let otherMemberMessageCount = Math.max(0, conversation?.otherMemberMessageCount ?? 0);
  const inferredLastMessageIsYou =
    conversation?.lastMessageIsYou ??
    (conversation?.unread === true ? false : conversation?.unread === false && conversation?.lastMessageAt ? true : null);
  let messageCount = Math.max(
    0,
    conversation?.messageCount ?? viewerMessageCount + otherMemberMessageCount,
  );

  if (messageCount === 0 && conversation?.lastMessageAt) {
    messageCount = 1;
  }
  if (messageCount > 0 && viewerMessageCount === 0 && otherMemberMessageCount === 0) {
    if (inferredLastMessageIsYou === true) {
      viewerMessageCount = 1;
    } else if (inferredLastMessageIsYou === false) {
      otherMemberMessageCount = 1;
    }
  }

  const hasLivePlan = Boolean(input.plan && !input.plan.isPast);
  const stakeStatus = normalizeStatus(input.dateStake?.status);
  const stakeActive = ['PENDING', 'AUTHORIZED', 'RELEASED_ONE', 'RELEASED_BOTH'].includes(
    stakeStatus,
  );
  const hasReciprocalExchange = viewerMessageCount > 0 && otherMemberMessageCount > 0;
  const lastMessageAt =
    conversation?.lastMessageAt ?? conversation?.chatOpenedAt ?? conversation?.createdAt ?? null;
  const lastMessageIsYou = inferredLastMessageIsYou;
  const quietEnoughForRisk = isOlderThan(lastMessageAt, MOMENTUM_AT_RISK_DAYS);
  const quietEnoughForReengagement = isOlderThan(lastMessageAt, REENGAGEMENT_DAYS);
  const chatStillOpen =
    status === 'CHAT_OPEN' || (!status.length && Boolean(conversation?.chatOpenedAt));
  const conversationClosed =
    ['CLOSED', 'EXPIRED', 'ARCHIVED', 'DECLINED'].includes(status) ||
    (introWindowClosed && messageCount === 0);
  const planPathAvailable =
    !conversationClosed &&
    chatStillOpen &&
    !introWindowClosed &&
    (hasLivePlan || stakeActive || (hasReciprocalExchange && messageCount >= 3 && !quietEnoughForReengagement));
  const awaitingOtherPerson = messageCount > 0 && lastMessageIsYou === true;
  const yourTurnToReply = messageCount > 0 && lastMessageIsYou === false;
  const safeToNudge =
    !input.safetyHold &&
    chatStillOpen &&
    !introWindowClosed &&
    !conversationClosed &&
    !hasLivePlan &&
    !stakeActive;

  let state: ConversationMomentumState;
  if (conversationClosed) {
    state = 'conversation_closed';
  } else if (messageCount === 0) {
    state =
      input.warmIntro?.openerReady || chatStillOpen ? 'opener_ready' : 'conversation_quiet';
  } else if (quietEnoughForReengagement) {
    state = safeToNudge ? 'reengagement_ready' : 'conversation_quiet';
  } else if (planPathAvailable) {
    state = 'planning_ready';
  } else if (yourTurnToReply && (conversation?.unread || !quietEnoughForRisk)) {
    state = quietEnoughForRisk ? 'momentum_at_risk' : 'reply_received';
  } else if (awaitingOtherPerson && !hasReciprocalExchange) {
    state = quietEnoughForRisk ? 'momentum_at_risk' : 'opener_sent_waiting';
  } else if (hasReciprocalExchange && messageCount >= 4) {
    state = quietEnoughForRisk ? 'momentum_at_risk' : 'meaningful_exchange_active';
  } else if (hasReciprocalExchange) {
    state = 'early_exchange_building';
  } else if (quietEnoughForRisk) {
    state = 'momentum_at_risk';
  } else if (input.warmIntro?.openerSentOrChatStarted && awaitingOtherPerson) {
    state = 'opener_sent_waiting';
  } else {
    state = 'conversation_quiet';
  }

  const flags: ConversationMomentumFlag[] = [];
  if (awaitingOtherPerson) {
    flags.push('awaiting_other_person');
  }
  if (yourTurnToReply) {
    flags.push('your_turn_to_reply');
  }
  if (safeToNudge && ['momentum_at_risk', 'reengagement_ready'].includes(state)) {
    flags.push('safe_to_nudge');
  }
  if (planPathAvailable) {
    flags.push('plan_path_available');
  }
  if (
    input.warmIntro?.viewerAskedForHelp ||
    ['opener_ready', 'reply_received', 'momentum_at_risk', 'reengagement_ready', 'planning_ready'].includes(
      state,
    )
  ) {
    flags.push('concierge_help_recommended');
  }

  const nextAction: ConversationMomentumAction | null = conversationClosed
    ? {
        label: 'View matches',
        detail: 'This thread is no longer live, so your next useful move is elsewhere.',
        href: paths.matches,
      }
    : paths.messages
      ? {
          label: 'Open messages',
          detail:
            state === 'planning_ready'
              ? 'Keep the live thread in one place while you suggest the next real step.'
              : 'Open the live thread and keep the next move grounded in what already happened.',
          href: paths.messages,
        }
      : null;

  let title = 'Conversation momentum';
  let summary = 'The thread is live, but the next step still needs a little more signal.';
  switch (state) {
    case 'opener_ready':
      title = 'The opener is the next real move';
      summary = `This conversation is ready for one easy first message to ${input.partnerName}. Keep it warm, low-pressure, and easy to answer.`;
      break;
    case 'opener_sent_waiting':
      title = 'You already opened the thread';
      summary = `You already sent the opener to ${input.partnerName}. Let them answer before you add more unless the thread starts cooling.`;
      break;
    case 'reply_received':
      title = `${input.partnerName} already replied`;
      summary = `The latest live message came from ${input.partnerName}, so a timely reply matters more than polishing every line.`;
      break;
    case 'early_exchange_building':
      title = 'The exchange is building';
      summary = `The conversation with ${input.partnerName} has started, but it still needs one or two better turns before it becomes a real-world plan.`;
      break;
    case 'meaningful_exchange_active':
      title = 'The thread already has real momentum';
      summary = `This exchange with ${input.partnerName} is reciprocal and still warm. Keep it specific and easy rather than letting it drift back into vague chat.`;
      break;
    case 'momentum_at_risk':
      title = 'Momentum is starting to cool';
      summary = `This thread is close to stalling. One low-pressure follow-up can help if you still want to keep the conversation with ${input.partnerName} alive.`;
      break;
    case 'reengagement_ready':
      title = 'Decide whether to re-open it';
      summary = `This conversation has gone quiet long enough that the next move should be deliberate: one gentle re-open or a clean decision to let it rest.`;
      break;
    case 'planning_ready':
      title = 'The thread is ready for a concrete next step';
      summary = `There is enough live signal here to suggest one simple public plan with ${input.partnerName} instead of more vague back-and-forth.`;
      break;
    case 'conversation_quiet':
      title = 'This thread is quiet right now';
      summary = `There is not enough live motion to treat this conversation as active right now, so stay light and deliberate if you come back to it.`;
      break;
    case 'conversation_closed':
      title = 'This intro is no longer live';
      summary = 'The intro window closed before it became a live conversation, so this thread should not drive your next step.';
      break;
  }

  return {
    state,
    label:
      state === 'opener_ready'
        ? 'Opener ready'
        : state === 'opener_sent_waiting'
          ? 'Waiting on them'
          : state === 'reply_received'
            ? 'Reply received'
            : state === 'early_exchange_building'
              ? 'Exchange building'
              : state === 'meaningful_exchange_active'
                ? 'Momentum active'
                : state === 'momentum_at_risk'
                  ? 'Momentum at risk'
                  : state === 'reengagement_ready'
                    ? 'Re-engagement ready'
                    : state === 'planning_ready'
                      ? 'Planning ready'
                      : state === 'conversation_quiet'
                        ? 'Conversation quiet'
                        : 'Conversation closed',
    title,
    summary,
    flags,
    notes: buildNotes(flags).filter(Boolean),
    nextAction,
    quickStarts: buildQuickStarts(input.partnerName, state),
  };
}
