import type {
  CandidateSnapshot,
  PoliticalImportance,
  PoliticalLeaning,
  PoliticalOpenness,
} from "./matchingEngine";
import { prisma } from "../db/prisma";

type CandidateSource = Awaited<ReturnType<typeof loadRawCandidates>>[number];

async function loadRawCandidates(limit: number) {
  return prisma.user.findMany({
    include: {
      profile: true,
      valuesMap: true,
      preferences: true
    },
    take: limit,
    orderBy: { createdAt: "desc" }
  });
}

function safeArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function extractDealbreakerList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return safeArray(value);
  }
  if (!value || typeof value !== "object") {
    return [];
  }
  const record = value as Record<string, unknown>;
  const fromMustNot = safeArray(record.must_not ?? record.mustNot);
  const fromSafety = safeArray(record.safety);
  return Array.from(new Set([...fromMustNot, ...fromSafety]));
}

function safeLifestyle(value: unknown): CandidateSnapshot["lifestyle"] {
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return {
      smoking: typeof record.smoking === "string" ? (record.smoking as any) : null,
      drinking: typeof record.drinking === "string" ? (record.drinking as any) : null,
      wantsKids:
        typeof record.wantsKids === "string"
          ? (record.wantsKids as any)
          : typeof record.wants_kids === "string"
          ? (record.wants_kids as any)
          : null,
    };
  }
  return null;
}

function safeString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function safeBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function safeHeightCm(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  if (value < 91 || value > 272) {
    return null;
  }
  return Math.round(value);
}

function safePoliticalLeaning(value: unknown): PoliticalLeaning | null {
  return value === "conservative" || value === "moderate" || value === "liberal" || value === "other" || value === "prefer_not"
    ? value
    : null;
}

function safePoliticalImportance(value: unknown): PoliticalImportance | null {
  return value === "not_important" || value === "somewhat" || value === "important" || value === "dealbreaker"
    ? value
    : null;
}

function safePoliticalOpenness(value: unknown): PoliticalOpenness | null {
  return value === "yes" || value === "maybe" || value === "no" || value === "prefer_not" ? value : null;
}

function safePolitics(value: unknown, consent: unknown): CandidateSnapshot["politics"] {
  const consentValue = safeBoolean(consent);
  if (consentValue === false) {
    return { consent: false };
  }
  if (!value || typeof value !== "object") {
    return consentValue ? { consent: consentValue } : null;
  }
  const record = value as Record<string, unknown>;
  const leaning = safePoliticalLeaning(record.leaning);
  const importance = safePoliticalImportance(record.importance);
  const openness = safePoliticalOpenness(record.openness);
  return {
    consent: consentValue ?? true,
    leaning,
    importance,
    openness,
  };
}

function parseCoordinates(value: unknown): CandidateSnapshot["location"] | null {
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

function calculateAge(birthdate?: Date | null): number | null {
  if (!birthdate) return null;
  const now = new Date();
  const diff = now.getTime() - birthdate.getTime();
  const ageDate = new Date(diff);
  return Math.abs(ageDate.getUTCFullYear() - 1970);
}

export async function loadCandidateSnapshots(limit = 50): Promise<CandidateSnapshot[]> {
  const users = await loadRawCandidates(limit);

  const snapshots = users.map((user: CandidateSource): CandidateSnapshot | null => {
    const profile = user.profile;
    if (!profile) return null;

    const mapData = (user.valuesMap?.map ?? {}) as Record<string, unknown>;
    const values = safeArray(mapData.values);
    if (values.length === 0) return null;

    const interests = safeArray(mapData.interests);
    const dealbreakersFromProfile = extractDealbreakerList(mapData.dealbreakers);
    const dealbreakers = dealbreakersFromProfile.length
      ? dealbreakersFromProfile
      : extractDealbreakerList(user.preferences?.dealbreakers);
    const readyFor = safeArray(mapData.readyFor);
    const location = parseCoordinates(mapData.coordinates);
    const heightCm = safeHeightCm(mapData.height_cm);
    const politics = safePolitics(mapData.politics, mapData.politics_consent);

    const candidate: CandidateSnapshot = {
      id: user.id,
      name: profile.displayName,
      age: calculateAge(profile.birthdate),
      pronouns: safeString(mapData.pronouns),
      city: safeString(mapData.city),
      neighborhood: safeString(mapData.neighborhood),
      occupation: safeString(mapData.occupation),
      tagline: safeString(mapData.tagline) ?? safeString(profile.bio),
      about: safeString(profile.bio),
      values,
      dealbreakers,
      interests,
      lifestyle: safeLifestyle(mapData.lifestyle),
      readyFor: readyFor.length ? readyFor : null,
      location: location ?? undefined,
      heightCm,
      politics,
    };

    return candidate;
  });

  return snapshots.filter((candidate: CandidateSnapshot | null): candidate is CandidateSnapshot => candidate !== null);
}
