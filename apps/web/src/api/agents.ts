import { postMemberJSON } from './http';

export type AgentSuggestionType = 'why_match' | 'opener' | 'nudge' | 'date_plan';
export type AgentSuggestionSurface = 'discovery' | 'inbox' | 'post_match';

export type AgentSuggestion = {
  id: string;
  type: AgentSuggestionType;
  text: string;
  rationales: string[];
  trackingId: string;
  requiresConfirm: boolean;
  createdAt: string;
};

export type ConciergeSuggestionsResponse = {
  ok: true;
  enabled: boolean;
  mode: 'off' | 'discovery' | 'inbox' | 'post_match' | 'all';
  requiresConfirm: boolean;
  suggestions: AgentSuggestion[];
};

export type SentinelRiskDecision = {
  ok: true;
  mode: 'off' | 'observe' | 'enforce';
  action: 'message' | 'photo' | 'account_change' | 'link' | 'profile';
  decision: 'allow' | 'challenge' | 'block';
  enforced: boolean;
  reasons: string[];
  remediations: string[];
  cooldownSeconds: number | null;
  riskDecisionId: string;
  createdAt: string;
};

export function fetchAgentSuggestions(payload: {
  surface: AgentSuggestionSurface;
  matchId?: string;
  partnerName?: string;
  lastMessage?: string | null;
  profile?: {
    interests?: string[];
    values?: string[];
    chemistryTags?: string[];
  };
  types?: AgentSuggestionType[];
}) {
  return postMemberJSON<ConciergeSuggestionsResponse>('/agent/concierge/suggestions', payload);
}

export function sendAgentFeedback(payload: {
  trackingId: string;
  suggestionId?: string;
  outcome: 'accepted' | 'edited' | 'rejected' | 'ignored' | 'sent';
  reason?: string;
}) {
  return postMemberJSON<{
    ok: true;
    feedback: {
      id: string;
      suggestionId: string | null;
      trackingId: string;
      outcome: string;
      createdAt: string;
    };
  }>('/agent/concierge/feedback', payload);
}

export function evaluateSentinelRisk(payload: {
  action: 'message' | 'photo' | 'account_change' | 'link' | 'profile';
  text?: string;
  urls?: string[];
  context?: Record<string, unknown>;
}) {
  return postMemberJSON<SentinelRiskDecision>('/agent/sentinel/risk/evaluate', payload);
}

export function recordRiskInterstitial(payload: {
  action: 'shown' | 'bypassed';
  riskDecisionId: string;
}) {
  return postMemberJSON<{ ok: true; recorded: true }>('/agent/sentinel/risk/evaluate', {
    action: 'message',
    interstitialAction: payload.action,
    riskDecisionId: payload.riskDecisionId,
  });
}
