import type { IntakeSubmitInput } from "../schemas/intake";

type Coordinates = { latitude: number; longitude: number };

function normalizeCoordinates(value: unknown): Coordinates | null {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const latitude = Number(value[0]);
    const longitude = Number(value[1]);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const latitude = Number(record.latitude);
    const longitude = Number(record.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  return null;
}

function splitCityState(value: unknown): { city: string | null; state: string | null } {
  if (typeof value !== "string") {
    return { city: null, state: null };
  }
  const trimmed = value.trim();
  if (!trimmed.length) return { city: null, state: null };

  const [cityPart, ...rest] = trimmed.split(",");
  const city = cityPart?.trim() ?? "";
  const stateCandidate = rest.join(",").trim();
  return {
    city: city || null,
    state: stateCandidate || null,
  };
}

function normalizeLocationState(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const compact = trimmed.replace(/\./g, "").replace(/\s+/g, " ");
  if (/^[a-z]{2}$/i.test(compact)) {
    return compact.toUpperCase();
  }
  if (compact.toLowerCase() === "texas") {
    return "TX";
  }
  return compact;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((entry) => (typeof entry === "string" ? entry.trim() : "")).filter((entry) => entry.length > 0)));
}

function buildDealbreakersPayload(submission: IntakeSubmitInput): Record<string, unknown> {
  const rawLifestyle = submission.dealbreakers?.lifestyle ?? {};
  const lifestyle = rawLifestyle && typeof rawLifestyle === "object" ? (rawLifestyle as Record<string, unknown>) : {};
  const wantsKids = submission.dealbreakers?.lifestyle?.wantsKids;

  const dealbreakers: Record<string, unknown> = {
    must_not: normalizeStringArray(submission.dealbreakers?.mustNot),
    safety: normalizeStringArray(submission.dealbreakers?.safety),
  };
  const family: Record<string, unknown> = {};
  if (wantsKids) {
    family.wants_kids = wantsKids;
  }

  if (Object.keys(lifestyle).length) {
    const lifestylePayload: Record<string, string> = {};
    if (typeof lifestyle.smoking === "string" && lifestyle.smoking.trim().length > 0) {
      lifestylePayload.smoking = lifestyle.smoking.trim();
    }
    if (typeof lifestyle.drinking === "string" && lifestyle.drinking.trim().length > 0) {
      lifestylePayload.drinking = lifestyle.drinking.trim();
    }
    if (Object.keys(lifestylePayload).length) {
      dealbreakers.lifestyle = lifestylePayload;
    }
  }
  if (Object.keys(family).length) {
    dealbreakers.family = family;
  }

  return dealbreakers;
}

function buildPoliticsPayload(submission: IntakeSubmitInput): Record<string, unknown> | null {
  if (!submission.preferences.politicsConsent) {
    return null;
  }
  return {
    leaning: submission.preferences.politicalLeaning ?? "prefer_not",
    importance: submission.preferences.politicalImportance ?? "not_important",
    openness: submission.preferences.politicalOpenness ?? "prefer_not",
  };
}

export function buildLocationValues(submission: IntakeSubmitInput): Record<string, unknown> {
  const normalizedCityState = splitCityState(submission.location.city);
  const explicitState = normalizeLocationState(submission.location.state);
  const availability = submission.location.availability;
  const coordinates = normalizeCoordinates(submission.location.coordinates);
  const dealbreakers = buildDealbreakersPayload(submission);
  const politics = buildPoliticsPayload(submission);

  return {
    city: normalizedCityState.city ?? null,
    // Prefer the independently captured/geocoded state. Fall back to the
    // legacy "City, ST" format so older clients remain launch-checkable.
    state: explicitState ?? normalizeLocationState(normalizedCityState.state) ?? null,
    postal_code: submission.location.postalCode ?? null,
    coordinates: coordinates ?? null,
    distance_km: submission.location.willingToTravelKm ?? null,
    availability: availability?.typicalWeek ?? [],
    availability_raw: availability ?? null,
    timezone: availability?.timezone ?? null,
    budget: availability?.budget ?? null,
    pronouns: submission.basics.pronouns ?? null,
    gender_identities: normalizeStringArray(submission.basics.genderIdentities),
    orientation: normalizeStringArray(submission.basics.sexualOrientations),
    relationship_styles: normalizeStringArray(submission.basics.relationshipStyles),
    relationship_intent: submission.basics.relationshipIntent ?? null,
    height_cm: submission.basics.heightCm ?? null,
    values: normalizeStringArray(submission.preferences.values),
    interests: normalizeStringArray(submission.preferences.interests),
    politics_consent: submission.preferences.politicsConsent ?? false,
    politics,
    dealbreakers,
    age_min: submission.preferences.ageMin ?? null,
    age_max: submission.preferences.ageMax ?? null,
    matchmaker_notes: submission.review.notesForMatchmaker ?? null,
  };
}
