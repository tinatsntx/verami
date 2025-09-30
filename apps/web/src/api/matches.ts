import { postJSON } from "./http";

export type MatchSuggestion = {
  id: string;
  name: string;
  age: number;
  distance_km: number;
  score: number;
  brief: string;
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
