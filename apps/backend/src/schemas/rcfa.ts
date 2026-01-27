import { z } from "zod";

const formSchema = z.enum(["QUICK", "FULL"]).default("QUICK");

export const rcfaStartSchema = z
  .object({
    form: formSchema.optional(),
    language: z.string().trim().min(2).max(16).optional(),
  })
  .strict();

export const rcfaSubmitSchema = z
  .object({
    sessionId: z.string().uuid(),
    itemId: z.string().trim().min(2),
    response: z.record(z.unknown()),
    responseTimeMs: z.number().int().min(0).optional(),
  })
  .strict();

export const rcfaCompatibilitySchema = z
  .object({
    otherUserId: z.string().uuid(),
  })
  .strict();
