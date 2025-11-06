export type SensitiveTraits = {
  height_cm?: { value: number; confidence: number };
  body_profile?: {
    value: "lean" | "average" | "curvy" | "plus" | "athletic";
    confidence: number;
  };
  ethnicity?: { value: string[]; confidence: number };
  ethnicity_pref?: { value: string[]; confidence: number };
  religion_importance?: { value: "low" | "medium" | "high"; confidence: number };
  politics?: { value: "left" | "center" | "right"; confidence: number };
  drinking_freq?: { value: "never" | "rarely" | "socially" | "often"; confidence: number };
  cannabis_freq?: { value: "never" | "rarely" | "socially" | "often"; confidence: number };
  kids_plan?: {
    value: "want_soon" | "open" | "unsure" | "dont_want" | "have_and_done";
    confidence: number;
  };
  education_level?: {
    value: "highschool" | "bachelor" | "master" | "doctorate" | "other";
    confidence: number;
  };
  income_bracket?: {
    value: "under_50k" | "50_100k" | "100_200k" | "200k_plus" | "prefer_not";
    confidence: number;
  };
  orientation?: {
    value:
      | "straight"
      | "gay"
      | "lesbian"
      | "bisexual"
      | "pansexual"
      | "asexual"
      | "queer"
      | "other";
    confidence: number;
  };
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

  const politics = intake?.politics;
  const allowedPolitics = ["left", "center", "right"];
  if (typeof politics === "string" && allowedPolitics.includes(politics)) {
    type PoliticsValue = NonNullable<SensitiveTraits["politics"]>["value"];
    out.politics = { value: politics as PoliticsValue, confidence: high };
  }

  const drinking = intake?.drinking_freq;
  const allowedFreq = ["never", "rarely", "socially", "often"];
  if (typeof drinking === "string" && allowedFreq.includes(drinking)) {
    type DrinkingValue = NonNullable<SensitiveTraits["drinking_freq"]>["value"];
    out.drinking_freq = { value: drinking as DrinkingValue, confidence: high };
  }

  const cannabis = intake?.cannabis_freq;
  if (typeof cannabis === "string" && allowedFreq.includes(cannabis)) {
    type CannabisValue = NonNullable<SensitiveTraits["cannabis_freq"]>["value"];
    out.cannabis_freq = { value: cannabis as CannabisValue, confidence: high };
  }

  const kidsPlan = intake?.kids_plan;
  const kidOptions = ["want_soon", "open", "unsure", "dont_want", "have_and_done"];
  if (typeof kidsPlan === "string" && kidOptions.includes(kidsPlan)) {
    type KidsValue = NonNullable<SensitiveTraits["kids_plan"]>["value"];
    out.kids_plan = { value: kidsPlan as KidsValue, confidence: high };
  }

  const education = intake?.education_level;
  const educationOptions = ["highschool", "bachelor", "master", "doctorate", "other"];
  if (typeof education === "string" && educationOptions.includes(education)) {
    type EducationValue = NonNullable<SensitiveTraits["education_level"]>["value"];
    out.education_level = {
      value: education as EducationValue,
      confidence: high
    };
  }

  const income = intake?.income_bracket;
  const incomeOptions = ["under_50k", "50_100k", "100_200k", "200k_plus", "prefer_not"];
  if (typeof income === "string" && incomeOptions.includes(income)) {
    type IncomeValue = NonNullable<SensitiveTraits["income_bracket"]>["value"];
    out.income_bracket = {
      value: income as IncomeValue,
      confidence: high
    };
  }

  const orientation = intake?.orientation;
  const orientationOptions = [
    "straight",
    "gay",
    "lesbian",
    "bisexual",
    "pansexual",
    "asexual",
    "queer",
    "other"
  ];
  if (typeof orientation === "string" && orientationOptions.includes(orientation)) {
    type OrientationValue = NonNullable<SensitiveTraits["orientation"]>["value"];
    out.orientation = {
      value: orientation as OrientationValue,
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
