/* eslint-disable @typescript-eslint/no-explicit-any */

export type SensitiveTraits = {
  height_cm?: { value: number; confidence: number };
  body_profile?: {
    value: "lean" | "average" | "curvy" | "plus" | "athletic";
    confidence: number;
  };
  ethnicity?: { value: string[]; confidence: number };
  ethnicity_pref?: { value: string[]; confidence: number };
  religion_importance?: { value: "low" | "medium" | "high"; confidence: number };
};

export function applySensitiveFromIntake(
  traits: Record<string, { value: any; confidence: number }>,
  intake: any,
  consent: boolean
) {
  if (!consent) return traits;
  const out: Record<string, { value: any; confidence: number }> = { ...traits };
  const high = 0.92;
  const low = 0.35;

  const height = Number(intake?.height_cm);
  if (!Number.isNaN(height) && height > 50 && height < 250) {
    out.height_cm = { value: Math.round(height), confidence: high };
  }

  const body = intake?.body_profile;
  const allowedBodies = ["lean", "average", "curvy", "plus", "athletic"];
  if (typeof body === "string" && allowedBodies.includes(body)) {
    type BodyValue = NonNullable<SensitiveTraits["body_profile"]>["value"];
    out.body_profile = { value: body as BodyValue, confidence: high };
  }

  const ethnicity = Array.isArray(intake?.ethnicity)
    ? intake.ethnicity.filter((entry: unknown) => typeof entry === "string" && entry.trim().length)
    : [];
  if (ethnicity.length) {
    out.ethnicity = { value: ethnicity.slice(0, 4), confidence: high };
  }

  const ethnicityPref = Array.isArray(intake?.ethnicity_pref)
    ? intake.ethnicity_pref.filter((entry: unknown) => typeof entry === "string" && entry.trim().length)
    : [];
  if (ethnicityPref.length) {
    out.ethnicity_pref = { value: ethnicityPref.slice(0, 4), confidence: high };
  }

  const religionImportance = intake?.religion_importance;
  const allowedImportance = ["low", "medium", "high"];
  if (typeof religionImportance === "string" && allowedImportance.includes(religionImportance)) {
    type ReligionValue = NonNullable<SensitiveTraits["religion_importance"]>["value"];
    out.religion_importance = {
      value: religionImportance as ReligionValue,
      confidence: high
    };
  }

  if (!out.height_cm) {
    out.height_cm = { value: 0, confidence: 0 };
  }
  if (!out.body_profile) {
    out.body_profile = { value: "average", confidence: low };
  }

  return out;
}
