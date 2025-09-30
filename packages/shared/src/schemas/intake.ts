import { z } from "zod";

export const conciergeIntakeStartSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    intakeSummary: z.string().trim().min(1).max(2000).optional(),
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();

export const conciergeIntakeReplySchema = z
  .object({
    sessionId: z.string().uuid(),
    text: z.string().trim().min(1),
  })
  .strict();

export const conciergeIntakeCompleteSchema = z
  .object({
    sessionId: z.string().uuid(),
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();

export const conciergeIntakeLookupSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

export type ConciergeIntakeStartInput = z.infer<typeof conciergeIntakeStartSchema>;
export type ConciergeIntakeReplyInput = z.infer<typeof conciergeIntakeReplySchema>;
export type ConciergeIntakeCompleteInput = z.infer<typeof conciergeIntakeCompleteSchema>;
export type ConciergeIntakeLookupInput = z.infer<typeof conciergeIntakeLookupSchema>;
