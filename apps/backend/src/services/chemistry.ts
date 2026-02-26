import { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import sharp from "sharp";

import { prisma } from "../db/prisma";
import { deleteTrustMedia, downloadTrustMedia, uploadChemistryMedia } from "./trustMediaStorage";
import {
  buildChemistryProfile,
  CHEMISTRY_ALLOWED_TAGS,
  extractTagsFromImage,
  mapModelLabelsToTags,
} from "@duet/shared";

export type ChemistryMode = "off" | "on";
export type ChemistryStatus = "off" | "pending" | "ready" | "error";

export type ChemistryInsights = {
  activityThemesTopK: string[];
  environmentMix: {
    indoorPct: number;
    outdoorPct: number;
    cityPct: number;
    naturePct: number;
  };
  socialMix: {
    soloPct: number;
    groupPct: number;
    petPct: number;
  };
  eventMix: {
    concertsPct: number;
    sportsPct: number;
    travelPct: number;
  };
  photoVarietyScore: number;
  qualitySummary: {
    blurryPct: number;
    lowLightPct: number;
  };
};

export type ChemistryState = {
  enabled: boolean;
  status: ChemistryStatus;
  tags: string[];
  updatedAt: string | null;
  photoCount: number;
  maxPhotos: number;
  consentAt: string | null;
  hasInsights: boolean;
};

type ChemistryScanSessionStatus = "active" | "completed" | "expired";

const truthyValues = new Set(["1", "true", "yes", "on"]);
const allowedTagsSet = new Set<string>(CHEMISTRY_ALLOWED_TAGS);
const sensitivePattern = /(race|ethnic|relig|politic|health|diagnos|orientation|gender|age|attractiveness)/i;

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== "string") {
    return fallback;
  }
  return truthyValues.has(value.trim().toLowerCase());
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") {
      continue;
    }
    const normalized = entry.trim().toLowerCase().replace(/\s+/g, "_");
    if (!normalized || sensitivePattern.test(normalized) || !allowedTagsSet.has(normalized) || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    tags.push(normalized);
  }
  return tags;
}

function isMissingChemistryTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "P2021" && (table.includes("chemistry_photos") || table.includes("users") || table.includes("chemistry_scan_sessions"))) {
    return true;
  }
  if (code === "P2022" && typeof candidate.meta?.column === "string" && String(candidate.meta.column).includes("chemistry_")) {
    return true;
  }
  return message.includes("chemistry_") && (message.includes("does not exist") || message.includes("not found"));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function buildChemistryEmbeddingPayload(tags: string[], insights: ChemistryInsights): Prisma.InputJsonValue {
  const sortedAllowlist = [...CHEMISTRY_ALLOWED_TAGS];
  const vector = sortedAllowlist.map((tag) => (tags.includes(tag) ? 1 : 0));
  return {
    vector,
    insights,
    taxonomyVersion: process.env.CHEMISTRY_ALLOWED_TAGS_VERSION ?? "v1",
  } as Prisma.InputJsonValue;
}

function percentage(value: number, total: number): number {
  if (!Number.isFinite(value) || total <= 0) return 0;
  return round2((value / total) * 100);
}

function extractInsightsFromTags(tags: string[], photoCount: number, blurryCount: number, lowLightCount: number): ChemistryInsights {
  const tagSet = new Set(tags);
  const topThemes = [...tags].slice(0, 8);
  const activityThemesTopK = topThemes.length ? topThemes : ["community_events"];
  const totalPhotos = Math.max(1, photoCount);

  const outdoorSignal = ["hiking", "outdoors", "nature", "camping", "running", "cycling"].filter((tag) => tagSet.has(tag)).length;
  const indoorSignal = ["cooking", "coffee", "reading", "movies", "gaming", "art", "museums"].filter((tag) => tagSet.has(tag)).length;
  const citySignal = ["community_events", "live_music", "concerts", "museums", "art", "fashion"].filter((tag) => tagSet.has(tag)).length;
  const natureSignal = ["nature", "hiking", "mountains", "beach", "camping"].filter((tag) => tagSet.has(tag)).length;

  const groupSignal = ["community_events", "concerts", "dancing", "sports"].filter((tag) => tagSet.has(tag)).length;
  const soloSignal = ["reading", "yoga", "running", "coffee", "photography"].filter((tag) => tagSet.has(tag)).length;
  const petSignal = ["dogs", "cats", "pets"].filter((tag) => tagSet.has(tag)).length;

  const concertsSignal = ["live_music", "concerts", "dancing"].filter((tag) => tagSet.has(tag)).length;
  const sportsSignal = ["sports", "fitness", "running", "cycling"].filter((tag) => tagSet.has(tag)).length;
  const travelSignal = ["travel", "road_trips", "beach", "mountains", "camping"].filter((tag) => tagSet.has(tag)).length;

  const denominator = Math.max(1, tagSet.size);
  const photoVarietyScore = round2(clamp((tagSet.size / Math.max(4, totalPhotos * 2)) * 100, 0, 100));

  return {
    activityThemesTopK,
    environmentMix: {
      indoorPct: percentage(indoorSignal, denominator),
      outdoorPct: percentage(outdoorSignal, denominator),
      cityPct: percentage(citySignal, denominator),
      naturePct: percentage(natureSignal, denominator),
    },
    socialMix: {
      soloPct: percentage(soloSignal, denominator),
      groupPct: percentage(groupSignal, denominator),
      petPct: percentage(petSignal, denominator),
    },
    eventMix: {
      concertsPct: percentage(concertsSignal, denominator),
      sportsPct: percentage(sportsSignal, denominator),
      travelPct: percentage(travelSignal, denominator),
    },
    photoVarietyScore,
    qualitySummary: {
      blurryPct: percentage(blurryCount, totalPhotos),
      lowLightPct: percentage(lowLightCount, totalPhotos),
    },
  };
}

async function inferPhotoQuality(image: Buffer): Promise<{ blurry: boolean; lowLight: boolean }> {
  const stats = await sharp(image, { failOnError: false }).stats();
  const channelMeans = stats.channels.map((channel) => channel.mean);
  const channelStdev = stats.channels.map((channel) => channel.stdev);
  const brightness = channelMeans.length
    ? channelMeans.reduce((sum, value) => sum + value, 0) / channelMeans.length
    : 0;
  const contrast = channelStdev.length
    ? channelStdev.reduce((sum, value) => sum + value, 0) / channelStdev.length
    : 0;
  return {
    blurry: contrast < 18,
    lowLight: brightness < 70,
  };
}

export function chemistryMode(): ChemistryMode {
  return (process.env.CHEMISTRY_MODE ?? "").trim().toLowerCase() === "on" ? "on" : "off";
}

export function chemistryEnabled(): boolean {
  return chemistryMode() === "on";
}

export function chemistryMaxPhotos(): number {
  return Math.min(150, Math.max(1, parsePositiveInt(process.env.CHEMISTRY_MAX_PHOTOS, 12)));
}

export function chemistryDeleteRaw(): boolean {
  return parseBoolean(process.env.CHEMISTRY_DELETE_RAW, true);
}

export function chemistryDropCount(): number {
  return Math.min(10, Math.max(1, parsePositiveInt(process.env.CHEMISTRY_DROP_COUNT, 3)));
}

export function chemistryScanSessionTtlMinutes(): number {
  return Math.min(60, Math.max(5, parsePositiveInt(process.env.CHEMISTRY_SCAN_SESSION_TTL_MINUTES, 20)));
}

export function chemistryScanUploadCap(): number {
  return Math.min(150, Math.max(5, parsePositiveInt(process.env.CHEMISTRY_SCAN_UPLOAD_CAP, 100)));
}

export function computeJaccard(left: string[], right: string[]): number {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  if (!leftSet.size && !rightSet.size) {
    return 0;
  }
  let overlap = 0;
  for (const value of leftSet) {
    if (rightSet.has(value)) {
      overlap += 1;
    }
  }
  const union = new Set([...leftSet, ...rightSet]).size;
  return union ? overlap / union : 0;
}

export async function getChemistryState(userId: string): Promise<ChemistryState> {
  if (!chemistryEnabled()) {
    return {
      enabled: false,
      status: "off",
      tags: [],
      updatedAt: null,
      photoCount: 0,
      maxPhotos: chemistryMaxPhotos(),
      consentAt: null,
      hasInsights: false,
    };
  }
  try {
    const [user, photoCount] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          chemistryStatus: true,
          chemistryTags: true,
          chemistryUpdatedAt: true,
          chemistryConsentAt: true,
          chemistryEmbeddingJson: true,
        },
      }),
      prisma.chemistryPhoto.count({
        where: { userId },
      }),
    ]);

    const embeddingRecord = asRecord(user?.chemistryEmbeddingJson);
    const hasInsights = typeof embeddingRecord.insights === "object" && embeddingRecord.insights !== null;

    return {
      enabled: true,
      status: (user?.chemistryStatus as ChemistryStatus | undefined) ?? "off",
      tags: normalizeTags(user?.chemistryTags ?? []),
      updatedAt: user?.chemistryUpdatedAt?.toISOString() ?? null,
      photoCount,
      maxPhotos: chemistryMaxPhotos(),
      consentAt: user?.chemistryConsentAt?.toISOString() ?? null,
      hasInsights,
    };
  } catch (error) {
    if (!isMissingChemistryTableError(error)) {
      throw error;
    }
    return {
      enabled: true,
      status: "error",
      tags: [],
      updatedAt: null,
      photoCount: 0,
      maxPhotos: chemistryMaxPhotos(),
      consentAt: null,
      hasInsights: false,
    };
  }
}

export async function addChemistryPhoto(userId: string, file: Express.Multer.File): Promise<{ id: string; storageKey: string }> {
  if (!chemistryEnabled()) {
    throw new Error("chemistry_disabled");
  }
  const maxPhotos = chemistryMaxPhotos();
  const count = await prisma.chemistryPhoto.count({ where: { userId } });
  if (count >= maxPhotos) {
    throw new Error("chemistry_photo_limit");
  }
  const storageKey = await uploadChemistryMedia(userId, file);
  const row = await prisma.chemistryPhoto.create({
    data: {
      userId,
      storageKey,
      status: "uploaded",
      deleteAt: chemistryDeleteRaw() ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null,
    },
    select: { id: true, storageKey: true },
  });

  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryStatus: "pending",
      chemistryConsentAt: new Date(),
    },
  });
  return row;
}

export async function deleteChemistryPhoto(userId: string, photoId: string): Promise<void> {
  const row = await prisma.chemistryPhoto.findFirst({
    where: { id: photoId, userId },
    select: { storageKey: true },
  });
  if (!row) {
    throw new Error("chemistry_photo_not_found");
  }
  await prisma.chemistryPhoto.deleteMany({
    where: { id: photoId, userId },
  });
  await deleteTrustMedia("chemistry", row.storageKey);
}

export async function updateChemistryTags(userId: string, tags: string[]): Promise<string[]> {
  const normalized = normalizeTags(tags).slice(0, 20);
  const insights = extractInsightsFromTags(normalized, 0, 0, 0);
  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryTags: normalized,
      chemistryUpdatedAt: new Date(),
      chemistryStatus: chemistryEnabled() ? "ready" : "off",
      chemistryEmbeddingJson: buildChemistryEmbeddingPayload(normalized, insights),
      chemistryConsentAt: new Date(),
    },
  });
  return normalized;
}

async function resolveChemistryScanSession(token: string): Promise<{
  id: string;
  userId: string;
  status: ChemistryScanSessionStatus;
  uploadedCount: number;
  expiresAt: Date;
}> {
  const session = await prisma.chemistryScanSession.findUnique({
    where: { token },
    select: {
      id: true,
      userId: true,
      status: true,
      uploadedCount: true,
      expiresAt: true,
    },
  });
  if (!session) {
    throw new Error("chemistry_scan_session_not_found");
  }
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.chemistryScanSession.update({
      where: { id: session.id },
      data: { status: "expired" },
    });
    throw new Error("chemistry_scan_session_expired");
  }
  if (session.status !== "active") {
    throw new Error("chemistry_scan_session_closed");
  }
  return session as {
    id: string;
    userId: string;
    status: ChemistryScanSessionStatus;
    uploadedCount: number;
    expiresAt: Date;
  };
}

export async function createChemistryScanSession(userId: string): Promise<{
  token: string;
  expiresAt: string;
}> {
  if (!chemistryEnabled()) {
    throw new Error("chemistry_disabled");
  }
  const token = randomBytes(20).toString("hex");
  const expiresAt = new Date(Date.now() + chemistryScanSessionTtlMinutes() * 60 * 1000);
  await prisma.chemistryScanSession.create({
    data: {
      userId,
      token,
      status: "active",
      expiresAt,
      uploadedCount: 0,
      metadata: Prisma.JsonNull,
    },
  });
  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryStatus: "pending",
      chemistryConsentAt: new Date(),
    },
  });
  return {
    token,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function getChemistryScanSession(token: string): Promise<{
  userId: string;
  expiresAt: string;
  status: string;
  uploadedCount: number;
}> {
  const session = await resolveChemistryScanSession(token);
  return {
    userId: session.userId,
    expiresAt: session.expiresAt.toISOString(),
    status: session.status,
    uploadedCount: session.uploadedCount,
  };
}

export async function addChemistryPhotoFromScanSession(token: string, file: Express.Multer.File): Promise<{
  userId: string;
  photoId: string;
}> {
  const session = await resolveChemistryScanSession(token);
  if (session.uploadedCount >= chemistryScanUploadCap()) {
    throw new Error("chemistry_scan_upload_cap");
  }
  const created = await addChemistryPhoto(session.userId, file);
  await prisma.chemistryScanSession.update({
    where: { id: session.id },
    data: {
      uploadedCount: { increment: 1 },
    },
  });
  return {
    userId: session.userId,
    photoId: created.id,
  };
}

export async function completeChemistryScanSession(token: string, metadata?: Record<string, unknown>): Promise<{ userId: string }> {
  const session = await resolveChemistryScanSession(token);
  await prisma.chemistryScanSession.update({
    where: { id: session.id },
    data: {
      status: "completed",
      completedAt: new Date(),
      metadata: (metadata ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    },
  });
  return { userId: session.userId };
}

export async function resetChemistryArtifacts(userId: string): Promise<void> {
  const photos = await prisma.chemistryPhoto.findMany({
    where: { userId },
    select: { id: true, storageKey: true },
  });
  await Promise.all(
    photos.map(async (photo) => {
      try {
        await deleteTrustMedia("chemistry", photo.storageKey);
      } catch {
        // Best effort.
      }
    }),
  );
  await prisma.$transaction(async (tx) => {
    await tx.chemistryPhoto.deleteMany({ where: { userId } });
    await tx.chemistryScanSession.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: {
        chemistryStatus: "off",
        chemistryTags: [],
        chemistryUpdatedAt: null,
        chemistryEmbeddingJson: Prisma.JsonNull,
        chemistryConsentAt: null,
      },
    });
  });
}

export async function processChemistryUploads(userId: string): Promise<{ tags: string[]; summary: string }> {
  if (!chemistryEnabled()) {
    return { tags: [], summary: "Chemistry is disabled." };
  }
  const photos = await prisma.chemistryPhoto.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: chemistryMaxPhotos(),
  });

  const extractedTags: string[] = [];
  let blurryCount = 0;
  let lowLightCount = 0;
  for (const photo of photos) {
    try {
      const image = await downloadTrustMedia("chemistry", photo.storageKey);
      const tags = await extractTagsFromImage(image, {
        fileName: photo.storageKey.split("/").pop() ?? undefined,
      });
      const quality = await inferPhotoQuality(image);
      if (quality.blurry) {
        blurryCount += 1;
      }
      if (quality.lowLight) {
        lowLightCount += 1;
      }
      extractedTags.push(...tags);
      await prisma.chemistryPhoto.update({
        where: { id: photo.id },
        data: { status: "processed", processedAt: new Date() },
      });
      if (chemistryDeleteRaw()) {
        await deleteTrustMedia("chemistry", photo.storageKey);
      }
    } catch (error) {
      await prisma.chemistryPhoto.update({
        where: { id: photo.id },
        data: { status: "error" },
      });
      console.warn("[chemistry] failed to process photo", {
        userId,
        photoId: photo.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const userContext = await prisma.valuesMap.findUnique({
    where: { userId },
    select: { map: true },
  });
  const map = (userContext?.map ?? {}) as Record<string, unknown>;
  const contextLabels = [
    ...normalizeTags(map.interests as unknown[]),
    ...mapModelLabelsToTags(asStringArray(map.values)),
  ];
  const profile = buildChemistryProfile([...extractedTags, ...contextLabels], []);
  const tags = normalizeTags(profile.tags).slice(0, 20);
  const insights = extractInsightsFromTags(tags, photos.length, blurryCount, lowLightCount);

  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryStatus: "ready",
      chemistryTags: tags,
      chemistryUpdatedAt: new Date(),
      chemistryEmbeddingJson: buildChemistryEmbeddingPayload(tags, insights),
      chemistryConsentAt: new Date(),
    },
  });

  return {
    tags,
    summary: profile.summary,
  };
}
