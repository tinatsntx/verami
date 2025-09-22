import { z } from "zod";

export const verificationStartSchema = z
  .object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .min(1, "Email is required")
      .email("Enter a valid email address"),
    documentType: z.enum(["drivers_license", "passport", "id_card"], {
      required_error: "Choose a document type",
    }),
  })
  .strict();

export const verificationStatusQuerySchema = z
  .object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .min(1, "Email is required")
      .email("Enter a valid email address"),
  })
  .strict();

export type VerificationStartInput = z.infer<typeof verificationStartSchema>;
export type VerificationStatusQueryInput = z.infer<typeof verificationStatusQuerySchema>;
export type VerificationDocumentType = VerificationStartInput["documentType"];
