import { describe, it, expect } from "vitest";
import {
  EMBEDDING_MAX_LEN,
  MRZ_MAX_LEN,
  CHALLENGE_MAX_ITEMS,
  CHALLENGE_MAX_ITEM_LEN,
  documentCaptureSchema,
  selfieCaptureSchema,
  captureBundleSchema,
} from "./validation";

describe("validation schemas", () => {
  const validEmbedding = [0.1, 0.2, 0.3];

  describe("documentCaptureSchema", () => {
    it("accepts valid input", () => {
      const validDoc = {
        mrz: "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        frontQuality: 0.9,
        backQuality: 0.8,
        screenshotConfidence: 0.1,
        printScanConfidence: 0.05,
        docEmbedding: validEmbedding,
        nfcVerified: true,
      };

      const result = documentCaptureSchema.safeParse(validDoc);
      expect(result.success).toBe(true);
    });

    it("rejects invalid score ranges", () => {
      const invalidDoc = {
        mrz: "VALID_MRZ",
        frontQuality: 1.1, // > 1
        backQuality: -0.1, // < 0
        screenshotConfidence: 0.5,
        printScanConfidence: 0.5,
        docEmbedding: validEmbedding,
      };

      const result = documentCaptureSchema.safeParse(invalidDoc);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some(i => i.path.includes('frontQuality'))).toBe(true);
        expect(result.error.issues.some(i => i.path.includes('backQuality'))).toBe(true);
      }
    });

    it("enforces mrz length limits", () => {
      const emptyDoc = {
        mrz: "",
        frontQuality: 0.9,
        backQuality: 0.8,
        screenshotConfidence: 0.1,
        printScanConfidence: 0.05,
        docEmbedding: validEmbedding,
      };

      expect(documentCaptureSchema.safeParse(emptyDoc).success).toBe(false);

      const tooLongDoc = {
        ...emptyDoc,
        mrz: "A".repeat(MRZ_MAX_LEN + 1),
      };

      expect(documentCaptureSchema.safeParse(tooLongDoc).success).toBe(false);
    });

    it("enforces docEmbedding limits", () => {
      const baseDoc = {
        mrz: "VALID_MRZ",
        frontQuality: 0.9,
        backQuality: 0.8,
        screenshotConfidence: 0.1,
        printScanConfidence: 0.05,
      };

      // Empty embedding
      expect(documentCaptureSchema.safeParse({ ...baseDoc, docEmbedding: [] }).success).toBe(false);

      // Too long embedding
      const tooLongEmbedding = Array(EMBEDDING_MAX_LEN + 1).fill(0);
      expect(documentCaptureSchema.safeParse({ ...baseDoc, docEmbedding: tooLongEmbedding }).success).toBe(false);
    });
  });

  describe("selfieCaptureSchema", () => {
    it("accepts valid input", () => {
      const validSelfie = {
        embedding: validEmbedding,
        passiveLiveness: 0.95,
        activeLiveness: 0.85,
      };

      const result = selfieCaptureSchema.safeParse(validSelfie);
      expect(result.success).toBe(true);
    });

    it("rejects invalid score ranges", () => {
      const invalidSelfie = {
        embedding: validEmbedding,
        passiveLiveness: 1.5,
        activeLiveness: -0.5,
      };

      const result = selfieCaptureSchema.safeParse(invalidSelfie);
      expect(result.success).toBe(false);
    });

    it("enforces embedding limits", () => {
      const invalidSelfie = {
        embedding: [],
        passiveLiveness: 0.95,
        activeLiveness: 0.85,
      };

      expect(selfieCaptureSchema.safeParse(invalidSelfie).success).toBe(false);
    });
  });

  describe("captureBundleSchema", () => {
    const validDoc = {
      mrz: "VALID_MRZ",
      frontQuality: 0.9,
      backQuality: 0.8,
      screenshotConfidence: 0.1,
      printScanConfidence: 0.05,
      docEmbedding: validEmbedding,
    };

    const validSelfie = {
      embedding: validEmbedding,
      passiveLiveness: 0.95,
      activeLiveness: 0.85,
    };

    it("accepts valid bundle and defaults challengeResponses to empty array", () => {
      const bundle = {
        document: validDoc,
        selfie: validSelfie,
      };

      const result = captureBundleSchema.safeParse(bundle);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.challengeResponses).toEqual([]);
      }
    });

    it("accepts bundle with valid challengeResponses", () => {
      const bundle = {
        document: validDoc,
        selfie: validSelfie,
        challengeResponses: ["response1", "response2"],
      };

      const result = captureBundleSchema.safeParse(bundle);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.challengeResponses).toEqual(["response1", "response2"]);
      }
    });

    it("enforces challengeResponses max items", () => {
      const bundle = {
        document: validDoc,
        selfie: validSelfie,
        challengeResponses: Array(CHALLENGE_MAX_ITEMS + 1).fill("resp"),
      };

      const result = captureBundleSchema.safeParse(bundle);
      expect(result.success).toBe(false);
    });

    it("enforces challengeResponses item max length", () => {
      const bundle = {
        document: validDoc,
        selfie: validSelfie,
        challengeResponses: ["A".repeat(CHALLENGE_MAX_ITEM_LEN + 1)],
      };

      const result = captureBundleSchema.safeParse(bundle);
      expect(result.success).toBe(false);
    });
  });
});
