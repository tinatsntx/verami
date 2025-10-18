import { postJSON } from "./http";
import { sanitizeIntakeValue, type IntakeDraft } from "../schemas/intake";

export type ConciergeProfilerQuestion =
  | {
      id: string;
      kind: "single";
      text: string;
      choices: string[];
    }
  | {
      id: string;
      kind: "bestworst";
      text: string;
      choices: string[];
    }
  | {
      id: string;
      kind: "triad";
      text: string;
      choices: ["A", "B", "C"];
      cards?: Array<{
        id: string;
        displayName: string;
        summary?: string;
        distanceKm?: number;
      }>;
    };

export type ConciergeProfilerSlateCard = {
  id: string;
  displayName: string;
  summary?: string;
  score: number;
  extras?: Record<string, unknown>;
};

export type ConciergeProfilerTurn = {
  message: string;
  question?: ConciergeProfilerQuestion | null;
  slate?: ConciergeProfilerSlateCard[] | null;
  confidence: number;
  stateToken: string | null;
};

export type ConciergeProfilerAnswer =
  | { id: string; kind: "single"; choice: string }
  | { id: string; kind: "bestworst"; most: string; least: string }
  | { id: string; kind: "triad"; choice: "A" | "B" | "C" };

export async function postConciergeTurn(input: {
  sessionId: string;
  formData?: Record<string, unknown>;
  stateToken?: string | null;
  answer?: ConciergeProfilerAnswer;
  slatePick?: string;
}) {
  const payload = await postJSON<ConciergeProfilerTurn>("/v1/concierge/profiler/turn", input);
  return {
    message: payload.message,
    question: payload.question ?? null,
    slate: payload.slate ?? null,
    confidence: payload.confidence,
    stateToken: payload.stateToken ?? null
  };
}

export function buildProfilerFormPayload(draft: IntakeDraft): Record<string, unknown> {
  const sanitized = (sanitizeIntakeValue(draft) as IntakeDraft | undefined) ?? draft;

  const ageValues = [
    sanitized.preferences?.ageMin ?? undefined,
    sanitized.preferences?.ageMax ?? undefined
  ].filter((value): value is number => typeof value === "number");

  return {
    seeking: sanitized.basics?.genderIdentities ?? [],
    orientation: sanitized.basics?.sexualOrientations ?? [],
    relationshipIntent: sanitized.basics?.relationshipIntent,
    ageRange: ageValues.length === 2 ? ageValues : undefined,
    maxDistanceKm: sanitized.location?.willingToTravelKm,
    lifestyle: {
      smoking: sanitized.dealbreakers?.lifestyle?.smoking,
      drinking: sanitized.dealbreakers?.lifestyle?.drinking
    },
    dealbreakers: {
      lifestyle: {
        smoking: sanitized.dealbreakers?.lifestyle?.smoking,
        wantsKids: sanitized.dealbreakers?.lifestyle?.wantsKids
      }
    },
    preferences: {
      values: sanitized.preferences?.values,
      interests: sanitized.preferences?.interests
    },
    availability: sanitized.location?.availability,
    location: sanitized.location?.coordinates
      ? {
          latitude: sanitized.location.coordinates.latitude,
          longitude: sanitized.location.coordinates.longitude
        }
      : undefined
  };
}
