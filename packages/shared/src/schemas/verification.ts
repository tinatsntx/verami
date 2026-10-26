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
    consentToken: z.string().min(1).max(4096).optional(),
    consentMatchmaking: z.boolean(),
    consentVerification: z.boolean(),
  })
  .strict();

export const verificationStartSchema = z
  .object({
    email: z.string().email(),
    documentType: z.enum(["drivers_license", "passport", "id_card"]),
  })
  .strict();

export const verificationStatusQuerySchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

const phoneString = z
  .string()
  .trim()
  .min(8, "Phone numbers must be at least 8 digits")
  .max(32, "Phone numbers must be 32 characters or fewer")
  .regex(/^[+\d\s().-]+$/, "Phone numbers may include digits and punctuation");

export const phoneVerificationStartSchema = z
  .object({
    email: z.string().email(),
    phone: phoneString,
    country: z.string().length(2).optional(),
  })
  .strict();

export const phoneVerificationCheckSchema = z
  .object({
    email: z.string().email(),
    phone: phoneString,
    code: z.string().trim().min(4).max(10),
    country: z.string().length(2).optional(),
  })
  .strict();

export const phoneVerificationStatusQuerySchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type VerificationConsentInput = z.infer<typeof verificationConsentSchema>;
export type VerificationStartInput = z.infer<typeof verificationStartSchema>;
export type VerificationStatusQueryInput = z.infer<typeof verificationStatusQuerySchema>;
export type VerificationDocumentType = VerificationStartInput["documentType"];
export type PhoneVerificationStartInput = z.infer<typeof phoneVerificationStartSchema>;
export type PhoneVerificationCheckInput = z.infer<typeof phoneVerificationCheckSchema>;
