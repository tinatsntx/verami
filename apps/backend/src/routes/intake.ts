import { Router } from "express";

import { validate } from "../middleware/validate";
import {
  intakeDraftQuerySchema,
  intakeSaveDraftSchema,
  intakeSubmitSchema,
  type IntakeDraftInput,
  type IntakeSubmitInput,
} from "../schemas/intake";
import { prisma } from "../db/prisma";
import { generateProfileStory } from "../ai/profileStory";
import { intakeDraftStore } from "../services/intakeDraftStore";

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

    await prisma.user.upsert({
      where: { email },
      update: {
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
      },
      create: {
        email,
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
      },
    });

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
