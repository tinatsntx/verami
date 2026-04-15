import { Prisma } from "../prismaClient";
import { randomBytes } from "crypto";
import sharp from "sharp";

import { chemistryV2Enabled } from "../config/flags";
import { prisma } from "../db/prisma";
import { deleteTrustMedia, downloadTrustMedia, uploadChemistryMedia } from "./trustMediaStorage";
import {
  analyzeChemistryV2Photo,
  buildChemistryProviderImageDataUrl,
  buildDefaultChemistryConsentV2,
  buildChemistrySelectableProfilePhotos,
  buildChemistryV2SessionMetadata,
  downloadChemistrySourcePhotoBytes,
  generateChemistryInsightsV2,
  parseChemistryConsentV2,
  parseChemistryInsightsV2,
  parseChemistryV2SessionMetadata,
  type ChemistryConsentV2,
  type ChemistrySelectableProfilePhoto,
  type ChemistryV2Modules,
  type ChemistryV2ProviderPhotoInput,
  type ChemistryV2SessionMetadata,
  type ChemistryV2PhotoRef,
} from "./chemistryV2";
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
  consentVersion: "v2" | null;
  modules: ChemistryV2Modules;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: ChemistrySelectableProfilePhoto[];
  insightsVersion: "v2" | null;
  provider: string | null;
  confidence: number | null;
};

export type ChemistrySessionCreateInput = {
  modules: ChemistryV2Modules;
  selectedPhotoIds: string[];
  bodyPresentationConfirmed?: boolean;
};

type ChemistryScanSessionStatus = "active" | "completed" | "expired";

type ResolvedChemistryV2Selection = {
  consent: ChemistryConsentV2;
  selectedPhotos: ChemistryV2PhotoRef[];
  availablePhotos: ChemistrySelectableProfilePhoto[];
};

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

async function listChemistrySelectableProfilePhotosForUser(userId: string): Promise<ChemistrySelectableProfilePhoto[]> {
  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { photos: true },
  });
  return buildChemistrySelectableProfilePhotos(profile?.photos ?? [], chemistryMaxPhotos());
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
  if (typeof process.env.CHEMISTRY_ENABLED === "string" && !parseBoolean(process.env.CHEMISTRY_ENABLED, false)) {
    return "off";
  }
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
  const maxPhotos = chemistryMaxPhotos();
  const disabledState: ChemistryState = {
    enabled: false,
    status: "off",
    tags: [],
    updatedAt: null,
    photoCount: 0,
    maxPhotos,
    consentAt: null,
    hasInsights: false,
    consentVersion: null,
    modules: buildDefaultChemistryConsentV2([]).modules,
    selectedPhotoIds: [],
    bodyConsentAt: null,
    availablePhotos: [],
    insightsVersion: null,
    provider: null,
    confidence: null,
  };
  if (!chemistryEnabled()) {
    return disabledState;
  }
  try {
    const [user, legacyPhotoCount, availablePhotos] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          chemistryStatus: true,
          chemistryTags: true,
          chemistryUpdatedAt: true,
          chemistryConsentAt: true,
          chemistryConsentJson: true,
          chemistryInsightsJson: true,
          chemistryEmbeddingJson: true,
        },
      }),
      prisma.chemistryPhoto.count({
        where: { userId },
      }),
      listChemistrySelectableProfilePhotosForUser(userId),
    ]);

    const availablePhotoIds = availablePhotos.map((photo) => photo.id);
    const defaultConsent = buildDefaultChemistryConsentV2(availablePhotoIds);
    const consent = parseChemistryConsentV2(user?.chemistryConsentJson, availablePhotoIds) ?? defaultConsent;
    const insights = parseChemistryInsightsV2(user?.chemistryInsightsJson);
    const embeddingRecord = asRecord(user?.chemistryEmbeddingJson);
    const hasLegacyInsights = typeof embeddingRecord.insights === "object" && embeddingRecord.insights !== null;
    const hasInsights = Boolean(insights) || hasLegacyInsights;
    const photoCount = consent.selectedPhotoIds.length > 0 ? consent.selectedPhotoIds.length : legacyPhotoCount;

    return {
      enabled: true,
      status: (user?.chemistryStatus as ChemistryStatus | undefined) ?? "off",
      tags: normalizeTags(user?.chemistryTags ?? []),
      updatedAt: user?.chemistryUpdatedAt?.toISOString() ?? null,
      photoCount,
      maxPhotos,
      consentAt: user?.chemistryConsentAt?.toISOString() ?? null,
      hasInsights,
      consentVersion: consent.enabled ? "v2" : null,
      modules: consent.modules,
      selectedPhotoIds: consent.selectedPhotoIds,
      bodyConsentAt: consent.bodyConsentAt,
      availablePhotos,
      insightsVersion: insights?.version ?? null,
      provider: insights?.provider ?? null,
      confidence: insights?.confidence ?? null,
    };
  } catch (error) {
    if (!isMissingChemistryTableError(error)) {
      throw error;
    }
    return {
      ...disabledState,
      enabled: true,
      status: "error",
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
      chemistryConsentJson: Prisma.JsonNull,
      chemistryInsightsJson: Prisma.JsonNull,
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
  metadata: Prisma.JsonValue | null;
}> {
  const session = await prisma.chemistryScanSession.findUnique({
    where: { token },
    select: {
      id: true,
      userId: true,
      status: true,
      uploadedCount: true,
      expiresAt: true,
      metadata: true,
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
    metadata: Prisma.JsonValue | null;
  };
}

async function resolveChemistryV2Selection(
  userId: string,
  input: ChemistrySessionCreateInput,
  currentMetadata?: ChemistryV2SessionMetadata | null,
): Promise<ResolvedChemistryV2Selection> {
  const availablePhotos = await listChemistrySelectableProfilePhotosForUser(userId);
  const selectedPhotoMap = new Map<string, ChemistryV2PhotoRef>();
  availablePhotos.forEach((photo) => {
    selectedPhotoMap.set(photo.id, { id: photo.id, sourceValue: photo.sourceValue });
  });
  const selectedPhotos = input.selectedPhotoIds
    .map((photoId) => selectedPhotoMap.get(photoId))
    .filter((photo): photo is ChemistryV2PhotoRef => Boolean(photo));
  if (!selectedPhotos.length) {
    throw new Error("chemistry_selected_photos_required");
  }
  if (!Object.values(input.modules).some(Boolean)) {
    throw new Error("chemistry_modules_required");
  }

  const bodyConsentAt = input.modules.bodyPresentation
    ? currentMetadata?.consent.bodyConsentAt ?? (input.bodyPresentationConfirmed ? new Date().toISOString() : null)
    : null;
  if (input.modules.bodyPresentation && !bodyConsentAt) {
    throw new Error("chemistry_body_consent_required");
  }

  return {
    consent: {
      enabled: true,
      version: "v2",
      capturedAt: new Date().toISOString(),
      bodyConsentAt,
      modules: input.modules,
      selectedPhotoIds: selectedPhotos.map((photo) => photo.id),
    },
    selectedPhotos,
    availablePhotos,
  };
}

function buildChemistryV2SessionMetadataWithExistingState(input: {
  consent: ChemistryConsentV2;
  selectedPhotos: ChemistryV2PhotoRef[];
  currentMetadata?: ChemistryV2SessionMetadata | null;
}): ChemistryV2SessionMetadata {
  return {
    ...buildChemistryV2SessionMetadata({
      consent: input.consent,
      selectedPhotos: input.selectedPhotos,
    }),
    scannedAssets: input.currentMetadata?.scannedAssets,
    uploadedAssets: input.currentMetadata?.uploadedAssets,
  };
}

async function buildChemistryScanSessionResponse(session: {
  userId: string;
  expiresAt: Date;
  status: ChemistryScanSessionStatus;
  uploadedCount: number;
  metadata: Prisma.JsonValue | null;
}): Promise<{
  userId: string;
  expiresAt: string;
  status: string;
  uploadedCount: number;
  selectedPhotoCount: number;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: ChemistrySelectableProfilePhoto[];
  modules: ChemistryV2Modules | null;
  version: "v2" | null;
}> {
  const metadata = parseChemistryV2SessionMetadata(session.metadata);
  if (!metadata) {
    return {
      userId: session.userId,
      expiresAt: session.expiresAt.toISOString(),
      status: session.status,
      uploadedCount: session.uploadedCount,
      selectedPhotoCount: session.uploadedCount,
      selectedPhotoIds: [],
      bodyConsentAt: null,
      availablePhotos: [],
      modules: null,
      version: null,
    };
  }

  const availablePhotos = await listChemistrySelectableProfilePhotosForUser(session.userId);
  const availablePhotoIds = new Set(availablePhotos.map((photo) => photo.id));
  const selectedPhotoIds = metadata.consent.selectedPhotoIds.filter((photoId) => availablePhotoIds.has(photoId));

  return {
    userId: session.userId,
    expiresAt: session.expiresAt.toISOString(),
    status: session.status,
    uploadedCount: session.uploadedCount,
    selectedPhotoCount: selectedPhotoIds.length,
    selectedPhotoIds,
    bodyConsentAt: metadata.consent.bodyConsentAt,
    availablePhotos,
    modules: metadata.consent.modules,
    version: metadata.version,
  };
}

export async function createChemistryScanSession(
  userId: string,
  input?: ChemistrySessionCreateInput,
): Promise<{
  token: string;
  expiresAt: string;
  consent: ChemistryConsentV2 | null;
}> {
  if (!chemistryEnabled()) {
    throw new Error("chemistry_disabled");
  }
  const token = randomBytes(20).toString("hex");
  const expiresAt = new Date(Date.now() + chemistryScanSessionTtlMinutes() * 60 * 1000);
  let consent: ChemistryConsentV2 | null = null;
  let sessionMetadata: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput = Prisma.JsonNull;

  if (chemistryV2Enabled() && input) {
    const selection = await resolveChemistryV2Selection(userId, input);
    consent = selection.consent;
    sessionMetadata = buildChemistryV2SessionMetadataWithExistingState({
      consent,
      selectedPhotos: selection.selectedPhotos,
    }) as Prisma.InputJsonValue;
  }

  await prisma.chemistryScanSession.create({
    data: {
      userId,
      token,
      status: "active",
      expiresAt,
      uploadedCount: 0,
      metadata: sessionMetadata,
    },
  });
  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryStatus: "pending",
      chemistryConsentAt: new Date(),
      chemistryConsentJson: consent ? (consent as Prisma.InputJsonValue) : undefined,
    },
  });
  return {
    token,
    expiresAt: expiresAt.toISOString(),
    consent,
  };
}

export async function getChemistryScanSession(token: string): Promise<{
  userId: string;
  expiresAt: string;
  status: string;
  uploadedCount: number;
  selectedPhotoCount: number;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: ChemistrySelectableProfilePhoto[];
  modules: ChemistryV2Modules | null;
  version: "v2" | null;
}> {
  const session = await resolveChemistryScanSession(token);
  return buildChemistryScanSessionResponse(session);
}

export async function updateChemistryScanSessionSelection(
  token: string,
  input: ChemistrySessionCreateInput,
): Promise<{
  userId: string;
  expiresAt: string;
  status: string;
  uploadedCount: number;
  selectedPhotoCount: number;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: ChemistrySelectableProfilePhoto[];
  modules: ChemistryV2Modules | null;
  version: "v2" | null;
}> {
  const session = await resolveChemistryScanSession(token);
  const currentMetadata = parseChemistryV2SessionMetadata(session.metadata);
  if (!currentMetadata) {
    throw new Error("chemistry_scan_session_profile_selection_unavailable");
  }

  const selection = await resolveChemistryV2Selection(session.userId, input, currentMetadata);
  const nextMetadata = buildChemistryV2SessionMetadataWithExistingState({
    consent: selection.consent,
    selectedPhotos: selection.selectedPhotos,
    currentMetadata,
  });

  await prisma.$transaction(async (tx) => {
    await tx.chemistryScanSession.update({
      where: { id: session.id },
      data: {
        metadata: nextMetadata as Prisma.InputJsonValue,
      },
    });
    await tx.user.update({
      where: { id: session.userId },
      data: {
        chemistryStatus: "pending",
        chemistryConsentAt: new Date(selection.consent.capturedAt),
        chemistryConsentJson: selection.consent as Prisma.InputJsonValue,
      },
    });
  });

  return buildChemistryScanSessionResponse({
    ...session,
    metadata: nextMetadata as Prisma.JsonValue,
  });
}

export async function addChemistryPhotoFromScanSession(token: string, file: Express.Multer.File): Promise<{
  userId: string;
  photoId: string;
}> {
  const session = await resolveChemistryScanSession(token);
  if (parseChemistryV2SessionMetadata(session.metadata)) {
    throw new Error("chemistry_selected_profile_photos_only");
  }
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
  const sessionMetadata = parseChemistryV2SessionMetadata(session.metadata);
  const mergedMetadata = sessionMetadata
    ? ({
        ...sessionMetadata,
        scannedAssets:
          typeof metadata?.scannedAssets === "number" && Number.isFinite(metadata.scannedAssets)
            ? metadata.scannedAssets
            : sessionMetadata.scannedAssets,
        uploadedAssets:
          typeof metadata?.uploadedAssets === "number" && Number.isFinite(metadata.uploadedAssets)
            ? metadata.uploadedAssets
            : sessionMetadata.uploadedAssets,
      } satisfies Record<string, unknown>)
    : ((metadata ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue);
  await prisma.chemistryScanSession.update({
    where: { id: session.id },
    data: {
      status: "completed",
      completedAt: new Date(),
      metadata: mergedMetadata as Prisma.InputJsonValue,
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
        chemistryConsentJson: Prisma.JsonNull,
        chemistryInsightsJson: Prisma.JsonNull,
      },
    });
  });
}

async function processChemistryV2Session(userId: string, metadata: ChemistryV2SessionMetadata): Promise<{
  tags: string[];
  summary: string;
}> {
  const selectedPhotos = metadata.selectedPhotos.slice(0, chemistryMaxPhotos());
  const extractedTags: string[] = [];
  const analyses: Awaited<ReturnType<typeof analyzeChemistryV2Photo>>[] = [];
  const providerPhotos: ChemistryV2ProviderPhotoInput[] = [];

  for (const photo of selectedPhotos) {
    try {
      const image = await downloadChemistrySourcePhotoBytes(photo.sourceValue);
      providerPhotos.push({
        id: photo.id,
        imageDataUrl: await buildChemistryProviderImageDataUrl(image),
        detail: "low",
      });
      const tags = await extractTagsFromImage(image, {
        fileName: photo.sourceValue.split("/").pop() ?? undefined,
      });
      extractedTags.push(...tags);
      analyses.push(
        await analyzeChemistryV2Photo({
          id: photo.id,
          sourceValue: photo.sourceValue,
          image,
          tags,
        }),
      );
    } catch (error) {
      console.warn("[chemistry] failed to process selected profile photo", {
        userId,
        photoId: photo.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (!analyses.length) {
    await prisma.user.update({
      where: { id: userId },
      data: {
        chemistryStatus: "error",
      },
    });
    return {
      tags: [],
      summary: "Chemistry could not analyze the selected profile photos.",
    };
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
  const blurryCount = analyses.filter((photo) => photo.blurry).length;
  const lowLightCount = analyses.filter((photo) => photo.lowLight).length;
  const legacyInsights = extractInsightsFromTags(tags, analyses.length, blurryCount, lowLightCount);
  const v2Insights = await generateChemistryInsightsV2({
    modules: metadata.consent.modules,
    selectedPhotoIds: metadata.consent.selectedPhotoIds,
    photos: analyses,
    providerPhotos,
  });

  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryStatus: "ready",
      chemistryTags: tags,
      chemistryUpdatedAt: new Date(),
      chemistryEmbeddingJson: buildChemistryEmbeddingPayload(tags, legacyInsights),
      chemistryConsentAt: new Date(metadata.consent.capturedAt),
      chemistryConsentJson: metadata.consent as Prisma.InputJsonValue,
      chemistryInsightsJson: v2Insights as Prisma.InputJsonValue,
    },
  });

  return {
    tags,
    summary: profile.summary,
  };
}

export async function processChemistryUploads(userId: string): Promise<{ tags: string[]; summary: string }> {
  if (!chemistryEnabled()) {
    return { tags: [], summary: "Chemistry is disabled." };
  }
  if (chemistryV2Enabled()) {
    const latestSession = await prisma.chemistryScanSession.findFirst({
      where: {
        userId,
        status: "completed",
      },
      orderBy: { createdAt: "desc" },
      select: { metadata: true },
    });
    const sessionMetadata = parseChemistryV2SessionMetadata(latestSession?.metadata ?? null);
    if (sessionMetadata) {
      return processChemistryV2Session(userId, sessionMetadata);
    }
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
      chemistryConsentJson: Prisma.JsonNull,
      chemistryInsightsJson: Prisma.JsonNull,
    },
  });

  return {
    tags,
    summary: profile.summary,
  };
}
