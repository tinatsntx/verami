import { z } from "zod";

export const availabilitySchema = z.object({
  timezone: z.string().min(1, "Select a timezone"),
  typicalWeek: z.array(z.string()).default([]),
  budget: z.enum(["$", "$$", "$$$", "$$$$", ""], {
    invalid_type_error: "Select a budget range",
  }),
});

export const intakeWizardDraftSchema = z.object({
  account: z.object({
    email: z.string().email("Enter a valid email"),
    phone: z.string().optional(),
    otpConsent: z.boolean().default(false),
  }),
  basics: z.object({
    displayName: z.string().min(1, "Name is required"),
    birthdate: z.string().optional(),
    pronouns: z.string().optional(),
    genderIdentities: z.array(z.string()).default([]),
    sexualOrientations: z.array(z.string()).default([]),
    relationshipStyles: z.array(z.string()).default([]),
    relationshipIntent: z.enum(["long_term", "casual", "exploring", ""], {
      invalid_type_error: "Choose one",
    }),
  }),
  location: z.object({
    city: z.string().min(1, "City is required"),
    // Optional for backward-compatible drafts; geocoding/intake may fill TX.
    state: z.string().trim().max(64).optional(),
    postalCode: z.string().min(3).max(16).optional(),
    coordinates: z
      .union([
        z.tuple([z.number(), z.number()]),
        z.object({ latitude: z.number(), longitude: z.number() }).strict(),
      ])
      .optional(),
    willingToTravelKm: z.number().int().min(0).max(500).nullable().optional(),
    availability: availabilitySchema,
  }),
  preferences: z.object({
    ageMin: z.number().int().min(18).max(99).nullable().optional(),
    ageMax: z.number().int().min(18).max(99).nullable().optional(),
    values: z.array(z.string()).default([]),
    interests: z.array(z.string()).default([]),
  }),
  dealbreakers: z.object({
    mustNot: z.array(z.string()).default([]),
    lifestyle: z.object({
      smoking: z.enum(["yes", "no", "sometimes", ""], { invalid_type_error: "Select smoking preference" }),
      drinking: z.enum(["yes", "no", "sometimes", ""], { invalid_type_error: "Select drinking preference" }),
      wantsKids: z.enum(["yes", "no", "open", ""], { invalid_type_error: "Select family preference" }),
    }),
    safety: z.array(z.string()).default([]),
  }),
  media: z.object({
    photos: z.array(z.string()).default([]),
    selfieVerified: z.boolean().default(false),
  }),
  review: z.object({
    consentToMatchmaking: z.boolean().default(false),
    consentToVerification: z.boolean().default(false),
    videoCheckOk: z.boolean().default(false),
    notesForMatchmaker: z.string().optional(),
  }),
});

export const intakeDraftPersistSchema = z
  .object({
    email: z.string().email(),
    draft: intakeWizardDraftSchema,
  })
  .strict();

export const intakeDraftQuerySchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

export type IntakeWizardDraft = z.infer<typeof intakeWizardDraftSchema>;
export type IntakeDraftPersistInput = z.infer<typeof intakeDraftPersistSchema>;
export type IntakeDraftQueryInput = z.infer<typeof intakeDraftQuerySchema>;
