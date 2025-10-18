import { z } from "zod";

export const conciergeIntakeStartSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    intakeSummary: z.string().trim().min(1).max(2000).optional(),
    email: z.string().trim().email().max(254).optional(),
    calibrationSummary: z.string().trim().min(1).max(1200).optional(),
    calibrationHighlights: z
      .array(z.string().trim().min(1).max(200))
      .min(1)
      .max(12)
      .optional(),
  })
  .strict();

export const conciergeIntakeDirectiveSchema = z.enum(["skip", "refine", "date_idea"]);

const conciergeIntakeReplyBaseSchema = z
  .object({
    sessionId: z.string().uuid(),
    text: z.string().trim().min(1).max(2000).optional(),
    directive: conciergeIntakeDirectiveSchema.optional(),
    context: z.string().trim().min(1).max(400).optional(),
  })
  .strict();

export const conciergeIntakeReplySchema = conciergeIntakeReplyBaseSchema.superRefine(
  (value, ctx) => {
    if (!value.text && !value.directive) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "text or directive is required",
        path: ["text"],
      });
    }
    if (value.context && !value.directive) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "context requires a directive",
        path: ["context"],
      });
    }
  },
);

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
export type ConciergeIntakeDirective = z.infer<typeof conciergeIntakeDirectiveSchema>;
export type ConciergeIntakeReplyInput = z.infer<typeof conciergeIntakeReplySchema>;
export type ConciergeIntakeCompleteInput = z.infer<typeof conciergeIntakeCompleteSchema>;
export type ConciergeIntakeLookupInput = z.infer<typeof conciergeIntakeLookupSchema>;
