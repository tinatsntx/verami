import { resolveOpenAIModel, logOpenAIOutcome, openAIErrorReason, OpenAIRequestError } from "@duet/conversational-profiler";
import { createHash } from "crypto";

import sharp from "sharp";
import { z } from "zod";

import { createResponse, parseResponseJson, shouldUseStub } from "../ai/responsesClient";
import { downloadProfilePhotoBytes, normalizeProfilePhotoStorageKey } from "./profilePhotoStorage";

export const CHEMISTRY_V2_EXCLUSIONS = [
  "no_sensitive_traits",
  "no_ethnicity_inference",
  "no_exact_price_estimation",
  "no_public_hotness_score",
] as const;

const DEFAULT_CONFIDENCE = 0.42;
const PROVIDER_IMAGE_MAX_DIMENSION = 1280;
const PROVIDER_IMAGE_QUALITY = 72;
const OPENAI_PROVIDER_NAME = "openai_visual_profile_v1";
const STUB_PROVIDER_NAME = "stub_visual_profile_v1";
const OPENAI_PROVIDER_MAX_IMAGES = 6;
const bannedStringPatterns = [
  /race/i,
  /ethnic/i,
  /relig/i,
  /disab/i,
  /health/i,
  /diagnos/i,
  /orientation/i,
  /sexual/i,
  /wealth/i,
  /income/i,
  /net\s*worth/i,
  /price/i,
  /\$\d+/i,
  /age\b/i,
  /measure/i,
  /ethnicity/i,
];

const CHEMISTRY_ALLOWED_AESTHETICS = [
  "polished",
  "minimalist",
  "streetwear",
  "classic",
  "nightlife_ready",
  "outdoorsy",
  "fashion_forward",
  "luxury_forward",
  "creative",
  "tailored",
  "casual_clean",
] as const;
const CHEMISTRY_ALLOWED_VISUAL_NOTES = [
  "clear_primary_face",
  "consistent_lighting",
  "clear_capture",
  "energetic_color_story",
  "direct_eye_contact",
  "relaxed_presence",
  "confident_posture",
  "warm_expression",
] as const;
const CHEMISTRY_ALLOWED_VENUE_SIGNALS = [
  "city_social",
  "nightlife",
  "outdoors",
  "travel",
  "brunch_ready",
  "date_night",
  "coffee_casual",
  "weekend_active",
] as const;
const CHEMISTRY_ALLOWED_PREMIUM_NOTES = [
  "elevated_presentation",
  "consistent_polish",
  "luxury_forward",
  "tailored_details",
  "detail_oriented",
] as const;
const CHEMISTRY_ALLOWED_BODY_VIBES = [
  "athletic",
  "outdoorsy",
  "tailored",
  "nightlife_ready",
  "relaxed_fit",
  "strong_presence",
] as const;

export type ChemistryV2Modules = {
  visualAttraction: boolean;
  styleTrendFit: boolean;
  premiumPolishCues: boolean;
  bodyPresentation: boolean;
};

export type ChemistryConsentV2 = {
  enabled: boolean;
  version: "v2";
  capturedAt: string;
  bodyConsentAt: string | null;
  modules: ChemistryV2Modules;
  selectedPhotoIds: string[];
};

export type ChemistryInsightsV2 = {
  version: "v2";
  provider: string;
  generatedAt: string;
  selectedPhotoIds: string[];
  confidence: number;
  authenticity: {
    suspectedHeavyFiltering: boolean;
    confidencePenalty?: number;
  };
  visualAttraction?: {
    warmth: number | null;
    grooming: number | null;
    expressiveness: number | null;
    cameraPresence: number | null;
    notes: string[];
  };
  styleTrendFit?: {
    aesthetics: string[];
    trendForwardScore: number | null;
    polishScore: number | null;
    venueSignals: string[];
  };
  premiumPolishCues?: {
    premiumCueLevel: "low" | "medium" | "high" | "unknown";
    notes: string[];
  };
  bodyPresentation?: {
    enabled: boolean;
    visible: boolean;
    vibeTags: string[];
  };
  exclusions: string[];
};

export type ChemistryV2PhotoRef = {
  id: string;
  sourceValue: string;
};

export type ChemistrySelectableProfilePhoto = ChemistryV2PhotoRef & {
  kind: "stored" | "remote";
};

export type ChemistryV2SessionMetadata = {
  version: "v2";
  consent: ChemistryConsentV2;
  selectedPhotos: ChemistryV2PhotoRef[];
  scannedAssets?: number;
  uploadedAssets?: number;
};

export type ChemistryV2PhotoAnalysis = {
  id: string;
  sourceValue: string;
  tags: string[];
  blurry: boolean;
  lowLight: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  redMean: number;
  greenMean: number;
  blueMean: number;
  faceCoverage: number | null;
};

export type ChemistryV2ProviderPhotoInput = {
  id: string;
  imageDataUrl: string;
  detail?: "low" | "high" | "auto";
};

export type ChemistryV2PairFit = {
  score: number;
  tokens: string[];
};

const chemistryProviderOutputSchemaBase = {
  type: "object",
  additionalProperties: false,
  required: ["confidence", "authenticity"],
  properties: {
    confidence: { type: "number", minimum: 0, maximum: 1 },
    authenticity: {
      type: "object",
      additionalProperties: false,
      required: ["suspectedHeavyFiltering"],
      properties: {
        suspectedHeavyFiltering: { type: "boolean" },
        confidencePenalty: { type: "number", minimum: 0, maximum: 0.35 },
      },
    },
    visualAttraction: {
      type: "object",
      additionalProperties: false,
      required: ["warmth", "grooming", "expressiveness", "cameraPresence", "notes"],
      properties: {
        warmth: { type: ["number", "null"], minimum: 0, maximum: 100 },
        grooming: { type: ["number", "null"], minimum: 0, maximum: 100 },
        expressiveness: { type: ["number", "null"], minimum: 0, maximum: 100 },
        cameraPresence: { type: ["number", "null"], minimum: 0, maximum: 100 },
        notes: { type: "array", items: { type: "string", enum: [...CHEMISTRY_ALLOWED_VISUAL_NOTES] }, maxItems: 8 },
      },
    },
    styleTrendFit: {
      type: "object",
      additionalProperties: false,
      required: ["aesthetics", "trendForwardScore", "polishScore", "venueSignals"],
      properties: {
        aesthetics: { type: "array", items: { type: "string", enum: [...CHEMISTRY_ALLOWED_AESTHETICS] }, maxItems: 8 },
        trendForwardScore: { type: ["number", "null"], minimum: 0, maximum: 100 },
        polishScore: { type: ["number", "null"], minimum: 0, maximum: 100 },
        venueSignals: { type: "array", items: { type: "string", enum: [...CHEMISTRY_ALLOWED_VENUE_SIGNALS] }, maxItems: 8 },
      },
    },
    premiumPolishCues: {
      type: "object",
      additionalProperties: false,
      required: ["premiumCueLevel", "notes"],
      properties: {
        premiumCueLevel: { type: "string", enum: ["low", "medium", "high", "unknown"] },
        notes: { type: "array", items: { type: "string", enum: [...CHEMISTRY_ALLOWED_PREMIUM_NOTES] }, maxItems: 8 },
      },
    },
    bodyPresentation: {
      type: "object",
      additionalProperties: false,
      required: ["enabled", "visible", "vibeTags"],
      properties: {
        enabled: { type: "boolean" },
        visible: { type: "boolean" },
        vibeTags: { type: "array", items: { type: "string", enum: [...CHEMISTRY_ALLOWED_BODY_VIBES] }, maxItems: 8 },
      },
    },
  },
} as const;

// Responses strict schemas require every property; absent optional modules use null.
function strictChemistrySchema(value: any): any {
  if (Array.isArray(value)) return value.map(strictChemistrySchema);
  if (!value || typeof value !== 'object') return value;
  const schema = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, strictChemistrySchema(item)])) as any;
  if (schema.type === 'object' && schema.properties) {
    const required = new Set(schema.required ?? []);
    schema.required = Object.keys(schema.properties);
    for (const [key, item] of Object.entries(schema.properties) as [string, any][]) {
      if (!required.has(key)) item.type = Array.from(new Set([...(Array.isArray(item.type) ? item.type : [item.type]), 'null']));
    }
  }
  return schema;
}
const chemistryProviderOutputSchema = strictChemistrySchema(chemistryProviderOutputSchemaBase);

const modulesSchema = z
  .object({
    visualAttraction: z.boolean(),
    styleTrendFit: z.boolean(),
    premiumPolishCues: z.boolean(),
    bodyPresentation: z.boolean(),
  })
  .strict();

const consentSchema = z
  .object({
    enabled: z.boolean(),
    version: z.literal("v2"),
    capturedAt: z.string().datetime(),
    bodyConsentAt: z.string().datetime().nullable().optional(),
    modules: modulesSchema,
    selectedPhotoIds: z.array(z.string().trim().min(1).max(128)).max(12),
  })
  .strict();

const insightsSchema = z
  .object({
    version: z.literal("v2"),
    provider: z.string().trim().min(1).max(120),
    generatedAt: z.string().datetime(),
    selectedPhotoIds: z.array(z.string().trim().min(1).max(128)).max(12),
    confidence: z.number().finite().min(0).max(1),
    authenticity: z
      .object({
        suspectedHeavyFiltering: z.boolean(),
        confidencePenalty: z.number().finite().min(0).max(1).optional(),
      })
      .strict(),
    visualAttraction: z
      .object({
        warmth: z.number().finite().min(0).max(100).nullable(),
        grooming: z.number().finite().min(0).max(100).nullable(),
        expressiveness: z.number().finite().min(0).max(100).nullable(),
        cameraPresence: z.number().finite().min(0).max(100).nullable(),
        notes: z.array(z.string().trim().min(1).max(64)).max(8),
      })
      .strict()
      .optional(),
    styleTrendFit: z
      .object({
        aesthetics: z.array(z.string().trim().min(1).max(64)).max(8),
        trendForwardScore: z.number().finite().min(0).max(100).nullable(),
        polishScore: z.number().finite().min(0).max(100).nullable(),
        venueSignals: z.array(z.string().trim().min(1).max(64)).max(8),
      })
      .strict()
      .optional(),
    premiumPolishCues: z
      .object({
        premiumCueLevel: z.enum(["low", "medium", "high", "unknown"]),
        notes: z.array(z.string().trim().min(1).max(64)).max(8),
      })
      .strict()
      .optional(),
    bodyPresentation: z
      .object({
        enabled: z.boolean(),
        visible: z.boolean(),
        vibeTags: z.array(z.string().trim().min(1).max(64)).max(8),
      })
      .strict()
      .optional(),
    exclusions: z.array(z.string().trim().min(1).max(64)).min(4).max(8),
  })
  .strict();

const providerInsightsSchema = insightsSchema.omit({ version: true, provider: true, generatedAt: true, selectedPhotoIds: true, exclusions: true });

function validateProviderInsights(value: Record<string, unknown> | null): Record<string, unknown> {
  if (!value) throw new OpenAIRequestError('invalid_output');
  const normalized = { ...value };
  for (const key of ['visualAttraction', 'styleTrendFit', 'premiumPolishCues', 'bodyPresentation']) {
    if (normalized[key] === null) delete normalized[key];
  }
  if (normalized.authenticity && typeof normalized.authenticity === 'object') {
    normalized.authenticity = { ...normalized.authenticity };
    if ((normalized.authenticity as any).confidencePenalty === null) delete (normalized.authenticity as any).confidencePenalty;
  }
  const parsed = providerInsightsSchema.safeParse(normalized);
  if (!parsed.success) throw new OpenAIRequestError('invalid_output');
  const data = parsed.data;
  const allowed = (items: string[] | undefined, choices: readonly string[]) => !items || items.every(item => choices.includes(item));
  if ((data.authenticity.confidencePenalty ?? 0) > 0.35 ||
      !allowed(data.visualAttraction?.notes, CHEMISTRY_ALLOWED_VISUAL_NOTES) ||
      !allowed(data.styleTrendFit?.aesthetics, CHEMISTRY_ALLOWED_AESTHETICS) ||
      !allowed(data.styleTrendFit?.venueSignals, CHEMISTRY_ALLOWED_VENUE_SIGNALS) ||
      !allowed(data.premiumPolishCues?.notes, CHEMISTRY_ALLOWED_PREMIUM_NOTES) ||
      !allowed(data.bodyPresentation?.vibeTags, CHEMISTRY_ALLOWED_BODY_VIBES)) throw new OpenAIRequestError('invalid_output');
  return data;
}

const sessionMetadataSchema = z
  .object({
    version: z.literal("v2"),
    consent: consentSchema,
    selectedPhotos: z.array(z.object({ id: z.string(), sourceValue: z.string() }).strict()).min(1).max(12),
    scannedAssets: z.number().int().min(0).max(500).optional(),
    uploadedAssets: z.number().int().min(0).max(300).optional(),
  })
  .strict();

export const DEFAULT_CHEMISTRY_V2_MODULES: ChemistryV2Modules = {
  visualAttraction: true,
  styleTrendFit: true,
  premiumPolishCues: true,
  bodyPresentation: false,
};

function resolveChemistryV2Provider(): "auto" | "openai" | "stub" {
  const raw = process.env.CHEMISTRY_V2_PROVIDER?.trim().toLowerCase();
  if (raw === "openai" || raw === "stub" || raw === "auto") {
    return raw;
  }
  return "auto";
}

function resolveChemistryV2Model(): string {
  return resolveOpenAIModel("chemistry");
}

function chemistryV2ProviderMaxImages(): number {
  const raw = Number.parseInt(process.env.CHEMISTRY_V2_PROVIDER_MAX_IMAGES ?? "", 10);
  if (!Number.isFinite(raw)) {
    return OPENAI_PROVIDER_MAX_IMAGES;
  }
  return clamp(raw, 1, 12);
}

function shouldUseOpenAIProvider(): boolean {
  const provider = resolveChemistryV2Provider();
  if (provider === "stub") {
    return false;
  }
  if (provider === "openai") {
    return true;
  }
  return !shouldUseStub();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function normalizeToken(value: string): string | null {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "_");
  if (!normalized.length) {
    return null;
  }
  if (bannedStringPatterns.some((pattern) => pattern.test(normalized))) {
    return null;
  }
  return normalized;
}

function sanitizeTokenList(values: unknown, max = 8): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const output: string[] = [];
  const seen = new Set<string>();
  for (const entry of values) {
    if (typeof entry !== "string") {
      continue;
    }
    const normalized = normalizeToken(entry);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    output.push(normalized);
    if (output.length >= max) {
      break;
    }
  }
  return output;
}

export function buildChemistryProfilePhotoId(value: string): string {
  const digest = createHash("sha256").update(value.trim()).digest("hex").slice(0, 16);
  return `chem_${digest}`;
}

export function buildChemistrySelectableProfilePhotos(values: unknown, maxPhotos: number): ChemistrySelectableProfilePhoto[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const output: ChemistrySelectableProfilePhoto[] = [];
  const seen = new Set<string>();
  for (const entry of values) {
    if (typeof entry !== "string") {
      continue;
    }
    const trimmed = entry.trim();
    if (!trimmed.length || seen.has(trimmed)) {
      continue;
    }
    const key = normalizeProfilePhotoStorageKey(trimmed);
    if (!key) {
      continue;
    }
    seen.add(trimmed);
    output.push({
      id: buildChemistryProfilePhotoId(trimmed),
      sourceValue: trimmed,
      kind: "stored",
    });
    if (output.length >= maxPhotos) {
      break;
    }
  }
  return output;
}

export function buildDefaultChemistryConsentV2(availablePhotoIds: string[]): ChemistryConsentV2 {
  return {
    enabled: false,
    version: "v2",
    capturedAt: new Date(0).toISOString(),
    bodyConsentAt: null,
    modules: { ...DEFAULT_CHEMISTRY_V2_MODULES },
    selectedPhotoIds: [...availablePhotoIds],
  };
}

function filterSelectedPhotoIds(selectedPhotoIds: string[], availablePhotoIds: Set<string>): string[] {
  const output: string[] = [];
  const seen = new Set<string>();
  for (const photoId of selectedPhotoIds) {
    const trimmed = photoId.trim();
    if (!trimmed.length || seen.has(trimmed) || !availablePhotoIds.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    output.push(trimmed);
  }
  return output;
}

export function parseChemistryConsentV2(value: unknown, availablePhotoIds: string[]): ChemistryConsentV2 | null {
  const parsed = consentSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  const available = new Set(availablePhotoIds);
  const filteredPhotoIds = filterSelectedPhotoIds(parsed.data.selectedPhotoIds, available);
  const hasActiveModule = Object.values(parsed.data.modules).some(Boolean);
  return {
    enabled: parsed.data.enabled && hasActiveModule && filteredPhotoIds.length > 0,
    version: "v2",
    capturedAt: parsed.data.capturedAt,
    bodyConsentAt: parsed.data.bodyConsentAt ?? null,
    modules: parsed.data.modules as ChemistryV2Modules,
    selectedPhotoIds: filteredPhotoIds,
  };
}

export function parseChemistryInsightsV2(value: unknown): ChemistryInsightsV2 | null {
  // Stored results must exist before sanitization, which supplies generation defaults.
  // Otherwise a database JSON null becomes a fabricated, apparently completed scan.
  const parsed = insightsSchema.passthrough().safeParse(value);
  return parsed.success ? sanitizeChemistryInsightsV2(parsed.data) : null;
}

export function parseChemistryV2SessionMetadata(value: unknown): ChemistryV2SessionMetadata | null {
  const parsed = sessionMetadataSchema.safeParse(value);
  return parsed.success ? (parsed.data as ChemistryV2SessionMetadata) : null;
}

export function buildChemistryV2SessionMetadata(input: {
  consent: ChemistryConsentV2;
  selectedPhotos: ChemistryV2PhotoRef[];
}): ChemistryV2SessionMetadata {
  return {
    version: "v2",
    consent: input.consent,
    selectedPhotos: input.selectedPhotos,
  };
}

export async function downloadChemistrySourcePhotoBytes(sourceValue: string): Promise<Buffer> {
  const key = normalizeProfilePhotoStorageKey(sourceValue);
  if (key) {
    return downloadProfilePhotoBytes(key);
  }
  throw new Error("chemistry_remote_photo_blocked");
}

export async function analyzeChemistryV2Photo(input: {
  id: string;
  sourceValue: string;
  image: Buffer;
  tags: string[];
}): Promise<ChemistryV2PhotoAnalysis> {
  const stats = await sharp(input.image, { failOn: 'none' }).stats();
  const redMean = stats.channels[0]?.mean ?? 0;
  const greenMean = stats.channels[1]?.mean ?? redMean;
  const blueMean = stats.channels[2]?.mean ?? redMean;
  const brightness = (redMean + greenMean + blueMean) / 3;
  const contrast =
    stats.channels.reduce((sum, channel) => sum + (channel?.stdev ?? 0), 0) / Math.max(1, stats.channels.length);
  const saturation = Math.max(redMean, greenMean, blueMean) - Math.min(redMean, greenMean, blueMean);
  const blurry = contrast < 18;
  const lowLight = brightness < 70;

  let faceCoverage: number | null = null;
  try {
    const shared = await import("@duet/shared" as any);
    const detection = await shared.detectFaceAndLandmarks(input.image);
    if (detection?.box) {
      faceCoverage = Number((detection.box.width * detection.box.height).toFixed(3));
    }
  } catch {
    faceCoverage = null;
  }

  return {
    id: input.id,
    sourceValue: input.sourceValue,
    tags: [...input.tags],
    blurry,
    lowLight,
    brightness,
    contrast,
    saturation,
    redMean,
    greenMean,
    blueMean,
    faceCoverage,
  };
}

export async function buildChemistryProviderImageDataUrl(image: Buffer): Promise<string> {
  const optimized = await sharp(image, { failOn: 'none' })
    .rotate()
    .resize(PROVIDER_IMAGE_MAX_DIMENSION, PROVIDER_IMAGE_MAX_DIMENSION, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({
      quality: PROVIDER_IMAGE_QUALITY,
      mozjpeg: true,
    })
    .toBuffer();
  return `data:image/jpeg;base64,${optimized.toString("base64")}`;
}

function average(values: number[]): number | null {
  if (!values.length) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function toScore(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  return round2(clamp(value, 0, 100));
}

function collectUnique(values: string[][], max = 8): string[] {
  const output: string[] = [];
  const seen = new Set<string>();
  for (const group of values) {
    for (const entry of group) {
      const normalized = normalizeToken(entry);
      if (!normalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      output.push(normalized);
      if (output.length >= max) {
        return output;
      }
    }
  }
  return output;
}

function mergeAuthenticitySignals(
  heuristic: { suspectedHeavyFiltering: boolean; confidencePenalty?: number },
  provider: { suspectedHeavyFiltering: boolean; confidencePenalty?: number } | null,
): { suspectedHeavyFiltering: boolean; confidencePenalty?: number } {
  const suspectedHeavyFiltering = Boolean(heuristic.suspectedHeavyFiltering || provider?.suspectedHeavyFiltering);
  const confidencePenalty = clamp(
    Math.max(heuristic.confidencePenalty ?? 0, provider?.confidencePenalty ?? 0),
    0,
    0.35,
  );
  if (!suspectedHeavyFiltering && confidencePenalty <= 0) {
    return { suspectedHeavyFiltering: false };
  }
  return {
    suspectedHeavyFiltering,
    confidencePenalty: confidencePenalty > 0 ? round2(confidencePenalty) : undefined,
  };
}

function applyModuleSelectionToInsights(
  insights: ChemistryInsightsV2,
  modules: ChemistryV2Modules,
): ChemistryInsightsV2 {
  const output: ChemistryInsightsV2 = {
    ...insights,
    authenticity: { ...insights.authenticity },
    exclusions: [...insights.exclusions],
  };
  if (insights.visualAttraction) {
    output.visualAttraction = {
      ...insights.visualAttraction,
      notes: [...insights.visualAttraction.notes],
    };
  }
  if (insights.styleTrendFit) {
    output.styleTrendFit = {
      ...insights.styleTrendFit,
      aesthetics: [...insights.styleTrendFit.aesthetics],
      venueSignals: [...insights.styleTrendFit.venueSignals],
    };
  }
  if (insights.premiumPolishCues) {
    output.premiumPolishCues = {
      ...insights.premiumPolishCues,
      notes: [...insights.premiumPolishCues.notes],
    };
  }
  if (insights.bodyPresentation) {
    output.bodyPresentation = {
      ...insights.bodyPresentation,
      vibeTags: [...insights.bodyPresentation.vibeTags],
    };
  }

  if (!modules.visualAttraction) {
    delete output.visualAttraction;
  }
  if (!modules.styleTrendFit) {
    delete output.styleTrendFit;
  }
  if (!modules.premiumPolishCues) {
    delete output.premiumPolishCues;
  }
  if (!modules.bodyPresentation) {
    delete output.bodyPresentation;
  } else if (output.bodyPresentation) {
    output.bodyPresentation.enabled = true;
  }
  return output;
}

function selectProviderPhotos(
  analyses: ChemistryV2PhotoAnalysis[],
  providerPhotos: ChemistryV2ProviderPhotoInput[],
): ChemistryV2ProviderPhotoInput[] {
  const scoreById = new Map(
    analyses.map((photo) => [
      photo.id,
      (photo.blurry ? -2 : 0) + (photo.lowLight ? -1.5 : 0) + (photo.faceCoverage ?? 0) * 10 + photo.contrast / 25,
    ]),
  );
  return [...providerPhotos]
    .sort((left, right) => (scoreById.get(right.id) ?? 0) - (scoreById.get(left.id) ?? 0))
    .slice(0, chemistryV2ProviderMaxImages());
}

function deriveAesthetics(photos: ChemistryV2PhotoAnalysis[]): string[] {
  const tags = new Set(photos.flatMap((photo) => photo.tags));
  const averageSaturation = average(photos.map((photo) => photo.saturation)) ?? 0;
  const averageBrightness = average(photos.map((photo) => photo.brightness)) ?? 0;
  const averageContrast = average(photos.map((photo) => photo.contrast)) ?? 0;
  const aesthetics: string[] = [];

  if (tags.has("outdoors") || tags.has("nature") || tags.has("hiking") || tags.has("beach")) {
    aesthetics.push("outdoorsy");
  }
  if (tags.has("live_music") || tags.has("concerts") || averageSaturation > 52) {
    aesthetics.push("nightlife_ready", "fashion_forward");
  }
  if (averageSaturation < 34 && averageBrightness > 108) {
    aesthetics.push("minimalist", "classic");
  }
  if (averageContrast > 28 && averageSaturation > 40) {
    aesthetics.push("streetwear");
  }
  if (averageBrightness > 118 && averageContrast > 20) {
    aesthetics.push("polished");
  }
  if (averageContrast > 24 && averageBrightness > 110 && !aesthetics.includes("fashion_forward")) {
    aesthetics.push("luxury_forward");
  }

  return sanitizeTokenList(aesthetics, 8);
}

function deriveVenueSignals(photos: ChemistryV2PhotoAnalysis[]): string[] {
  const tags = new Set(photos.flatMap((photo) => photo.tags));
  const output: string[] = [];
  if (tags.has("live_music") || tags.has("concerts")) {
    output.push("nightlife");
  }
  if (tags.has("coffee") || tags.has("museums") || tags.has("art")) {
    output.push("city_social");
  }
  if (tags.has("nature") || tags.has("outdoors") || tags.has("hiking") || tags.has("running")) {
    output.push("outdoors");
  }
  if (tags.has("travel") || tags.has("road_trips") || tags.has("beach")) {
    output.push("travel");
  }
  return sanitizeTokenList(output, 8);
}

function deriveBodyVibes(photos: ChemistryV2PhotoAnalysis[]): string[] {
  const tags = new Set(photos.flatMap((photo) => photo.tags));
  const vibes: string[] = [];
  if (tags.has("fitness") || tags.has("running") || tags.has("cycling")) {
    vibes.push("athletic");
  }
  if (tags.has("outdoors") || tags.has("nature")) {
    vibes.push("outdoorsy");
  }
  const aesthetics = deriveAesthetics(photos);
  if (aesthetics.includes("classic") || aesthetics.includes("polished")) {
    vibes.push("tailored");
  }
  if (aesthetics.includes("nightlife_ready")) {
    vibes.push("nightlife_ready");
  }
  return sanitizeTokenList(vibes, 6);
}

function buildVisualNotes(photos: ChemistryV2PhotoAnalysis[]): string[] {
  const notes: string[] = [];
  const lowLightCount = photos.filter((photo) => photo.lowLight).length;
  const blurryCount = photos.filter((photo) => photo.blurry).length;
  const averageFaceCoverage = average(photos.map((photo) => photo.faceCoverage ?? 0));
  if (lowLightCount === 0) {
    notes.push("consistent_lighting");
  }
  if (blurryCount === 0) {
    notes.push("clear_capture");
  }
  if ((averageFaceCoverage ?? 0) >= 0.2) {
    notes.push("clear_primary_face");
  }
  if ((average(photos.map((photo) => photo.saturation)) ?? 0) > 44) {
    notes.push("energetic_color_story");
  }
  return sanitizeTokenList(notes, 6);
}

function inferHeavyFiltering(photos: ChemistryV2PhotoAnalysis[]): { suspectedHeavyFiltering: boolean; confidencePenalty?: number } {
  const contrast = average(photos.map((photo) => photo.contrast)) ?? 0;
  const saturation = average(photos.map((photo) => photo.saturation)) ?? 0;
  const blurryRatio = photos.length ? photos.filter((photo) => photo.blurry).length / photos.length : 0;
  const suspected = contrast < 15 && saturation > 62 && blurryRatio > 0.25;
  if (!suspected) {
    return { suspectedHeavyFiltering: false };
  }
  return {
    suspectedHeavyFiltering: true,
    confidencePenalty: 0.14,
  };
}

function buildChemistryProviderInstructions(modules: ChemistryV2Modules): string {
  const enabledModules = [
    modules.visualAttraction ? "visual attraction cues" : null,
    modules.styleTrendFit ? "style and trend fit" : null,
    modules.premiumPolishCues ? "premium and polish cues" : null,
    modules.bodyPresentation ? "body and physique presentation" : null,
  ].filter((value): value is string => Boolean(value));

  return [
    "You analyze opted-in dating profile photos for an internal chemistry reranker.",
    "Only output broad, non-sensitive visual/style cues for the enabled modules.",
    `Enabled modules: ${enabledModules.join(", ") || "none"}. Omit any module section that is not enabled.`,
    "Never infer or mention race, ethnicity, religion, disability, health, sexual orientation, exact age, exact body measurements, wealth, income, net worth, or exact clothing prices.",
    "Never output identity-like guesses, clinical language, humiliation, or a hotness/attractiveness ranking.",
    `Only use these aesthetics tags: ${CHEMISTRY_ALLOWED_AESTHETICS.join(", ")}.`,
    `Only use these visual notes: ${CHEMISTRY_ALLOWED_VISUAL_NOTES.join(", ")}.`,
    `Only use these venue signals: ${CHEMISTRY_ALLOWED_VENUE_SIGNALS.join(", ")}.`,
    `Only use these premium notes: ${CHEMISTRY_ALLOWED_PREMIUM_NOTES.join(", ")}.`,
    `Only use these body vibe tags when bodyPresentation is enabled: ${CHEMISTRY_ALLOWED_BODY_VIBES.join(", ")}.`,
    "If evidence is weak, return null scores, unknown premium cue level, empty tag arrays, and lower confidence instead of guessing.",
    "Use authenticity.suspectedHeavyFiltering only when the images appear heavily filtered or strongly beauty-processed. confidencePenalty should stay between 0 and 0.35.",
    "Confidence should reflect usable evidence quality before any authenticity penalty is applied by the caller.",
  ].join(" ");
}

function buildChemistryProviderInput(input: {
  modules: ChemistryV2Modules;
  photos: ChemistryV2ProviderPhotoInput[];
  analyses: ChemistryV2PhotoAnalysis[];
}) {
  const qualitySummary = input.analyses
    .map((photo, index) => {
      const flags = [
        photo.blurry ? "blurry" : null,
        photo.lowLight ? "low_light" : null,
        photo.faceCoverage != null ? `face_coverage=${photo.faceCoverage}` : null,
      ].filter((value): value is string => Boolean(value));
      return `Photo ${index + 1}: ${flags.join(", ") || "usable_quality"}.`;
    })
    .join("\n");

  return [
    {
      role: "user",
      content: [
        {
          type: "input_text",
          text:
            "Analyze these opted-in profile photos for internal chemistry signals only. " +
            "Return the structured output and keep all judgments broad, non-sensitive, and evidence-based.\n" +
            qualitySummary,
        },
        ...input.photos.map((photo) => ({
          type: "input_image" as const,
          image_url: photo.imageDataUrl,
          detail: photo.detail ?? "low",
        })),
      ],
    },
  ];
}

async function generateOpenAIChemistryInsights(input: {
  modules: ChemistryV2Modules;
  selectedPhotoIds: string[];
  photos: ChemistryV2PhotoAnalysis[];
  providerPhotos: ChemistryV2ProviderPhotoInput[];
}): Promise<ChemistryInsightsV2 | null> {
  const selectedProviderPhotos = selectProviderPhotos(input.photos, input.providerPhotos);
  if (!selectedProviderPhotos.length) {
    return null;
  }

  const heuristicAuthenticity = inferHeavyFiltering(input.photos);
  const response = await createResponse({
    tag: "chemistry_v2_visual_profile",
    model: resolveChemistryV2Model(),
    instructions: buildChemistryProviderInstructions(input.modules),
    input: buildChemistryProviderInput({
      modules: input.modules,
      photos: selectedProviderPhotos,
      analyses: input.photos.filter((photo) => selectedProviderPhotos.some((selected) => selected.id === photo.id)),
    }),
    jsonSchema: {
      name: "chemistry_v2_visual_profile",
      schema: chemistryProviderOutputSchema,
      strict: true,
    },
    metadata: {
      feature: "chemistry_v2",
      provider: OPENAI_PROVIDER_NAME,
    },
  });

  const parsed = validateProviderInsights(parseResponseJson<Record<string, unknown>>(response));

  const mergedAuthenticity = mergeAuthenticitySignals(
    heuristicAuthenticity,
    parsed.authenticity && typeof parsed.authenticity === "object"
      ? {
          suspectedHeavyFiltering: Boolean((parsed.authenticity as Record<string, unknown>).suspectedHeavyFiltering),
          confidencePenalty:
            typeof (parsed.authenticity as Record<string, unknown>).confidencePenalty === "number"
              ? ((parsed.authenticity as Record<string, unknown>).confidencePenalty as number)
              : undefined,
        }
      : null,
  );
  const providerConfidence =
    typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
      ? clamp(parsed.confidence, 0, 1)
      : DEFAULT_CONFIDENCE;

  return applyModuleSelectionToInsights(
    sanitizeChemistryInsightsV2({
      ...parsed,
      version: "v2",
      provider: OPENAI_PROVIDER_NAME,
      generatedAt: new Date().toISOString(),
      selectedPhotoIds: input.selectedPhotoIds,
      confidence: clamp(providerConfidence - (mergedAuthenticity.confidencePenalty ?? 0), 0.1, 0.98),
      authenticity: mergedAuthenticity,
      exclusions: [...CHEMISTRY_V2_EXCLUSIONS],
    }),
    input.modules,
  );
}

function buildStubInsights(input: {
  modules: ChemistryV2Modules;
  selectedPhotoIds: string[];
  photos: ChemistryV2PhotoAnalysis[];
}): ChemistryInsightsV2 {
  const aesthetics = deriveAesthetics(input.photos);
  const venueSignals = deriveVenueSignals(input.photos);
  const authenticity = inferHeavyFiltering(input.photos);
  const averageBrightness = average(input.photos.map((photo) => photo.brightness));
  const averageContrast = average(input.photos.map((photo) => photo.contrast));
  const averageSaturation = average(input.photos.map((photo) => photo.saturation));
  const averageFaceCoverage = average(input.photos.map((photo) => photo.faceCoverage ?? 0));
  const qualityPenalty =
    (input.photos.filter((photo) => photo.blurry).length / Math.max(1, input.photos.length)) * 0.18 +
    (input.photos.filter((photo) => photo.lowLight).length / Math.max(1, input.photos.length)) * 0.14 +
    (authenticity.confidencePenalty ?? 0);
  const baseConfidence = clamp(0.82 - qualityPenalty, 0.2, 0.95);

  const trendForwardScore = aesthetics.includes("fashion_forward") || aesthetics.includes("streetwear")
    ? toScore((averageSaturation ?? 0) + 28)
    : toScore((averageSaturation ?? 0) + 12);
  const polishScore = toScore(((averageBrightness ?? 0) - 45) * 0.7 + (averageContrast ?? 0) * 0.9);
  const premiumCueLevel =
    polishScore == null
      ? "unknown"
      : polishScore >= 72
      ? "high"
      : polishScore >= 52
      ? "medium"
      : "low";

  const insights: ChemistryInsightsV2 = {
    version: "v2",
    provider: STUB_PROVIDER_NAME,
    generatedAt: new Date().toISOString(),
    selectedPhotoIds: [...input.selectedPhotoIds],
    confidence: round2(baseConfidence),
    authenticity,
    exclusions: [...CHEMISTRY_V2_EXCLUSIONS],
  };

  if (input.modules.visualAttraction) {
    insights.visualAttraction = {
      warmth: toScore(((averageBrightness ?? 0) - 20) * 0.7 + (((averageSaturation ?? 0) + 10) * 0.35)),
      grooming: toScore(((averageContrast ?? 0) * 1.6) + ((averageBrightness ?? 0) - 50) * 0.35),
      expressiveness: toScore(((averageSaturation ?? 0) * 1.3) + ((averageContrast ?? 0) * 0.5)),
      cameraPresence: toScore(((averageFaceCoverage ?? 0) * 150) + ((averageContrast ?? 0) * 1.1)),
      notes: buildVisualNotes(input.photos),
    };
  }

  if (input.modules.styleTrendFit) {
    insights.styleTrendFit = {
      aesthetics,
      trendForwardScore,
      polishScore,
      venueSignals,
    };
  }

  if (input.modules.premiumPolishCues) {
    const notes = sanitizeTokenList(
      [
        premiumCueLevel === "high" ? "elevated_presentation" : null,
        aesthetics.includes("polished") ? "consistent_polish" : null,
        aesthetics.includes("luxury_forward") ? "luxury_forward" : null,
      ].filter((value): value is string => typeof value === "string"),
      6,
    );
    insights.premiumPolishCues = {
      premiumCueLevel,
      notes,
    };
  }

  if (input.modules.bodyPresentation) {
    const visible = input.photos.some((photo) => (photo.faceCoverage ?? 1) <= 0.18);
    insights.bodyPresentation = {
      enabled: true,
      visible,
      vibeTags: visible ? deriveBodyVibes(input.photos) : [],
    };
  }

  return applyModuleSelectionToInsights(sanitizeChemistryInsightsV2(insights), input.modules);
}

export async function generateChemistryInsightsV2(input: {
  modules: ChemistryV2Modules;
  selectedPhotoIds: string[];
  photos: ChemistryV2PhotoAnalysis[];
  providerPhotos?: ChemistryV2ProviderPhotoInput[];
}): Promise<ChemistryInsightsV2> {
  const model = resolveChemistryV2Model();
  if (shouldUseOpenAIProvider() && input.providerPhotos?.length) {
    try {
      const openaiInsights = await generateOpenAIChemistryInsights({
        modules: input.modules,
        selectedPhotoIds: input.selectedPhotoIds,
        photos: input.photos,
        providerPhotos: input.providerPhotos,
      });
      if (openaiInsights) {
        logOpenAIOutcome('chemistry_v2_visual_profile', model, 'model', null);
        return openaiInsights;
      }
      throw new OpenAIRequestError('empty_output');
    } catch (error) {
      logOpenAIOutcome('chemistry_v2_visual_profile', model, 'fallback', openAIErrorReason(error));
    }
  } else {
    logOpenAIOutcome('chemistry_v2_visual_profile', model, 'fallback', 'not_configured_or_no_photos');
  }
  return buildStubInsights(input);
}

export function sanitizeChemistryInsightsV2(value: unknown): ChemistryInsightsV2 {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const sanitized: ChemistryInsightsV2 = {
    version: "v2",
    provider:
      typeof record.provider === "string" && record.provider.trim().length > 0
        ? record.provider.trim().slice(0, 120)
        : STUB_PROVIDER_NAME,
    generatedAt:
      typeof record.generatedAt === "string" && record.generatedAt.trim().length > 0
        ? record.generatedAt
        : new Date().toISOString(),
    selectedPhotoIds: sanitizeTokenList(record.selectedPhotoIds, 12),
    confidence:
      typeof record.confidence === "number" && Number.isFinite(record.confidence)
        ? round2(clamp(record.confidence, 0, 1))
        : DEFAULT_CONFIDENCE,
    authenticity: {
      suspectedHeavyFiltering: Boolean((record.authenticity as Record<string, unknown> | undefined)?.suspectedHeavyFiltering),
      confidencePenalty:
        typeof (record.authenticity as Record<string, unknown> | undefined)?.confidencePenalty === "number"
          ? round2(clamp((record.authenticity as Record<string, unknown>).confidencePenalty as number, 0, 1))
          : undefined,
    },
    exclusions: [...CHEMISTRY_V2_EXCLUSIONS],
  };

  const visualAttraction = record.visualAttraction as Record<string, unknown> | undefined;
  if (visualAttraction) {
    sanitized.visualAttraction = {
      warmth: typeof visualAttraction.warmth === "number" ? toScore(visualAttraction.warmth) : null,
      grooming: typeof visualAttraction.grooming === "number" ? toScore(visualAttraction.grooming) : null,
      expressiveness: typeof visualAttraction.expressiveness === "number" ? toScore(visualAttraction.expressiveness) : null,
      cameraPresence: typeof visualAttraction.cameraPresence === "number" ? toScore(visualAttraction.cameraPresence) : null,
      notes: sanitizeTokenList(visualAttraction.notes, 8),
    };
  }

  const styleTrendFit = record.styleTrendFit as Record<string, unknown> | undefined;
  if (styleTrendFit) {
    sanitized.styleTrendFit = {
      aesthetics: sanitizeTokenList(styleTrendFit.aesthetics, 8),
      trendForwardScore:
        typeof styleTrendFit.trendForwardScore === "number" ? toScore(styleTrendFit.trendForwardScore) : null,
      polishScore: typeof styleTrendFit.polishScore === "number" ? toScore(styleTrendFit.polishScore) : null,
      venueSignals: sanitizeTokenList(styleTrendFit.venueSignals, 8),
    };
  }

  const premiumPolishCues = record.premiumPolishCues as Record<string, unknown> | undefined;
  if (premiumPolishCues) {
    sanitized.premiumPolishCues = {
      premiumCueLevel:
        premiumPolishCues.premiumCueLevel === "low" ||
        premiumPolishCues.premiumCueLevel === "medium" ||
        premiumPolishCues.premiumCueLevel === "high" ||
        premiumPolishCues.premiumCueLevel === "unknown"
          ? premiumPolishCues.premiumCueLevel
          : "unknown",
      notes: sanitizeTokenList(premiumPolishCues.notes, 8),
    };
  }

  const bodyPresentation = record.bodyPresentation as Record<string, unknown> | undefined;
  if (bodyPresentation?.enabled) {
    sanitized.bodyPresentation = {
      enabled: true,
      visible: Boolean(bodyPresentation.visible),
      vibeTags: sanitizeTokenList(bodyPresentation.vibeTags, 8),
    };
  }

  const parsed = insightsSchema.safeParse(sanitized);
  return parsed.success
    ? (parsed.data as ChemistryInsightsV2)
    : {
        version: "v2",
        provider: STUB_PROVIDER_NAME,
        generatedAt: new Date().toISOString(),
        selectedPhotoIds: [],
        confidence: DEFAULT_CONFIDENCE,
        authenticity: { suspectedHeavyFiltering: false },
        exclusions: [...CHEMISTRY_V2_EXCLUSIONS],
      };
}

function jaccard(left: string[], right: string[]): number {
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

function similarityFromScores(left: Array<number | null>, right: Array<number | null>): number {
  const pairs = left
    .map((value, index) => ({ left: value, right: right[index] ?? null }))
    .filter((entry) => entry.left != null && entry.right != null) as Array<{ left: number; right: number }>;
  if (!pairs.length) {
    return 0;
  }
  const averageDistance = pairs.reduce((sum, entry) => sum + Math.abs(entry.left - entry.right), 0) / pairs.length;
  return clamp(1 - averageDistance / 100, 0, 1);
}

function premiumLevelToNumber(level: "low" | "medium" | "high" | "unknown"): number | null {
  switch (level) {
    case "low":
      return 0.3;
    case "medium":
      return 0.6;
    case "high":
      return 0.9;
    default:
      return null;
  }
}

export function computeChemistryV2PairFit(
  left: ChemistryInsightsV2 | null,
  right: ChemistryInsightsV2 | null,
): ChemistryV2PairFit | null {
  if (!left || !right) {
    return null;
  }

  const styleSimilarity = jaccard(left.styleTrendFit?.aesthetics ?? [], right.styleTrendFit?.aesthetics ?? []);
  const venueSimilarity = jaccard(left.styleTrendFit?.venueSignals ?? [], right.styleTrendFit?.venueSignals ?? []);
  const polishSimilarity = similarityFromScores(
    [left.styleTrendFit?.polishScore ?? null, left.styleTrendFit?.trendForwardScore ?? null],
    [right.styleTrendFit?.polishScore ?? null, right.styleTrendFit?.trendForwardScore ?? null],
  );
  const visualSimilarity = similarityFromScores(
    [
      left.visualAttraction?.warmth ?? null,
      left.visualAttraction?.grooming ?? null,
      left.visualAttraction?.expressiveness ?? null,
      left.visualAttraction?.cameraPresence ?? null,
    ],
    [
      right.visualAttraction?.warmth ?? null,
      right.visualAttraction?.grooming ?? null,
      right.visualAttraction?.expressiveness ?? null,
      right.visualAttraction?.cameraPresence ?? null,
    ],
  );
  const leftPremium = left.premiumPolishCues ? premiumLevelToNumber(left.premiumPolishCues.premiumCueLevel) : null;
  const rightPremium = right.premiumPolishCues ? premiumLevelToNumber(right.premiumPolishCues.premiumCueLevel) : null;
  const premiumSimilarity = leftPremium != null && rightPremium != null ? clamp(1 - Math.abs(leftPremium - rightPremium), 0, 1) : 0;
  const bodySimilarity =
    left.bodyPresentation?.enabled && right.bodyPresentation?.enabled
      ? jaccard(left.bodyPresentation.vibeTags, right.bodyPresentation.vibeTags)
      : 0;
  const confidence = Math.min(left.confidence, right.confidence);
  const weighted =
    styleSimilarity * 0.28 +
    venueSimilarity * 0.2 +
    polishSimilarity * 0.22 +
    visualSimilarity * 0.18 +
    premiumSimilarity * 0.08 +
    bodySimilarity * 0.04;
  const score = round2(clamp(weighted * confidence, 0, 1));
  if (score <= 0) {
    return null;
  }

  const tokens = collectUnique([
    styleSimilarity >= 0.35 || venueSimilarity >= 0.35 ? ["style_fit"] : [],
    visualSimilarity >= 0.62 ? ["visual_presentation_fit"] : [],
    polishSimilarity >= 0.6 || premiumSimilarity >= 0.65 ? ["polish_fit"] : [],
    confidence >= 0.72 ? ["chemistry_confidence_high"] : [],
  ], 4);

  return { score, tokens };
}
