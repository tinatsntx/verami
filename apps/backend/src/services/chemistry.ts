import { Prisma } from "@prisma/client";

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

export type ChemistryState = {
  enabled: boolean;
  status: ChemistryStatus;
  tags: string[];
  updatedAt: string | null;
  photoCount: number;
  maxPhotos: number;
};

const truthyValues = new Set(["1", "true", "yes", "on"]);
const allowedTagsSet = new Set<string>(CHEMISTRY_ALLOWED_TAGS);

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
    if (!normalized || !allowedTagsSet.has(normalized) || seen.has(normalized)) {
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
  if (code === "P2021" && (table.includes("chemistry_photos") || table.includes("users"))) {
    return true;
  }
  if (code === "P2022" && typeof candidate.meta?.column === "string" && String(candidate.meta.column).includes("chemistry_")) {
    return true;
  }
  return message.includes("chemistry_") && (message.includes("does not exist") || message.includes("not found"));
}

export function chemistryMode(): ChemistryMode {
  return (process.env.CHEMISTRY_MODE ?? "").trim().toLowerCase() === "on" ? "on" : "off";
}

export function chemistryEnabled(): boolean {
  return chemistryMode() === "on";
}

export function chemistryMaxPhotos(): number {
  return Math.min(20, Math.max(1, parsePositiveInt(process.env.CHEMISTRY_MAX_PHOTOS, 12)));
}

export function chemistryDeleteRaw(): boolean {
  return parseBoolean(process.env.CHEMISTRY_DELETE_RAW, true);
}

export function chemistryDropCount(): number {
  return Math.min(10, Math.max(1, parsePositiveInt(process.env.CHEMISTRY_DROP_COUNT, 3)));
}

function computeTagEmbedding(tags: string[]): number[] {
  if (!tags.length) {
    return [];
  }
  const sortedAllowlist = [...CHEMISTRY_ALLOWED_TAGS];
  return sortedAllowlist.map((tag) => (tags.includes(tag) ? 1 : 0));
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
        },
      }),
      prisma.chemistryPhoto.count({
        where: { userId },
      }),
    ]);

    return {
      enabled: true,
      status: (user?.chemistryStatus as ChemistryStatus | undefined) ?? "off",
      tags: normalizeTags(user?.chemistryTags ?? []),
      updatedAt: user?.chemistryUpdatedAt?.toISOString() ?? null,
      photoCount,
      maxPhotos: chemistryMaxPhotos(),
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
  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryTags: normalized,
      chemistryUpdatedAt: new Date(),
      chemistryStatus: chemistryEnabled() ? "ready" : "off",
      chemistryEmbeddingJson: computeTagEmbedding(normalized) as unknown as Prisma.InputJsonValue,
    },
  });
  return normalized;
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
  for (const photo of photos) {
    try {
      const image = await downloadTrustMedia("chemistry", photo.storageKey);
      const tags = await extractTagsFromImage(image, {
        fileName: photo.storageKey.split("/").pop() ?? undefined,
      });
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

  await prisma.user.update({
    where: { id: userId },
    data: {
      chemistryStatus: "ready",
      chemistryTags: tags,
      chemistryUpdatedAt: new Date(),
      chemistryEmbeddingJson: computeTagEmbedding(tags) as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    tags,
    summary: profile.summary,
  };
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean);
}
