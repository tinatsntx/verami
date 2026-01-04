import { z } from "zod";

const emailSchema = z
  .string({ required_error: "Email is required" })
  .trim()
  .min(1, "Email is required")
  .email("Enter a valid email address");

const phoneSchema = z
  .string()
  .trim()
  .min(8, "Phone numbers must be at least 8 digits")
  .max(32, "Phone numbers must be 32 characters or fewer")
  .regex(/^[+\d\s().-]+$/, "Phone numbers may include digits and punctuation")
  .optional();

const relationshipIntentSchema = z.enum(["long_term", "casual", "exploring"], {
  required_error: "Select your relationship intent",
});

const timezoneSchema = z
  .string({ required_error: "Timezone is required" })
  .trim()
  .min(1, "Timezone is required");

const postalCodeSchema = z
  .string()
  .trim()
  .min(3, "Postal code must be at least 3 characters")
  .max(16, "Postal code must be 16 characters or fewer");

const urlSchema = z
  .string()
  .trim()
  .url("Provide a valid URL")
  .max(2048, "URLs must be shorter than 2048 characters");

const lifestyleOptionSchema = z.enum(["no", "sometimes", "yes"], {
  required_error: "Choose an option",
});

const wantsKidsSchema = z.enum(["yes", "no", "open"], {
  required_error: "Choose an option",
});

const coordinatesSchema = z
  .object({
    latitude: z.number().finite(),
    longitude: z.number().finite(),
  })
  .strict();

const availabilitySchema = z
  .object({
    timezone: timezoneSchema.optional(),
    typicalWeek: z.array(z.string().trim().min(1)).max(10).optional(),
    budget: z.enum(["$", "$$", "$$$", "$$$$"]).optional(),
  })
  .strict();

const accountDraftSchema = z
  .object({
    email: emailSchema.optional(),
    phone: phoneSchema,
    otpConsent: z.boolean().optional(),
  })
  .strict();

const accountSubmitSchema = accountDraftSchema.extend({
  email: emailSchema,
  otpConsent: z.literal(true, {
    errorMap: () => ({ message: "You must consent to OTP verification" }),
  }),
});

const basicsDraftSchema = z
  .object({
    displayName: z.string().trim().min(1, "Display name is required").optional(),
    birthdate: z
      .string()
      .trim()
      .regex(/\d{4}-\d{2}-\d{2}/, "Use the YYYY-MM-DD format")
      .optional(),
    pronouns: z.string().trim().max(64, "Pronouns must be 64 characters or fewer").optional(),
    relationshipIntent: relationshipIntentSchema.optional(),
    genderIdentities: z.array(z.string().trim().min(1)).max(10).optional(),
    sexualOrientations: z.array(z.string().trim().min(1)).max(10).optional(),
    relationshipStyles: z.array(z.string().trim().min(1)).max(10).optional(),
  })
  .strict();

const basicsSubmitSchema = basicsDraftSchema.extend({
  displayName: z.string().trim().min(1, "Display name is required"),
  relationshipIntent: relationshipIntentSchema,
  genderIdentities: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one gender identity")
    .max(10),
  sexualOrientations: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one orientation")
    .max(10),
  relationshipStyles: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one relationship style")
    .max(10),
});

const locationDraftSchema = z
  .object({
    city: z.string().trim().min(1, "City is required").optional(),
    postalCode: postalCodeSchema.optional(),
    coordinates: coordinatesSchema.optional(),
    willingToTravelKm: z.number().int().min(0).max(500).nullable().optional(),
    availability: availabilitySchema.optional(),
  })
  .strict();

const locationSubmitSchema = locationDraftSchema.extend({
  city: z.string().trim().min(1, "City is required"),
  availability: availabilitySchema.extend({ timezone: timezoneSchema }),
});

const preferencesDraftSchema = z
  .object({
    ageMin: z.number().int().min(18).max(99).nullable().optional(),
    ageMax: z.number().int().min(18).max(99).nullable().optional(),
    values: z.array(z.string().trim().min(1)).max(20).optional(),
    interests: z.array(z.string().trim().min(1)).max(20).optional(),
  })
  .strict();

const preferencesSubmitSchema = preferencesDraftSchema;

const dealbreakersDraftSchema = z
  .object({
    mustNot: z.array(z.string().trim().min(1)).max(20).optional(),
    lifestyle: z
      .object({
        smoking: lifestyleOptionSchema.optional(),
        drinking: lifestyleOptionSchema.optional(),
        wantsKids: wantsKidsSchema.optional(),
      })
      .strict()
      .optional(),
    safety: z.array(z.string().trim().min(1)).max(20).optional(),
  })
  .strict();

const dealbreakersSubmitSchema = dealbreakersDraftSchema.extend({
  lifestyle: z
    .object({
      smoking: lifestyleOptionSchema,
      drinking: lifestyleOptionSchema,
      wantsKids: wantsKidsSchema,
    })
    .strict(),
});

const mediaDraftSchema = z
  .object({
    photos: z.array(urlSchema).max(10).optional(),
    selfieVerified: z.boolean().optional(),
  })
  .strict();

const mediaSubmitSchema = mediaDraftSchema;

const reviewDraftSchema = z
  .object({
    matchmakingConsent: z.boolean().optional(),
    verificationConsent: z.boolean().optional(),
    videoCheckOk: z.boolean().optional(),
    notesForMatchmaker: z.string().trim().max(2000).optional(),
  })
  .strict();

const reviewSubmitSchema = reviewDraftSchema.extend({
  matchmakingConsent: z.literal(true, {
    errorMap: () => ({ message: "Matchmaking consent is required" }),
  }),
  verificationConsent: z.literal(true, {
    errorMap: () => ({ message: "Verification consent is required" }),
  }),
});

export const intakeDraftSchema = z
  .object({
    account: accountDraftSchema,
    basics: basicsDraftSchema,
    location: locationDraftSchema,
    preferences: preferencesDraftSchema,
    dealbreakers: dealbreakersDraftSchema,
    media: mediaDraftSchema,
    review: reviewDraftSchema,
  })
  .strict();

export const intakeSubmitSchema = z
  .object({
    account: accountSubmitSchema,
    basics: basicsSubmitSchema,
    location: locationSubmitSchema,
    preferences: preferencesSubmitSchema,
    dealbreakers: dealbreakersSubmitSchema,
    media: mediaSubmitSchema,
    review: reviewSubmitSchema,
  })
  .strict();

export const intakeSectionSchemas = {
  account: accountSubmitSchema,
  basics: basicsSubmitSchema,
  location: locationSubmitSchema,
  preferences: preferencesSubmitSchema,
  dealbreakers: dealbreakersSubmitSchema,
  media: mediaSubmitSchema,
  review: reviewSubmitSchema,
} as const;

export type IntakeDraft = z.infer<typeof intakeDraftSchema>;
export type IntakeSubmitInput = z.infer<typeof intakeSubmitSchema>;

export function createEmptyDraft(): IntakeDraft {
  return {
    account: { email: undefined, phone: undefined, otpConsent: false },
    basics: {
      displayName: undefined,
      birthdate: undefined,
      pronouns: undefined,
      relationshipIntent: undefined,
      genderIdentities: [],
      sexualOrientations: [],
      relationshipStyles: [],
    },
    location: {
      city: undefined,
      postalCode: undefined,
      coordinates: undefined,
      willingToTravelKm: undefined,
      availability: { timezone: undefined, typicalWeek: [], budget: undefined },
    },
    preferences: {
      ageMin: undefined,
      ageMax: undefined,
      values: [],
      interests: [],
    },
    dealbreakers: {
      mustNot: [],
      lifestyle: { smoking: undefined, drinking: undefined, wantsKids: undefined },
      safety: [],
    },
    media: {
      photos: [],
      selfieVerified: false,
    },
    review: {
      matchmakingConsent: false,
      verificationConsent: false,
      videoCheckOk: false,
      notesForMatchmaker: undefined,
    },
  };
}

export function pruneDraftForSave(draft: IntakeDraft): IntakeDraft {
  const next = {} as Record<keyof IntakeDraft, unknown>;
  (Object.keys(draft) as Array<keyof IntakeDraft>).forEach((section) => {
    const value = sanitizeIntakeValue(draft[section]);
    next[section] = value ?? {};
  });

  return intakeDraftSchema.parse(next);
}

export function buildSubmitPayload(draft: IntakeDraft): IntakeSubmitInput {
  const prepared = pruneDraftForSave(draft);
  return intakeSubmitSchema.parse(prepared);
}

export function sanitizeIntakeValue<T>(value: T): T | undefined {
  return prune(value) as T | undefined;
}

function prune(value: unknown): unknown {
  if (Array.isArray(value)) {
    const next = value
      .map((item) => prune(item))
      .filter((item) => item !== undefined);
    return next.length ? next : undefined;
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, val]) => {
        const next = prune(val);
        if (next === undefined) {
          return null;
        }
        if (typeof next === "object" && !Array.isArray(next) && Object.keys(next as Record<string, unknown>).length === 0) {
          return null;
        }
        return [key, next] as const;
      })
      .filter(Boolean) as Array<[string, unknown]>;

    if (!entries.length) {
      return undefined;
    }

    return entries.reduce<Record<string, unknown>>((acc, [key, val]) => {
      acc[key] = val;
      return acc;
    }, {});
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  }

  return value;
}

