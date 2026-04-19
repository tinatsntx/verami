import type {
  DashboardWarmIntroPacket,
  DashboardWarmIntroResolutionStatus,
} from '../api/dashboard';

export type IntroResolutionTone = 'neutral' | 'positive' | 'warning' | 'muted';

export type IntroResolutionModel = {
  status: DashboardWarmIntroResolutionStatus;
  tone: IntroResolutionTone;
  badgeLabel: string;
  title: string;
  summary: string;
  detail: string | null;
};

export type IntroResolutionConciergePrompt = {
  mode: 'coach' | 'comms' | 'planner' | 'profile';
  prompt: string;
} | null;

function hasViewedIntro(packet: DashboardWarmIntroPacket): boolean {
  return Boolean(packet.viewerState.viewedAt);
}

export function buildIntroResolutionModel(
  packet: DashboardWarmIntroPacket,
  options?: {
    partnerName?: string | null;
  },
): IntroResolutionModel {
  const partnerName = options?.partnerName?.trim() || 'this match';
  const { resolution } = packet;

  if (resolution.status === 'opener_sent_or_chat_started') {
    return {
      status: resolution.status,
      tone: 'positive',
      badgeLabel: 'Chat started',
      title: `The introduction with ${partnerName} is live`,
      summary: `A real opener or chat thread is already on file, so the next step is keeping the conversation warm instead of re-resolving the intro.`,
      detail: resolution.conversationStartedAt
        ? `Conversation activity started around ${new Date(resolution.conversationStartedAt).toLocaleString()}.`
        : 'Conversation activity already exists on this match.',
    };
  }

  if (resolution.status === 'opener_ready' || resolution.status === 'intro_mutual_interest') {
    return {
      status: resolution.status,
      tone: 'positive',
      badgeLabel: 'Opener ready',
      title: `${partnerName} looks ready for a first move`,
      summary: `Mutual interest is on file, so the next useful step is one easy opener rather than more waiting.`,
      detail: 'Keep it low-pressure, grounded in the intro guidance, and easy to answer.',
    };
  }

  if (resolution.status === 'intro_help_requested') {
    return {
      status: resolution.status,
      tone: 'positive',
      badgeLabel: 'Concierge help requested',
      title: `Opening help is queued for ${partnerName}`,
      summary: `You asked Verami to help shape the first move. The draft stays assistive only until you decide what to send through the existing chat path.`,
      detail: resolution.mutualInterest
        ? 'Mutual interest is already on file, so the opener is the real blocker now.'
        : 'You can still use the warm intro guidance while the other member’s response settles.',
    };
  }

  if (resolution.status === 'intro_waiting_on_other_member') {
    return {
      status: resolution.status,
      tone: 'neutral',
      badgeLabel: 'Waiting on them',
      title: `${partnerName} still needs to respond`,
      summary: `Your intro response is already saved. The next blocker sits with ${partnerName}, so you do not need to force a bigger move yet.`,
      detail: resolution.otherMemberViewedAt
        ? `${partnerName} has seen the intro but has not sent a next-step signal yet.`
        : `${partnerName} has not responded to the live intro yet.`,
    };
  }

  if (resolution.status === 'intro_passed') {
    return {
      status: resolution.status,
      tone: 'muted',
      badgeLabel: 'Passed',
      title: `This intro with ${partnerName} is closed`,
      summary: 'A pass is on file, so this should stay closed instead of being nudged back open.',
      detail:
        packet.viewerState.responseIntent === 'pass'
          ? 'You passed on this intro.'
          : `${partnerName} did not take this intro forward.`,
    };
  }

  if (resolution.status === 'intro_closed') {
    const detail =
      resolution.closedReason === 'not_now'
        ? 'The latest saved signal is not now, so the correct move is to leave it parked until timing changes.'
        : resolution.closedReason === 'archived'
          ? 'This intro packet is no longer the live member-facing path.'
          : 'This intro is no longer active for member follow-through.';
    return {
      status: resolution.status,
      tone: 'muted',
      badgeLabel: 'Closed for now',
      title: `This intro with ${partnerName} is paused`,
      summary: 'The intro is no longer in a live opener state, so there is no pressure to keep pushing it forward.',
      detail,
    };
  }

  const pendingBadge = hasViewedIntro(packet) ? 'Response needed' : 'New intro';
  return {
    status: resolution.status,
    tone: 'neutral',
    badgeLabel: pendingBadge,
    title: `Decide what you want with ${partnerName}`,
    summary: resolution.otherMemberResponded
      ? `${partnerName} has already responded, so your next-step signal is what decides whether this becomes a mutual opener moment.`
      : `Review the intro guidance for ${partnerName} and choose the next step that feels honest for you.`,
    detail: hasViewedIntro(packet)
      ? 'Choose interested, help me open, not now, or pass.'
      : 'Read the intro first, then save the next step that matches your real intent.',
  };
}

export function buildIntroResolutionConciergePrompt(
  packet: DashboardWarmIntroPacket,
  options?: {
    partnerName?: string | null;
  },
): IntroResolutionConciergePrompt {
  const partnerName = options?.partnerName?.trim() || 'this match';
  const status = packet.resolution.status;

  if (status === 'intro_help_requested') {
    return {
      mode: 'comms',
      prompt: `Help me open with ${partnerName}. Keep it low-pressure, honest, and grounded in the warm intro guidance.`,
    };
  }

  if (status === 'opener_ready' || status === 'intro_mutual_interest') {
    return {
      mode: 'comms',
      prompt: `Help me write the first opener to ${partnerName} now that mutual interest is on file. Keep it warm, simple, and easy to answer.`,
    };
  }

  if (status === 'opener_sent_or_chat_started') {
    return {
      mode: 'comms',
      prompt: `Help me build on the opening move with ${partnerName} now that chat is live. Keep the momentum easy and specific.`,
    };
  }

  if (status === 'intro_waiting_on_other_member') {
    return {
      mode: 'coach',
      prompt: `Help me decide how to handle the wait with ${partnerName} now that I’ve already responded to the intro.`,
    };
  }

  return null;
}
