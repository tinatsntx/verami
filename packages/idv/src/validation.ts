import { z } from "zod";

// Keep these tight to prevent abuse (payload bloat / CPU burn)
export const EMBEDDING_MAX_LEN = 2048;
export const MRZ_MAX_LEN = 256;
export const CHALLENGE_MAX_ITEMS = 32;
export const CHALLENGE_MAX_ITEM_LEN = 256;

const score01 = z.number().min(0).max(1);

const embedding = z
  .array(z.number().finite())
  .min(1)
  .max(EMBEDDING_MAX_LEN);

export const documentCaptureSchema = z.object({
  mrz: z.string().min(1).max(MRZ_MAX_LEN),
  frontQuality: score01,
  backQuality: score01,
  screenshotConfidence: score01,
  printScanConfidence: score01,
  docEmbedding: embedding,
  nfcVerified: z.boolean().optional()
});

export const selfieCaptureSchema = z.object({
  embedding,
  passiveLiveness: score01,
  activeLiveness: score01
});

export const captureBundleSchema = z.object({
  document: documentCaptureSchema,
  selfie: selfieCaptureSchema,
  challengeResponses: z
    .array(z.string().max(CHALLENGE_MAX_ITEM_LEN))
    .max(CHALLENGE_MAX_ITEMS)
    .default([])
});

export type CaptureBundleInput = z.input<typeof captureBundleSchema>;
export type CaptureBundleValidated = z.output<typeof captureBundleSchema>;
