import { z } from "zod";

export const requestOtpSchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

export const verifyOtpSchema = z
  .object({
    email: z.string().email(),
    code: z.string().length(6, "Code must be 6 digits"),
  })
  .strict();

export const verificationConsentSchema = z
  .object({
    email: z.string().email(),
    consentMatchmaking: z.boolean(),
    consentVerification: z.boolean(),
  })
  .strict();

export const verificationStartSchema = z
  .object({
    email: z.string().email(),
    documentType: z.enum(["id_card", "passport", "driver_license"]),
  })
  .strict();

export const verificationStatusQuerySchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type VerificationConsentInput = z.infer<typeof verificationConsentSchema>;
export type VerificationStartInput = z.infer<typeof verificationStartSchema>;