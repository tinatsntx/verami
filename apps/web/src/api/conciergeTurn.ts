import { postJSON } from "./http";
import type { ConciergeProfilerQuestion, ConciergeProfilerSlateCard } from "./conciergeProfiler";

export type ConciergeTurnAnswerValue =
  | { kind: "single"; choice: string }
  | { kind: "bestworst"; most: string; least: string }
  | { kind: "triad"; choice: "A" | "B" | "C" };

export type ConciergeTurnEvent =
  | { type: "start" }
  | { type: "skip"; questionId: string }
  | { type: "answer"; questionId: string; value: ConciergeTurnAnswerValue };

export type ConciergeTurnFollowUp = {
  id: string;
  text: string;
  kind: ConciergeProfilerQuestion["kind"];
};

export type ConciergeTurn =
  | { type: "question"; question: ConciergeProfilerQuestion }
  | { type: "slate"; slate: ConciergeProfilerSlateCard[] }
  | { type: "done"; snapshot: Record<string, unknown>; slate?: ConciergeProfilerSlateCard[] | null; explanations?: string[] };

export type ConciergeTurnResponse = {
  stateToken: string | null;
  confidence?: {
    overall?: number;
    byDimension?: Record<string, number>;
  } | null;
  missingSignals?: string[];
  followUps?: ConciergeTurnFollowUp[];
  turn: ConciergeTurn;
  requestId?: string | null;
};

export async function postConciergeTurn(
  event: ConciergeTurnEvent,
  stateToken?: string | null,
  metadata?: Record<string, unknown>
) {
  const body: Record<string, unknown> = {
    event
  };
  if (stateToken) {
    body.stateToken = stateToken;
  }
  if (metadata) {
    body.metadata = metadata;
  }
  return postJSON<ConciergeTurnResponse>("/v1/concierge/turn", body);
}
