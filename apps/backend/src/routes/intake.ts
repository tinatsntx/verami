import { Router } from "express";

import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody } from "../middleware/validate";
import {
  intakeSaveDraftSchema,
  intakeSubmitSchema,
  type IntakeDraftInput,
  type IntakeStepId,
  type IntakeSubmitInput,
} from "../schemas/intake";
import { Prisma } from "../prismaClient";
import { prisma } from "../db/prisma";
import { generateProfileStory } from "../ai/profileStory";
import { maybeHandleAcceptedUser } from "../services/referralProgram";
import { getSelfieAgeGateState, isSelfieAgeGateEligible, selfieAgeGateEnabled } from "../services/selfieAgeGate";
import { getIdAgeCheckState, idAgeCheckFallbackEnabled, isIdAgeCheckPassed } from "../services/idAgeCheck";
import { isPhoneVerified } from "../services/phoneVerificationState";
import { evaluateIntakeVerificationGate } from "../services/intakeVerificationGate";
import { getBaselineSelfieIntakePolicy } from "../services/trustRegistry";

export const router = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

export type IntakeSubmitResult = {
  ok: true;
  submittedAt: string;
  submission: IntakeSubmitInput;
};

const INTAKE_STEP_PATHS: Record<IntakeStepId, string> = {
  account: "/intake/account",
  basics: "/intake/basics",
  location: "/intake/location",
  preferences: "/intake/preferences",
  dealbreakers: "/intake/dealbreakers",
  media: "/intake/media",
  review: "/intake/review",
  rcfa: "/intake/rcfa",
  chemistry: "/intake/chemistry",
};

const INTAKE_STEP_IDS = Object.keys(INTAKE_STEP_PATHS) as IntakeStepId[];

type IntakeUser = {
  id: string;
  email: string;
  intakeComplete: boolean;
  valuesMap: { map: unknown } | null;
  phoneVerified: boolean | null;
  phoneVerifiedAt: Date | null;
  phoneVerification: {
    status: string;
    verifiedAt: Date | null;
  } | null;
  selfieStatus: string | null;
  profile: { photos: unknown } | null;
};

function requireAuthenticatedUserId(userId: string | undefined): string {
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  return userId;
}

async function loadIntakeUser(userId: string): Promise<IntakeUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      intakeComplete: true,
      valuesMap: { select: { map: true } },
      phoneVerified: true,
      phoneVerifiedAt: true,
      phoneVerification: {
        select: {
          status: true,
          verifiedAt: true,
        },
      },
      selfieStatus: true,
      profile: { select: { photos: true } },
    },
  });
  if (!user) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  return user;
}

function assertOwnedEmail(payloadEmail: string | undefined, accountEmail: string): void {
  if (!payloadEmail) return;
  if (payloadEmail.trim().toLowerCase() === accountEmail.trim().toLowerCase()) return;

  throw new AppError(403, "FORBIDDEN", "Intake email must match the signed-in account.", {
    reason: "intake_email_mismatch",
    fields: {
      "account.email": ["Use the email associated with the signed-in account."],
    },
  });
}

function withAccountEmail<T extends IntakeDraftInput>(draft: T, accountEmail: string): T {
  return {
    ...draft,
    account: {
      ...draft.account,
      email: accountEmail.trim().toLowerCase(),
    },
  } as T;
}

function intakeAlreadySubmittedError(): AppError {
  return new AppError(
    409,
    "INTAKE_ALREADY_SUBMITTED",
    "This intake is already submitted. Reload before making additional changes.",
    { reason: "intake_already_submitted" },
  );
}

export async function saveIntakeDraftForUser(
  userId: string,
  input: IntakeDraftInput,
  currentStep?: IntakeStepId,
) {
  const user = await loadIntakeUser(userId);
  assertOwnedEmail(input.account.email, user.email);
  if (user.intakeComplete) {
    throw intakeAlreadySubmittedError();
  }
  const draft = sanitize(withAccountEmail(input, user.email));
  const currentStepUpdate = currentStep ? { currentStep } : {};

  return prisma.$transaction(async (tx) => {
    // Serialize draft saves with submission's user update. Without this lock, a
    // save that read intakeComplete=false can commit DRAFT after submit commits.
    const lockedUsers = await tx.$queryRaw<Array<{ intakeComplete: boolean }>>(Prisma.sql`
      SELECT "intake_complete" AS "intakeComplete"
      FROM "users"
      WHERE "id" = ${user.id}::uuid
      FOR UPDATE
    `);
    const lockedUser = lockedUsers[0];
    if (!lockedUser) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (lockedUser.intakeComplete) {
      throw intakeAlreadySubmittedError();
    }

    return tx.intakeDraft.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        payload: draft as Prisma.InputJsonValue,
        currentStep: currentStep ?? "account",
        status: "DRAFT",
      },
      update: {
        payload: draft as Prisma.InputJsonValue,
        status: "DRAFT",
        submittedAt: null,
        ...currentStepUpdate,
      },
    });
  });
}

router.get("/draft", asyncHandler(async (req, res) => {
  const userId = requireAuthenticatedUserId(req.user?.id);
  await loadIntakeUser(userId);
  const record = await prisma.intakeDraft.findUnique({ where: { userId } });

  res.json({
    ok: true,
    draft: record?.payload ?? null,
    currentStep: record?.currentStep ?? null,
    status: record?.status ?? null,
    updatedAt: record?.updatedAt.toISOString() ?? null,
  });
}));

router.post("/save-draft", validateBody(intakeSaveDraftSchema), asyncHandler(async (req, res) => {
  const userId = requireAuthenticatedUserId(req.user?.id);
  const { draft, currentStep } = req.body as { draft: IntakeDraftInput; currentStep?: IntakeStepId };
  const record = await saveIntakeDraftForUser(userId, draft, currentStep);

  res.json({
    ok: true,
    draft: record.payload,
    currentStep: record.currentStep,
    status: record.status,
    updatedAt: record.updatedAt.toISOString(),
  });
}));

router.get("/status", asyncHandler(async (req, res) => {
  const userId = requireAuthenticatedUserId(req.user?.id);
  const user = await loadIntakeUser(userId);
  const record = await prisma.intakeDraft.findUnique({ where: { userId } });
  const complete = user.intakeComplete || record?.status === "SUBMITTED";
  const currentStep = INTAKE_STEP_IDS.includes(record?.currentStep as IntakeStepId)
    ? (record?.currentStep as IntakeStepId)
    : "account";
  const stepIndex = INTAKE_STEP_IDS.indexOf(currentStep);
  const progressPercent = complete
    ? 100
    : record
      ? Math.round(((stepIndex + 1) / INTAKE_STEP_IDS.length) * 100)
      : 0;

  res.json({
    ok: true,
    progressPercent,
    nextStepPath: complete ? "/dashboard" : INTAKE_STEP_PATHS[currentStep],
    isComplete: complete,
    currentStep,
    status: record?.status ?? "NOT_STARTED",
    updatedAt: record?.updatedAt.toISOString() ?? null,
  });
}));

export async function submitIntakeSubmission(
  userId: string,
  input: IntakeSubmitInput,
): Promise<IntakeSubmitResult> {
  const user = await loadIntakeUser(userId);
  assertOwnedEmail(input.account.email, user.email);
  const submission = sanitize(withAccountEmail(input, user.email));
  const birthdate = new Date(submission.basics.birthdate);
  const baselineSelfiePolicy = getBaselineSelfieIntakePolicy();
  const verificationGate = evaluateIntakeVerificationGate({
    phoneVerified: isPhoneVerified(user),
    baselineSelfieRequired: baselineSelfiePolicy.requiredForIntake,
    selfieStatus: user.selfieStatus,
  });
  if (!verificationGate.ready) {
    throw new AppError(403, "FORBIDDEN", verificationGate.message, {
      reason: verificationGate.reason,
      selfieStatus: user.selfieStatus ?? "none",
    });
  }
  if (selfieAgeGateEnabled()) {
    const ageGateState = await getSelfieAgeGateState(user.id);
    if (!isSelfieAgeGateEligible(ageGateState)) {
      if (idAgeCheckFallbackEnabled() && ageGateState.requiresIdAgeCheck) {
        const idAgeCheckState = await getIdAgeCheckState({
          userId: user.id,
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
  const currentMap = (user.valuesMap?.map ?? {}) as Record<string, unknown>;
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
  const submittedAt = new Date();
  const updatedUser = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
    const currentProfile = await tx.profile.findUnique({
      where: { userId: user.id }, select: { photos: true },
    });
    const existingProfilePhotos = Array.isArray(currentProfile?.photos)
      ? currentProfile.photos.filter(
          (photo): photo is string => typeof photo === "string" && photo.trim().length > 0,
        )
      : [];
    const profilePhotos = Array.from(new Set([...existingProfilePhotos, ...(submission.media.photos ?? [])]));
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        intakeComplete: true,
        profile: {
          upsert: {
            update: {
              displayName: submission.basics.displayName,
              birthdate,
              photos: profilePhotos,
              consentMatchmaking: submission.review.matchmakingConsent,
              consentVerification: submission.review.verificationConsent,
            },
            create: {
              displayName: submission.basics.displayName,
              birthdate,
              visibility: "standard",
              bio: null,
              photos: profilePhotos,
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
      select: { id: true },
    });

    await tx.intakeDraft.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        payload: submission as Prisma.InputJsonValue,
        currentStep: "review",
        status: "SUBMITTED",
        submittedAt,
      },
      update: {
        payload: submission as Prisma.InputJsonValue,
        currentStep: "review",
        status: "SUBMITTED",
        submittedAt,
      },
    });

    return updated;
  });

  void maybeHandleAcceptedUser(updatedUser.id).catch((error) => {
    console.warn("[intake] accepted-user reconciliation deferred after submission", {
      userId: updatedUser.id,
      error: error instanceof Error ? error.message : String(error),
    });
  });

  return { ok: true, submittedAt: submittedAt.toISOString(), submission };
}

router.post("/submit", validateBody(intakeSubmitSchema), asyncHandler(async (req, res) => {
  const userId = requireAuthenticatedUserId(req.user?.id);
  const result = await submitIntakeSubmission(userId, req.body as IntakeSubmitInput);
  res.json(result);
}));

router.post("/profile-story", validateBody(intakeSubmitSchema), asyncHandler(async (req, res) => {
  const userId = requireAuthenticatedUserId(req.user?.id);
  const user = await loadIntakeUser(userId);
  const input = req.body as IntakeSubmitInput;
  assertOwnedEmail(input.account.email, user.email);
  const submission = sanitize(withAccountEmail(input, user.email));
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

function normalizeLocationState(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const compact = trimmed.replace(/\./g, "").replace(/\s+/g, " ");
  if (/^[a-z]{2}$/i.test(compact)) {
    return compact.toUpperCase();
  }
  if (compact.toLowerCase() === "texas") {
    return "TX";
  }
  return compact;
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
  const explicitState = normalizeLocationState(submission.location.state);
  const availability = submission.location.availability;
  const coordinates = normalizeCoordinates(submission.location.coordinates);
  const dealbreakers = buildDealbreakersPayload(submission);
  const politics = buildPoliticsPayload(submission);

  return {
    city: normalizedCityState.city ?? null,
    // Prefer the independently captured/geocoded state. Fall back to the
    // legacy "City, ST" format so older clients remain launch-checkable.
    state: explicitState ?? normalizeLocationState(normalizedCityState.state) ?? null,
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
    matchmaker_notes: submission.review.notesForMatchmaker ?? null,
  };
}
