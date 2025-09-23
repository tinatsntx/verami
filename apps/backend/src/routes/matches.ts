import { Router } from "express";

import { ensureProfileEmbedding } from "../ai/embeddings";
import { validate } from "../middleware/validate";
import { buildExplanations } from "../match/explanations";
import { loadCandidateSnapshots } from "../match/candidateRepository";
import {
  evaluateCandidates,
  type MatchAnalysis,
  type MatchCandidate,
  type MatchContext,
  type Lifestyle,
  type Coordinates,
} from "../match/matchingEngine";
import { reRankWithPersona, type PersonaRerankItem } from "../match/reRanker";
import { prisma } from "../db/prisma";
import { matchQuerySchema, type MatchQueryInput, type MatchItem } from "../schemas/match";
import { isAIMatchmakerEnabled } from "../config/flags";

export const router = Router();

router.get("/", validate(matchQuerySchema, "query"), async (req, res) => {
  const { email, limit, cursor } = req.query as unknown as MatchQueryInput;
  const normalizedEmail = email.toLowerCase();
  const pageSize = Math.min(limit ?? 20, 50);
  const offset = parseCursor(cursor);

  const seeker = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: { profile: true, preferences: true, valuesMap: true },
  });

  if (!seeker || !seeker.profile) {
    return res.status(404).json({ ok: false, error: "user_not_found" });
  }

  const context = buildContext(seeker);

  const personaEnabled = isAIMatchmakerEnabled() && Boolean(process.env.OPENAI_API_KEY);

  if (personaEnabled) {
    try {
      await ensureProfileEmbedding({
        userId: seeker.id,
        values: context.values,
        interests: context.interests,
        bio: seeker.profile?.bio ?? null,
      });
    } catch (error) {
      console.warn("ensure_profile_embedding_failed", error);
    }
  }

  let candidateSnapshots = (await loadCandidateSnapshots(Math.max(pageSize * 3, 50))) as unknown as SnapshotInput[];
  candidateSnapshots = candidateSnapshots.filter((snapshot) => snapshot.id !== seeker.id);

  if (candidateSnapshots.length === 0 && process.env.NODE_ENV !== "production") {
    candidateSnapshots = seedCandidates();
  }

  const candidates: MatchCandidate[] = candidateSnapshots.map(mapSnapshotToMatchCandidate).filter(Boolean) as MatchCandidate[];

  const analyses = evaluateCandidates(candidates, context);

  let personaNarrative: string | undefined;
  let mergedAnalyses: Array<{ analysis: MatchAnalysis; persona?: PersonaRerankItem; finalScore: number }> = analyses.map((analysis) => ({
    analysis,
    finalScore: analysis.score,
  }));

  if (personaEnabled && analyses.length > 0) {
    const personaResult = await reRankWithPersona({ seeker: { context }, analyses });
    if (personaResult) {
      personaNarrative = personaResult.narrative ?? undefined;

      const seen = new Set<string>();
      const analysisById = new Map(analyses.map((entry) => [entry.candidate.id, entry]));
      const reordered: Array<{ analysis: MatchAnalysis; persona?: PersonaRerankItem; finalScore: number }> = [];

      for (const item of personaResult.items) {
        const matched = analysisById.get(item.id);
        if (!matched) continue;
        const blended = Math.round(matched.score * 0.7 + clampScore(item.score) * 100 * 0.3);
        reordered.push({ analysis: matched, persona: item, finalScore: blended });
        seen.add(item.id);
      }

      for (const analysis of analyses) {
        if (seen.has(analysis.candidate.id)) continue;
        reordered.push({ analysis, finalScore: analysis.score });
      }

      mergedAnalyses = reordered;
    }
  }

  const page = mergedAnalyses.slice(offset, offset + pageSize);
  const items: MatchItem[] = page.map(({ analysis, persona, finalScore }) =>
    toMatchItem(analysis, context, {
      persona,
      narrative: personaNarrative,
      scoreOverride: finalScore,
    }),
  );

  const nextCursor = offset + pageSize < mergedAnalyses.length ? String(offset + pageSize) : undefined;

  res.json({ ok: true, items, nextCursor });
});

function parseCursor(cursor?: string) {
  if (!cursor) return 0;
  const parsed = Number.parseInt(cursor, 10);
  if (Number.isNaN(parsed) || parsed < 0) return 0;
  return parsed;
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function buildContext(user: any): MatchContext {
  const mapData = (user?.valuesMap?.map ?? {}) as Record<string, unknown>;
  const preferences = user?.preferences;

  return {
    ageRange: {
      min: preferences?.ageMin ?? null,
      max: preferences?.ageMax ?? null,
    },
    maxDistanceKm: preferences?.maxDistanceKm ?? null,
    interests: normalizeList([
      ...extractStringArray(mapData.interests),
      ...extractStringArray(mapData.values),
      ...extractStringArray(mapData.favoriteInterests),
      ...extractStringArray(mapData.topInterests),
    ]),
    availability: extractAvailability(mapData),
    lifestyle: extractLifestyle(mapData),
    dealbreakers: normalizeList(jsonStringArray(preferences?.dealbreakers)),
    intent:
      typeof mapData.intent === "string"
        ? (mapData.intent as MatchContext["intent"])
        : typeof mapData.relationshipIntent === "string"
        ? (mapData.relationshipIntent as MatchContext["intent"])
        : null,
    location: extractCoordinates(mapData),
  };
}
type SnapshotInput = {
  id: string;
  name?: string | null;
  displayName?: string | null;
  pronouns?: string | null;
  city?: string | null;
  neighborhood?: string | null;
  occupation?: string | null;
  age?: number | null;
  interests?: string[];
  values?: string[];
  availability?: string[];
  lifestyle?: Lifestyle | null;
  dealbreakers?: string[];
  readyFor?: string[] | null;
  tagline?: string | null;
  about?: string | null;
  location?: Coordinates | null;
};

function mapSnapshotToMatchCandidate(snapshot: SnapshotInput): MatchCandidate | null {
  if (!snapshot?.id) return null;

  const resolvedName = snapshot.name ?? snapshot.displayName ?? snapshot.id;
  const interests = normalizeList(snapshot.interests ?? snapshot.values ?? []);
  const availability = normalizeList(snapshot.availability ?? []);
  const dealbreakers = normalizeList(snapshot.dealbreakers ?? []);
  const readyFor = Array.isArray(snapshot.readyFor) ? normalizeList(snapshot.readyFor) : null;

  return {
    id: snapshot.id,
    displayName: snapshot.displayName ?? snapshot.name ?? null,
    name: resolvedName,
    pronouns: snapshot.pronouns ?? null,
    city: snapshot.city ?? null,
    neighborhood: snapshot.neighborhood ?? null,
    occupation: snapshot.occupation ?? null,
    age: typeof snapshot.age === "number" ? snapshot.age : null,
    interests,
    values: normalizeList(snapshot.values ?? []),
    availability,
    lifestyle: snapshot.lifestyle ?? null,
    dealbreakers,
    readyFor: readyFor?.length ? readyFor : null,
    tagline: snapshot.tagline ?? null,
    about: snapshot.about ?? null,
    location: snapshot.location ?? null,
  };
}
type MatchItemOptions = {
  persona?: PersonaRerankItem;
  narrative?: string;
  scoreOverride?: number;
};

function toMatchItem(analysis: MatchAnalysis, context: MatchContext, options?: MatchItemOptions): MatchItem {
  const explanations = buildExplanations(analysis, context);
  const computedScore = typeof options?.scoreOverride === "number" ? options.scoreOverride : analysis.score;
  const finalScore = Math.max(0, Math.min(100, Math.round(computedScore)));

  const personaReasons = options?.persona?.reasons ?? [];
  const personaConflicts = options?.persona?.conflicts ?? [];
  const personaNarrative = options?.narrative?.trim();

  const hasPersonaDetails = Boolean(personaNarrative) || personaReasons.length > 0 || personaConflicts.length > 0;

  return {
    id: analysis.candidate.id,
    score: finalScore,
    reasons: explanations.reasons,
    conflicts: explanations.conflicts,
    safeProfileSummary: {
      displayName: analysis.candidate.displayName ?? undefined,
      city: analysis.candidate.city ?? undefined,
    },
    explanations: hasPersonaDetails
      ? {
          personaNarrative: personaNarrative && personaNarrative.length > 0 ? personaNarrative : undefined,
          personaReasons: personaReasons.length > 0 ? personaReasons : undefined,
          personaConflicts: personaConflicts.length > 0 ? personaConflicts : undefined,
        }
      : undefined,
  };
}

function extractStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function jsonStringArray(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function extractAvailability(mapData: Record<string, unknown>): string[] {
  const availability = mapData.availability;
  if (Array.isArray(availability)) {
    return normalizeList(availability);
  }
  if (typeof availability === "object" && availability) {
    const record = availability as Record<string, unknown>;
    if (Array.isArray(record.typicalWeek)) {
      return normalizeList(record.typicalWeek as string[]);
    }
  }
  return [];
}

function extractLifestyle(mapData: Record<string, unknown>): Lifestyle | null {
  const lifestyle = mapData.lifestyle;
  if (typeof lifestyle !== "object" || !lifestyle) return null;
  const record = lifestyle as Record<string, unknown>;
  const smoking = typeof record.smoking === "string" ? (record.smoking as Lifestyle["smoking"]) : null;
  const drinking = typeof record.drinking === "string" ? (record.drinking as Lifestyle["drinking"]) : null;
  const wantsKids = typeof record.wantsKids === "string"
    ? (record.wantsKids as Lifestyle["wantsKids"])
    : typeof record.wants_kids === "string"
    ? (record.wants_kids as Lifestyle["wantsKids"])
    : null;

  if (!smoking && !drinking && !wantsKids) return null;

  return { smoking, drinking, wantsKids };
}

function extractCoordinates(mapData: Record<string, unknown>): Coordinates | null {
  const raw = (mapData.location ?? mapData.coordinates) as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object") return null;
  const latitude = typeof raw.latitude === "number" ? raw.latitude : undefined;
  const longitude = typeof raw.longitude === "number" ? raw.longitude : undefined;
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  return { latitude, longitude };
}

function normalizeList(values: string[] | undefined | null): string[] {
  if (!values?.length) return [];
  return Array.from(new Set(values.map((value) => value.trim()).filter((value) => value.length > 0)));
}

function seedCandidates(): SnapshotInput[] {
  return [
    {
      id: "demo-1",
      name: "Alex Kim",
      displayName: "Alex Kim",
      city: "Seattle",
      age: 32,
      interests: ["hiking", "coffee tastings", "live music"],
      values: ["adventure", "curiosity"],
      availability: ["Weekends", "Evenings"],
      lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
      dealbreakers: ["Dishonesty"],
      location: { latitude: 47.6062, longitude: -122.3321 },
    },
    {
      id: "demo-2",
      name: "Jordan Lee",
      displayName: "Jordan Lee",
      city: "Austin",
      age: 29,
      interests: ["pickleball", "farmers markets", "live music"],
      values: ["community", "fun"],
      availability: ["Mornings", "Weekends"],
      lifestyle: { smoking: "no", drinking: "no", wantsKids: "yes" },
      dealbreakers: ["Smoking"],
      location: { latitude: 30.2672, longitude: -97.7431 },
    },
    {
      id: "demo-3",
      name: "Taylor Morgan",
      displayName: "Taylor Morgan",
      city: "New York",
      age: 35,
      interests: ["gallery hopping", "yoga", "volunteering"],
      values: ["creativity", "service"],
      availability: ["Evenings"],
      lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
      dealbreakers: [],
      location: { latitude: 40.7128, longitude: -74.006 },
    },
    {
      id: "demo-4",
      name: "Sam Patel",
      displayName: "Sam Patel",
      city: "Chicago",
      age: 33,
      interests: ["board games", "cooking", "runs"],
      values: ["playfulness", "ambition"],
      availability: ["Weeknights", "Weekends"],
      lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "yes" },
      dealbreakers: [],
      location: { latitude: 41.8781, longitude: -87.6298 },
    },
    {
      id: "demo-5",
      name: "Morgan Blake",
      displayName: "Morgan Blake",
      city: "Denver",
      age: 31,
      interests: ["trail running", "climbing", "coffee"],
      values: ["adventure", "wellness"],
      availability: ["Mornings", "Weekends"],
      lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
      dealbreakers: [],
      location: { latitude: 39.7392, longitude: -104.9903 },
    },
    {
      id: "demo-6",
      name: "Jamie Chen",
      displayName: "Jamie Chen",
      city: "San Francisco",
      age: 30,
      interests: ["tech meetups", "photography", "wine tasting"],
      values: ["creativity", "ambition"],
      availability: ["Weeknights"],
      lifestyle: { smoking: "no", drinking: "yes", wantsKids: "open" },
      dealbreakers: [],
      location: { latitude: 37.7749, longitude: -122.4194 },
    },
    {
      id: "demo-7",
      name: "Casey Rivera",
      displayName: "Casey Rivera",
      city: "Portland",
      age: 34,
      interests: ["cycling", "gardening", "book clubs"],
      values: ["community", "wellness"],
      availability: ["Weekends"],
      lifestyle: { smoking: "no", drinking: "no", wantsKids: "open" },
      dealbreakers: [],
      location: { latitude: 45.5152, longitude: -122.6784 },
    },
    {
      id: "demo-8",
      name: "Riley Brooks",
      displayName: "Riley Brooks",
      city: "Los Angeles",
      age: 28,
      interests: ["film", "yoga", "farmers markets"],
      values: ["creativity", "balance"],
      availability: ["Mornings", "Weekends"],
      lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
      dealbreakers: [],
      location: { latitude: 34.0522, longitude: -118.2437 },
    },
    {
      id: "demo-9",
      name: "Harper Singh",
      displayName: "Harper Singh",
      city: "Boston",
      age: 36,
      interests: ["museum nights", "running", "lectures"],
      values: ["learning", "wellness"],
      availability: ["Evenings"],
      lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "yes" },
      dealbreakers: [],
      location: { latitude: 42.3601, longitude: -71.0589 },
    },
    {
      id: "demo-10",
      name: "Devin Flores",
      displayName: "Devin Flores",
      city: "Miami",
      age: 32,
      interests: ["beach volleyball", "cooking", "travel"],
      values: ["adventure", "connection"],
      availability: ["Weekends"],
      lifestyle: { smoking: "no", drinking: "yes", wantsKids: "open" },
      dealbreakers: [],
      location: { latitude: 25.7617, longitude: -80.1918 },
    },
  ];
}










