import { postJSON } from "./http";
import { sanitizeIntakeValue, type IntakeDraft } from "../schemas/intake";

type ConciergeProfilerQuestionBase = {
  id: string;
  text: string;
  dealbreaker?: boolean;
  estimatedSeconds?: number;
  optional?: boolean;
};

export type ConciergeProfilerQuestion =
  | (ConciergeProfilerQuestionBase & {
      kind: "single";
      choices: string[];
    })
  | (ConciergeProfilerQuestionBase & {
      kind: "bestworst";
      choices: string[];
    })
  | (ConciergeProfilerQuestionBase & {
      kind: "triad";
      choices: ["A", "B", "C"];
      cards?: Array<{
        id: string;
        displayName: string;
        summary?: string;
        age?: number;
        photoUrl?: string;
        distanceKm?: number;
        distanceMiles?: number;
        whyYoureSeeingThis?: string[];
      }>;
    });

export type ConciergeProfilerSlateCard = {
  id: string;
  displayName: string;
  summary?: string;
  age?: number;
  photoUrl?: string;
  distanceKm?: number;
  distanceMiles?: number;
  whyYoureSeeingThis?: string[];
};

export type ConciergeProfilerTurn = {
  message: string;
  question?: ConciergeProfilerQuestion | null;
  slate?: ConciergeProfilerSlateCard[] | null;
  stateToken: string | null;
  meta?: {
    confidence?: number;
    askedQuestions?: number;
    flowClosed?: boolean;
    [key: string]: unknown;
  } | null;
};

export type ConciergeProfilerAnswer =
  | { id: string; kind: "single"; choice: string }
  | { id: string; kind: "bestworst"; most: string; least: string }
  | { id: string; kind: "triad"; choice: "A" | "B" | "C" };

type TurnRequest = {
  sessionId: string;
  stateToken?: string | null;
  answer?: ConciergeProfilerAnswer;
  slatePick?: string;
  skipQuestionId?: string;
  meta?: Record<string, unknown>;
};

function readSensitivePrefs() {
  if (typeof window === "undefined") {
    return { consent: false, answers: {} as Record<string, unknown> };
  }
  const consent = window.sessionStorage.getItem("sensitiveConsent") === "true";
  let answers: Record<string, unknown> = {};
  try {
    answers = JSON.parse(window.sessionStorage.getItem("sensitiveAnswers") ?? "{}");
  } catch {
    answers = {};
  }
  return { consent, answers };
}

export async function initTurn(
  sessionId: string,
  formData: Record<string, unknown>,
  meta?: Record<string, unknown>
) {
  const { consent, answers } = readSensitivePrefs();
  const enrichedFormData = { ...(formData ?? {}), ...answers };
  const body: Record<string, unknown> = {
    sessionId,
    formData: enrichedFormData,
    meta: { ...(meta ?? {}), sensitiveConsent: consent }
  };
  const payload = await postJSON<ConciergeProfilerTurn>("/v1/concierge/profiler/turn", body);
  return normalizeTurn(payload);
}

export async function advanceTurn({
  sessionId,
  stateToken,
  answer,
  slatePick,
  skipQuestionId,
  meta
}: TurnRequest) {
  const { consent } = readSensitivePrefs();
  const body: Record<string, unknown> = {
    sessionId,
    stateToken,
    answer,
    slatePick,
    skipQuestionId,
    meta: { ...(meta ?? {}), sensitiveConsent: consent }
  };
  const payload = await postJSON<ConciergeProfilerTurn>("/v1/concierge/profiler/turn", body);
  return normalizeTurn(payload);
}

function normalizeTurn(payload: ConciergeProfilerTurn) {
  return {
    message: payload.message,
    question: payload.question ?? null,
    slate: payload.slate ?? null,
    stateToken: payload.stateToken ?? null,
    meta: payload.meta ?? null
  };
}

export function buildProfilerFormPayload(draft: IntakeDraft): Record<string, unknown> {
  const sanitized = (sanitizeIntakeValue(draft) as IntakeDraft | undefined) ?? draft;

  const ageValues = [
    sanitized.preferences?.ageMin ?? undefined,
    sanitized.preferences?.ageMax ?? undefined
  ].filter((value): value is number => typeof value === "number");

  const payload: Record<string, unknown> = {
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

  return payload;
}
