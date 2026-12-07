import { z } from "zod";
import type { Request } from "express";
import { Router } from "express";

import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody } from "../middleware/validate";
import {
  intakeDraftSchema,
  intakeStepIdSchema,
  intakeSubmitSchema,
  type IntakeDraftInput,
  type IntakeStepId,
  type IntakeSubmitInput,
} from "../schemas/intake";
import { saveIntakeDraftForUser, submitIntakeSubmission } from "./intake";

export const router = Router();

const patchIntakeDraftSchema = z.object({
  payload: intakeDraftSchema,
  currentStep: intakeStepIdSchema.optional(),
});

function requireUserId(req: Request): string {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  return userId;
}

const submitHandler = asyncHandler(async (req: Request, res) => {
  const result = await submitIntakeSubmission(requireUserId(req), req.body as IntakeSubmitInput, req.header("If-Match"));
  res.json(result);
});

const patchHandler = asyncHandler(async (req: Request, res) => {
  const { payload, currentStep } = req.body as { payload: IntakeDraftInput; currentStep?: IntakeStepId };
  const record = await saveIntakeDraftForUser(requireUserId(req), payload, currentStep);
  res.json({
    ok: true,
    draft: record.payload,
    currentStep: record.currentStep,
    status: record.status,
    updatedAt: record.updatedAt.toISOString(),
  });
});

router.post("/intake", validateBody(intakeSubmitSchema), submitHandler);
router.patch("/intake", validateBody(patchIntakeDraftSchema), patchHandler);
router.post("/submit", validateBody(intakeSubmitSchema), submitHandler);
