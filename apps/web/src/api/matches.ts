import { getJSON, postJSON, HttpError } from "./http";
import { readErrorEnvelope } from "./errorEnvelope";

export type MatchChatState = {
  matchId: string;
  youConfirmed: boolean;
  themConfirmed: boolean;
  canChat: boolean;
  chatOpenedAt: string | null;
  closesAt: string | null;
  windowClosed: boolean;
  lastMessage?: {
    body: string;
    senderId: string;
    createdAt: string;
  } | null;
};

export type MatchChatMessage = {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  isYou: boolean;
};

export type MatchSuggestion = {
  id: string;
  name: string;
  age: number;
  distance_km: number;
  brief: string;
  chat?: MatchChatState | null;
};

export type IntroDraft = {
  opener: string;
  plan: {
    day: string;
    window: string;
    vibe: string;
    area: string;
  };
};

type SuggestionsResponse = {
  ok: boolean;
  suggestions?: MatchSuggestion[];
};

type OpenersResponse = {
  ok: boolean;
  openers?: string[];
};

type IntroDraftResponse = {
  ok: boolean;
  draft?: IntroDraft;
};

export async function fetchMatchSuggestions(snapshot: unknown, yourName: string) {
  const payload = await postJSON<SuggestionsResponse>("/v1/matches/suggestions", {
    snapshot,
    yourName,
  });
  if (!payload.ok) {
    throw new Error("Unable to fetch match suggestions.");
  }
  return payload.suggestions ?? [];
}

export async function fetchMatchOpeners(yourName: string, theirName: string, brief: string) {
  const payload = await postJSON<OpenersResponse>("/v1/matches/openers", {
    yourName,
    theirName,
    brief,
  });
  if (!payload.ok) {
    throw new Error("Unable to fetch openers.");
  }
  return payload.openers ?? [];
}

export async function fetchIntroDraft(yourName: string, theirName: string, brief: string) {
  const payload = await postJSON<IntroDraftResponse>("/v1/matches/intro/draft", {
    yourName,
    theirName,
    brief,
  });
  if (!payload.ok || !payload.draft) {
    throw new Error("Unable to draft an intro.");
  }
  return payload.draft;
}

type ChatConsentResponse = {
  ok: boolean;
  chat: MatchChatState;
};

export async function confirmMatchChat(
  email: string,
  targetUserId: string,
  options?: { confirm?: boolean },
) {
  const payload = await postJSON<ChatConsentResponse>("/v1/matches/chat/consent", {
    email,
    targetUserId,
    confirm: options?.confirm ?? true,
  });
  if (!payload.ok) {
    throw new Error("Unable to update chat preference.");
  }
  return payload.chat;
}

type ChatMessagesResponse = {
  ok: boolean;
  chat: MatchChatState;
  messages: MatchChatMessage[];
};

// The server identifies the viewer from the session; no email goes in the request address.
export async function fetchMatchChatMessages(matchId: string, limit?: number) {
  const params = new URLSearchParams({ matchId });
  if (limit) {
    params.set("limit", String(limit));
  }
  const payload = await getJSON<ChatMessagesResponse>(`/v1/matches/chat/messages?${params.toString()}`);
  if (!payload.ok) {
    throw new Error("Unable to load chat messages.");
  }
  return payload;
}

type ChatMessageSendResponse = {
  ok: boolean;
  message: MatchChatMessage;
};

export type ChatMessageSendResult =
  | { ok: true; message: MatchChatMessage }
  | {
      ok: false;
      code: string;
      userMessage?: string;
      reasons?: string[];
      remediations?: string[];
      riskDecisionId?: string;
      retryAfterSeconds?: number;
      signalId?: string;
    };

export async function sendMatchChatMessage(
  email: string,
  matchId: string,
  body: string,
  options?: {
    riskAcknowledged?: boolean;
    riskDecisionId?: string;
  },
): Promise<ChatMessageSendResult> {
  try {
    const payload = await postJSON<ChatMessageSendResponse>("/v1/matches/chat/messages", {
      email,
      matchId,
      body,
      riskAcknowledged: options?.riskAcknowledged,
      riskDecisionId: options?.riskDecisionId,
    });
    if (!payload.ok) {
      return { ok: false, code: "unknown_error" };
    }
    return { ok: true, message: payload.message };
  } catch (error) {
    if (error instanceof HttpError) {
      const envelope = await readErrorEnvelope(error);
      if (envelope?.code) {
        return {
          ok: false,
          code: envelope.code,
          userMessage: typeof envelope.message === "string" ? envelope.message : undefined,
          reasons: Array.isArray(envelope.details?.reasons) ? (envelope.details?.reasons as string[]) : undefined,
          remediations: Array.isArray(envelope.details?.remediations)
            ? (envelope.details?.remediations as string[])
            : undefined,
          riskDecisionId:
            typeof envelope.details?.riskDecisionId === "string"
              ? (envelope.details?.riskDecisionId as string)
              : undefined,
          retryAfterSeconds:
            typeof envelope.details?.retryAfterSeconds === "number"
              ? (envelope.details?.retryAfterSeconds as number)
              : undefined
        };
      }
      let data: any = null;
      try {
        data = await error.response.json();
      } catch {
        data = null;
      }
      if (data && typeof data === "object") {
        const code = data.code || (typeof data.error === "string" ? data.error : null);
        if (code) {
          return {
            ok: false,
            code: String(code),
            userMessage: typeof data.userMessage === "string" ? data.userMessage : undefined,
            reasons: Array.isArray(data.reasons) ? data.reasons : undefined,
            remediations: Array.isArray(data.remediations) ? data.remediations : undefined,
            riskDecisionId: typeof data.riskDecisionId === "string" ? data.riskDecisionId : undefined,
            retryAfterSeconds:
              typeof data.retryAfterSeconds === "number" ? data.retryAfterSeconds : undefined,
            signalId: typeof data.signalId === "string" ? data.signalId : undefined
          };
        }
      }
    }
    throw error;
  }
}
