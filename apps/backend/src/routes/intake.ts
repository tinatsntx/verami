import { Router } from "express";

import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateQuery } from "../middleware/validate";
import {
  intakeDraftQuerySchema,
  intakeSaveDraftSchema,
  intakeSubmitSchema,
  type IntakeDraftInput,
  type IntakeSubmitInput,
} from "../schemas/intake";
import { Prisma } from "../prismaClient";
import { prisma } from "../db/prisma";
import { generateProfileStory } from "../ai/profileStory";
import { intakeDraftStore } from "../services/intakeDraftStore";
import { maybeHandleAcceptedUser } from "../services/referralProgram";
import { getSelfieAgeGateState, isSelfieAgeGateEligible, selfieAgeGateEnabled } from "../services/selfieAgeGate";
import { getIdAgeCheckState, idAgeCheckFallbackEnabled, isIdAgeCheckPassed } from "../services/idAgeCheck";
import { faceCheckEnabled, getFaceCheckState } from "../services/faceCheck";
import { notifyNewAccountSignup } from "../services/signupNotification";

export const router = Router();
export type IntakeSubmitResult = {
  ok: true;
  submittedAt: string;
  submission: IntakeSubmitInput;
};

router.get("/draft", validateQuery(intakeDraftQuerySchema), asyncHandler(async (req, res) => {
  const { email } = req.query as { email: string };
  const record = intakeDraftStore.getDraft(email);

  res.json({
    ok: true,
    draft: record?.draft ?? null,
    updatedAt: record?.updatedAt ?? null,
  });
}));

router.post("/save-draft", validateBody(intakeSaveDraftSchema), asyncHandler(async (req, res) => {
  const { email, draft } = req.body as { email: string; draft: IntakeDraftInput };
  const sanitizedDraft = sanitize(draft);
  const record = intakeDraftStore.saveDraft(email, sanitizedDraft);

  res.json({ ok: true, draft: sanitizedDraft, updatedAt: record.updatedAt });
}));

export async function submitIntakeSubmission(input: IntakeSubmitInput): Promise<IntakeSubmitResult> {
  const submission = sanitize(input);
  const email = submission.account.email.toLowerCase();
  const birthdate = new Date(submission.basics.birthdate);

  const record = intakeDraftStore.saveSubmission(email, submission);
  const existing = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      valuesMap: { select: { map: true } },
    },
  });
  if (faceCheckEnabled()) {
    if (!existing?.id) {
      throw new AppError(403, "FORBIDDEN", "Live selfie check required before intake submission.", {
        reason: "facecheck_required",
      });
    }
    const faceCheckState = await getFaceCheckState(existing.id);
    if (faceCheckState.status !== "passed") {
      throw new AppError(403, "FORBIDDEN", "Live selfie check required before intake submission.", {
        reason: "facecheck_required",
        faceCheck: faceCheckState,
      });
    }
  }
  if (selfieAgeGateEnabled()) {
    if (!existing?.id) {
      throw new AppError(403, "FORBIDDEN", "Selfie safety check required before intake submission.", {
        reason: "selfie_age_gate_missing",
      });
    }
    const ageGateState = await getSelfieAgeGateState(existing.id);
    if (!isSelfieAgeGateEligible(ageGateState)) {
      if (idAgeCheckFallbackEnabled() && ageGateState.requiresIdAgeCheck) {
        const idAgeCheckState = await getIdAgeCheckState({
          userId: existing.id,
          required: true,
        });
        if (!isIdAgeCheckPassed(idAgeCheckState)) {
          throw new AppError(403, "FORBIDDEN", "ID safety check required before intake submission.", {
            reason: "id_age_check_required",
            ageGate: ageGateState,
            idAgeCheck: idAgeCheckState,
          });
        }
      } else {
        throw new AppError(403, "FORBIDDEN", "Selfie safety check required before intake submission.", {
          reason: "selfie_age_gate_not_eligible",
          ageGate: ageGateState,
        });
      }
    }
  }
  const currentMap = (existing?.valuesMap?.map ?? {}) as Record<string, unknown>;
  const locationValues = buildLocationValues(submission);
  const nextMap = {
    ...currentMap,
    ...locationValues,
    video_check_ok: submission.review.videoCheckOk ?? null,
  } as Prisma.InputJsonValue;
  const preferencePayload = {
    ageMin: submission.preferences.ageMin ?? null,
    ageMax: submission.preferences.ageMax ?? null,
    maxDistanceKm: submission.location.willingToTravelKm ?? null,
    dealbreakers: submission.dealbreakers,
  };

  const updatedUser = await prisma.user.upsert({
    where: { email },
    update: {
      intakeComplete: true,
      profile: {
        upsert: {
          update: {
            displayName: submission.basics.displayName,
            birthdate,
            consentMatchmaking: submission.review.matchmakingConsent,
            consentVerification: submission.review.verificationConsent,
          },
          create: {
            displayName: submission.basics.displayName,
            birthdate,
            visibility: "standard",
            bio: null,
            photos: submission.media.photos ?? [],
            consentMatchmaking: submission.review.matchmakingConsent,
            consentVerification: submission.review.verificationConsent,
          },
        },
      },
      valuesMap: {
        upsert: {
          create: { map: nextMap },
          update: { map: nextMap },
        },
      },
      preferences: {
        upsert: {
          create: preferencePayload,
          update: preferencePayload,
        },
      },
    },
    create: {
      email,
      intakeComplete: true,
      profile: {
        create: {
          displayName: submission.basics.displayName,
          birthdate,
          visibility: "standard",
          bio: null,
          photos: submission.media.photos ?? [],
          consentMatchmaking: submission.review.matchmakingConsent,
          consentVerification: submission.review.verificationConsent,
        },
      },
      valuesMap: {
        create: { map: nextMap },
      },
      preferences: {
        create: preferencePayload,
      },
    },
    select: { id: true },
  });

  await maybeHandleAcceptedUser(updatedUser.id);
  if (!existing) {
    void notifyNewAccountSignup({
      email,
      userId: updatedUser.id,
      source: "intake_submission",
    });
  }

  return { ok: true, submittedAt: record.submittedAt, submission };
}

router.post("/submit", validateBody(intakeSubmitSchema), asyncHandler(async (req, res) => {
  const result = await submitIntakeSubmission(req.body as IntakeSubmitInput);
  res.json(result);
}));

router.post("/profile-story", validateBody(intakeSubmitSchema), asyncHandler(async (req, res) => {
  const submission = sanitize(req.body as IntakeSubmitInput);
  const story = await generateProfileStory({ intake: submission });
  res.json(story);
}));

function sanitize<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

type Coordinates = { latitude: number; longitude: number };

function normalizeCoordinates(value: unknown): Coordinates | null {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const latitude = Number(value[0]);
    const longitude = Number(value[1]);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const latitude = Number(record.latitude);
    const longitude = Number(record.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  return null;
}

function splitCityState(value: unknown): { city: string | null; state: string | null } {
  if (typeof value !== "string") {
    return { city: null, state: null };
  }
  const trimmed = value.trim();
  if (!trimmed.length) return { city: null, state: null };

  const [cityPart, ...rest] = trimmed.split(",");
  const city = cityPart?.trim() ?? "";
  const stateCandidate = rest.join(",").trim();
  return {
    city: city || null,
    state: stateCandidate || null,
  };
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((entry) => (typeof entry === "string" ? entry.trim() : "")).filter((entry) => entry.length > 0)));
}

function buildDealbreakersPayload(submission: IntakeSubmitInput): Record<string, unknown> {
  const rawLifestyle = submission.dealbreakers?.lifestyle ?? {};
  const lifestyle = rawLifestyle && typeof rawLifestyle === "object" ? (rawLifestyle as Record<string, unknown>) : {};
  const wantsKids = submission.dealbreakers?.lifestyle?.wantsKids;

  const dealbreakers: Record<string, unknown> = {
    must_not: normalizeStringArray(submission.dealbreakers?.mustNot),
    safety: normalizeStringArray(submission.dealbreakers?.safety),
  };
  const family: Record<string, unknown> = {};
  if (wantsKids) {
    family.wants_kids = wantsKids;
  }

  if (Object.keys(lifestyle).length) {
    const lifestylePayload: Record<string, string> = {};
    if (typeof lifestyle.smoking === "string" && lifestyle.smoking.trim().length > 0) {
      lifestylePayload.smoking = lifestyle.smoking.trim();
    }
    if (typeof lifestyle.drinking === "string" && lifestyle.drinking.trim().length > 0) {
      lifestylePayload.drinking = lifestyle.drinking.trim();
    }
    if (Object.keys(lifestylePayload).length) {
      dealbreakers.lifestyle = lifestylePayload;
    }
  }
  if (Object.keys(family).length) {
    dealbreakers.family = family;
  }

  return dealbreakers;
}

function buildPoliticsPayload(submission: IntakeSubmitInput): Record<string, unknown> | null {
  if (!submission.preferences.politicsConsent) {
    return null;
  }
  return {
    leaning: submission.preferences.politicalLeaning ?? "prefer_not",
    importance: submission.preferences.politicalImportance ?? "not_important",
    openness: submission.preferences.politicalOpenness ?? "prefer_not",
  };
}

function buildLocationValues(submission: IntakeSubmitInput): Record<string, unknown> {
  const normalizedCityState = splitCityState(submission.location.city);
  const availability = submission.location.availability;
  const coordinates = normalizeCoordinates(submission.location.coordinates);
  const dealbreakers = buildDealbreakersPayload(submission);
  const politics = buildPoliticsPayload(submission);

  return {
    city: normalizedCityState.city ?? null,
    state: normalizedCityState.state ?? null,
    postal_code: submission.location.postalCode ?? null,
    coordinates: coordinates ?? null,
    distance_km: submission.location.willingToTravelKm ?? null,
    availability: availability?.typicalWeek ?? [],
    availability_raw: availability ?? null,
    timezone: availability?.timezone ?? null,
    budget: availability?.budget ?? null,
    pronouns: submission.basics.pronouns ?? null,
    gender_identities: normalizeStringArray(submission.basics.genderIdentities),
    orientation: normalizeStringArray(submission.basics.sexualOrientations),
    relationship_styles: normalizeStringArray(submission.basics.relationshipStyles),
    relationship_intent: submission.basics.relationshipIntent ?? null,
    height_cm: submission.basics.heightCm ?? null,
    values: normalizeStringArray(submission.preferences.values),
    interests: normalizeStringArray(submission.preferences.interests),
    politics_consent: submission.preferences.politicsConsent ?? false,
    politics,
    dealbreakers,
    age_min: submission.preferences.ageMin ?? null,
    age_max: submission.preferences.ageMax ?? null,
  };
}
