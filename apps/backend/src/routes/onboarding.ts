import { z } from "zod";
import type { Request } from "express";
import { Router } from "express";

import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody } from "../middleware/validate";
import { intakeDraftSchema, intakeSubmitSchema, type IntakeDraftInput, type IntakeSubmitInput } from "../schemas/intake";
import { intakeDraftStore } from "../services/intakeDraftStore";
import { submitIntakeSubmission } from "./intake";

export const router = Router();

const patchIntakeDraftSchema = z.object({
  payload: intakeDraftSchema,
});

const submitHandler = asyncHandler(async (req: Request, res) => {
  const result = await submitIntakeSubmission(req.body as IntakeSubmitInput);
  res.json(result);
});

const patchHandler = asyncHandler(async (req: Request, res) => {
  const { payload } = req.body as { payload: IntakeDraftInput };
  const email = (payload.account?.email ?? "").trim().toLowerCase();
  if (!email) {
    throw new AppError(400, "VALIDATION_ERROR", "Email is required for draft save.", {
      fields: {
        account: ["Email is required for draft save."],
      },
    });
  }
  const record = intakeDraftStore.saveDraft(email, payload);
  res.json({ ok: true, draft: record.draft, updatedAt: record.updatedAt });
});

router.post("/intake", validateBody(intakeSubmitSchema), submitHandler);
router.patch("/intake", validateBody(patchIntakeDraftSchema), patchHandler);
router.post("/submit", validateBody(intakeSubmitSchema), submitHandler);
