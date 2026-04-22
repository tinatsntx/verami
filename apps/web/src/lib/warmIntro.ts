import type {
  DashboardWarmIntroPacket,
  DashboardWarmIntroResponseIntent,
  DashboardWarmIntroLifecycleStatus,
} from '../api/dashboard';

export type WarmIntroResponseTone = 'neutral' | 'positive' | 'warning' | 'muted';

export type WarmIntroResponseModel = {
  status: DashboardWarmIntroLifecycleStatus;
  tone: WarmIntroResponseTone;
  badgeLabel: string;
  summary: string;
  canRespond: boolean;
  responseLabel: string | null;
};

export function formatWarmIntroResponseIntent(
  intent: DashboardWarmIntroResponseIntent | null,
): string | null {
  if (intent === 'interested') {
    return 'Interested';
  }
  if (intent === 'need_help') {
    return 'Help me open';
  }
  if (intent === 'not_now') {
    return 'Not now';
  }
  if (intent === 'pass') {
    return 'Passed';
  }
  return null;
}

export function buildWarmIntroResponseModel(
  packet: DashboardWarmIntroPacket,
  options?: {
    partnerName?: string | null;
  },
): WarmIntroResponseModel {
  const partnerName = options?.partnerName?.trim() || 'this match';
  const status = packet.viewerState.lifecycleStatus;

  if (status === 'intro_interested') {
    return {
      status,
      tone: 'positive',
      badgeLabel: 'Interested',
      summary: `You marked ${partnerName} as worth pursuing. The next step is opening the conversation or letting concierge help shape it.`,
      canRespond: false,
      responseLabel: formatWarmIntroResponseIntent(packet.viewerState.responseIntent),
    };
  }

  if (status === 'intro_need_help') {
    return {
      status,
      tone: 'positive',
      badgeLabel: 'Concierge help requested',
      summary: `You asked concierge to help open with ${partnerName}. Your intro stays private until you decide what to send through an existing channel.`,
      canRespond: false,
      responseLabel: formatWarmIntroResponseIntent(packet.viewerState.responseIntent),
    };
  }

  if (status === 'intro_not_now') {
    return {
      status,
      tone: 'warning',
      badgeLabel: 'Revisit later',
      summary: `You said not now for ${partnerName}. This intro can stay parked until the timing feels better.`,
      canRespond: true,
      responseLabel: formatWarmIntroResponseIntent(packet.viewerState.responseIntent),
    };
  }

  if (status === 'intro_pass') {
    return {
      status,
      tone: 'muted',
      badgeLabel: 'Passed',
      summary: `You passed on ${partnerName}. This intro should stay archived unless you intentionally revisit it later.`,
      canRespond: true,
      responseLabel: formatWarmIntroResponseIntent(packet.viewerState.responseIntent),
    };
  }

  if (status === 'intro_archived') {
    return {
      status,
      tone: 'muted',
      badgeLabel: 'Archived',
      summary: 'This intro is no longer active for member follow-up.',
      canRespond: false,
      responseLabel: formatWarmIntroResponseIntent(packet.viewerState.responseIntent),
    };
  }

  if (status === 'intro_response_needed') {
    return {
      status,
      tone: 'neutral',
      badgeLabel: 'Choose your next step',
      summary: `You’ve seen this intro for ${partnerName}. Let Verami know whether you want to open, need help, want to pause, or want to pass.`,
      canRespond: true,
      responseLabel: null,
    };
  }

  return {
    status,
    tone: 'neutral',
    badgeLabel: 'New intro',
    summary: `Review the intro for ${partnerName} and choose the next step that feels honest for you.`,
    canRespond: true,
    responseLabel: null,
  };
}
