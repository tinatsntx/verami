import { z } from 'zod';
import { OpenAIRequestError } from '@duet/conversational-profiler';

const text = z.string().trim().min(1);
const optionalText = z.string().nullable();
const optionalNumber = z.number().finite().nullable();
export const snapshotOutput = z
  .object({
    valuesMap: z
      .object({
        intent: optionalText,
        dealbreakers: z.array(z.string()),
        distance_km: optionalNumber,
        age_range: z.object({ min: optionalNumber, max: optionalNumber }).strict(),
        lifestyle: z.object({ smoking: optionalText, drinking: optionalText }).strict(),
        family: z.object({ wants_kids: optionalText }).strict(),
        faith_values_edge: optionalText,
        availability: z.array(z.string()),
        budget: optionalText,
        safety_prefs: z.array(z.string()),
      })
      .strict(),
    preferences: z
      .object({ must_haves: z.array(z.string()), nice_to_haves: z.array(z.string()) })
      .strict(),
    notes: z.string(),
  })
  .strict();

export const openersOutput = z.object({ openers: z.array(text).min(1).max(3) }).strict();
export const introPlanOutput = z
  .object({
    opener: text,
    plan: z.object({ day: text, window: text, vibe: text, area: text }).strict(),
  })
  .strict();
export const photoTagsOutput = z
  .object({
    hair_color: z.enum(['black', 'brown', 'blonde', 'red', 'gray', 'other']).nullable(),
    hair_length: z.enum(['short', 'medium', 'long', 'shaved/none']).nullable(),
    glasses: z.enum(['yes', 'no']).nullable(),
    beard: z.enum(['yes', 'no', 'n/a']).nullable(),
    smile: z.enum(['yes', 'no']).nullable(),
    dominant_colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(5),
  })
  .strict();
export const calendarSuggestionsOutput = z
  .object({
    suggestions: z
      .array(
        z
          .object({
            day: z.enum(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
            window: text,
            vibe: text,
            area: text,
            why: text,
          })
          .strict(),
      )
      .min(2)
      .max(3),
  })
  .strict();

/** Validation errors must not expose provider content or schema paths containing data. */
export function validateWorkflowOutput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new OpenAIRequestError('invalid_output');
  return result.data;
}
