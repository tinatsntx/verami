import { lockMemberSettings, projectPreferences } from "../services/memberPreferences";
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

import { buildLocationValues } from "../services/intakeValues";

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
  expectedPreferencesRevision?: string,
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
  const preferencePayload = {
    ageMin: submission.preferences.ageMin ?? null,
    ageMax: submission.preferences.ageMax ?? null,
    maxDistanceKm: submission.location.willingToTravelKm ?? null,
    dealbreakers: submission.dealbreakers,
  };
  const submittedAt = new Date();
  const updatedUser = await prisma.$transaction(async (tx) => {
    await lockMemberSettings(tx, user.id);
    const fresh = await tx.user.findUnique({ where: { id: user.id }, include: { valuesMap: true, preferences: true, intakeDraft: true } });
  const currentMap = (fresh?.valuesMap?.map ?? {}) as Record<string, unknown>;
  const locationValues = buildLocationValues(submission);
  const nextMap = {
    ...currentMap,
    ...locationValues,
    video_check_ok: submission.review.videoCheckOk ?? null,
  } as Prisma.InputJsonValue;
    if (fresh?.intakeComplete && process.env.NATIVE_MEMBER_SETTINGS_ENABLED === 'true') {
      const current = projectPreferences(fresh);
      const proposed = projectPreferences({ valuesMap: { map: buildLocationValues(submission) }, preferences: preferencePayload, intakeDraft: { payload: submission } });
      if (current.revision !== proposed.revision && expectedPreferencesRevision !== current.revision) {
        throw new AppError(409, "PREFERENCES_CHANGED", "Your saved preferences have changed. Reload your details before submitting again.");
      }
    }
    // lockMemberSettings above holds the users row lock that serializes photo updates.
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
  const result = await submitIntakeSubmission(userId, req.body as IntakeSubmitInput, req.header("If-Match"));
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
