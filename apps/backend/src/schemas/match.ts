import { z } from "zod";

export const matchQuerySchema = z
  .object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .min(1, "Email is required")
      .email("Enter a valid email address"),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
    cursor: z.string().trim().min(1).optional(),
    force: z.string().trim().optional(),
  })
  .strict();

export const matchItemSchema = z
  .object({
    id: z.string().min(1),
    score: z.number().min(0).max(100),
    reasons: z.array(z.string().min(1)),
    conflicts: z.array(z.string().min(1)),
    safeProfileSummary: z
      .object({
        displayName: z.string().min(1).optional(),
        city: z.string().min(1).optional(),
      })
      .strict(),
    explanations: z
      .object({
        personaNarrative: z.string().min(1).optional(),
        personaReasons: z.array(z.string().min(1)).optional(),
        personaConflicts: z.array(z.string().min(1)).optional(),
      })
      .partial()
      .optional(),
  })
  .strict();

export type MatchQueryInput = z.infer<typeof matchQuerySchema>;
export type MatchItem = z.infer<typeof matchItemSchema>;
