import { Router } from "express";

import { validate } from "../middleware/validate";
import {
  intakeDraftQuerySchema,
  intakeSaveDraftSchema,
  intakeSubmitSchema,
  type IntakeDraftInput,
  type IntakeSubmitInput,
} from "../schemas/intake";
import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";
import { generateProfileStory } from "../ai/profileStory";
import { intakeDraftStore } from "../services/intakeDraftStore";
import { maybeHandleAcceptedUser } from "../services/referralProgram";

export const router = Router();

router.get("/draft", validate(intakeDraftQuerySchema, "query"), (req, res) => {
  const { email } = req.query as { email: string };
  const record = intakeDraftStore.getDraft(email);

  res.json({
    ok: true,
    draft: record?.draft ?? null,
    updatedAt: record?.updatedAt ?? null,
  });
});

router.post("/save-draft", validate(intakeSaveDraftSchema), (req, res) => {
  const { email, draft } = req.body as { email: string; draft: IntakeDraftInput };
  const sanitizedDraft = sanitize(draft);
  const record = intakeDraftStore.saveDraft(email, sanitizedDraft);

  res.json({ ok: true, draft: sanitizedDraft, updatedAt: record.updatedAt });
});

router.post("/submit", validate(intakeSubmitSchema), async (req, res, next) => {
  try {
    const submission = sanitize(req.body as IntakeSubmitInput);
    const email = submission.account.email.toLowerCase();

    const record = intakeDraftStore.saveSubmission(email, submission);
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { valuesMap: { select: { map: true } } },
    });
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
    };

    const updatedUser = await prisma.user.upsert({
      where: { email },
      update: {
        intakeComplete: true,
        profile: {
          upsert: {
            update: {
              displayName: submission.basics.displayName,
              consentMatchmaking: submission.review.matchmakingConsent,
              consentVerification: submission.review.verificationConsent,
            },
            create: {
              displayName: submission.basics.displayName,
              birthdate: submission.basics.birthdate ? new Date(submission.basics.birthdate) : new Date("1990-01-01"),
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
            birthdate: submission.basics.birthdate ? new Date(submission.basics.birthdate) : new Date("1990-01-01"),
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

    res.json({ ok: true, submittedAt: record.submittedAt, submission });
  } catch (error) {
    next(error);
  }
});

router.post("/profile-story", validate(intakeSubmitSchema), async (req, res, next) => {
  try {
    const submission = sanitize(req.body as IntakeSubmitInput);
    const story = await generateProfileStory({ intake: submission });
    res.json(story);
  } catch (error) {
    next(error);
  }
});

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

function buildLocationValues(submission: IntakeSubmitInput): Record<string, unknown> {
  const coordinates = normalizeCoordinates(submission.location.coordinates);
  return {
    city: submission.location.city ?? null,
    postal_code: submission.location.postalCode ?? null,
    coordinates: coordinates ?? null,
    distance_km: submission.location.willingToTravelKm ?? null,
    availability: submission.location.availability?.typicalWeek ?? [],
    timezone: submission.location.availability?.timezone ?? null,
    budget: submission.location.availability?.budget ?? null,
  };
}
