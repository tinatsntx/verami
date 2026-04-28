import { describe, it, expect } from "vitest";
import { MockIdvProvider } from "./mockProvider";
import { CaptureBundle } from "../types";

const VALID_MRZ = [
  "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
  "L898902C36UTO7408122F1204159ZE184226B<<<<<10"
].join("\n");

const baseBundle: CaptureBundle = {
  document: {
    mrz: VALID_MRZ,
    frontQuality: 0.9,
    backQuality: 0.9,
    screenshotConfidence: 0.1,
    printScanConfidence: 0.1,
    docEmbedding: [1, 0, 0]
  },
  selfie: {
    embedding: [1, 0, 0],
    passiveLiveness: 0.9,
    activeLiveness: 0.9
  },
  challengeResponses: []
};

describe("MockIdvProvider", () => {
  it("returns a high-score, non-suspect result for an ideal bundle", async () => {
    const provider = new MockIdvProvider();
    const result = await provider.analyze(baseBundle);

    expect(result.suspect).toBe(false);
    expect(result.reasons).toEqual([]);
    expect(result.scores.mrzChecksumValid).toBe(true);
    expect(result.scores.document).toBeGreaterThan(0.8);
    expect(result.scores.face).toBe(1); // identical embeddings
    expect(result.scores.liveness).toBe(0.9);
  });

  it("handles unparseable MRZ gracefully", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      document: {
        ...baseBundle.document,
        mrz: "INVALID"
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.suspect).toBe(true);
    expect(result.reasons).toContain("mrz_parse_failed");
    expect(result.scores.mrzChecksumValid).toBe(false);
  });

  it("flags invalid MRZ checksum", async () => {
    const provider = new MockIdvProvider();
    // Tamper with checksums
    const invalidMrz = [
      "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
      "L898902C39UTO7408122F1204159ZE184226B<<<<<10"
    ].join("\n");
    const bundle = {
      ...baseBundle,
      document: {
        ...baseBundle.document,
        mrz: invalidMrz
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.reasons).toContain("mrz_checksum_failed");
    expect(result.scores.mrzChecksumValid).toBe(false);
  });

  it("flags high screenshot confidence", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      document: {
        ...baseBundle.document,
        screenshotConfidence: 0.9
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.suspect).toBe(true);
    expect(result.reasons).toContain("screen_capture_suspected");
    expect(result.scores.screenshotScore).toBe(0.9);
  });

  it("flags high print scan confidence", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      document: {
        ...baseBundle.document,
        printScanConfidence: 0.9
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.suspect).toBe(true);
    expect(result.reasons).toContain("printout_detected");
    expect(result.scores.tamperScore).toBe(0.9);
  });

  it("flags low face match score", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      selfie: {
        ...baseBundle.selfie,
        embedding: [-1, 0, 0] // opposite direction, cosine similarity = -1
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.reasons).toContain("face_not_matched");
    expect(result.scores.face).toBeLessThan(0.5);
  });

  it("flags low liveness score", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      selfie: {
        ...baseBundle.selfie,
        passiveLiveness: 0.1,
        activeLiveness: 0.1
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.reasons).toContain("liveness_low");
    expect(result.scores.liveness).toBeLessThan(0.6);
  });

  it("handles mismatched embedding lengths", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      selfie: {
        ...baseBundle.selfie,
        embedding: [1, 0] // mismatched length
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.reasons).toContain("face_not_matched");
    expect(result.scores.face).toBe(0);
  });

  it("handles zero vectors in embedding", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      selfie: {
        ...baseBundle.selfie,
        embedding: [0, 0, 0] // zero length
      }
    };
    const result = await provider.analyze(bundle);

    expect(result.reasons).toContain("face_not_matched");
    expect(result.scores.face).toBe(0);
  });

  it("suspects combinations of certain conditions", async () => {
    const provider = new MockIdvProvider();
    const bundle = {
      ...baseBundle,
      selfie: {
        ...baseBundle.selfie,
        passiveLiveness: 0.1,
        activeLiveness: 0.1
      }
    };
    const result = await provider.analyze(bundle);

    // (mrz.checksum && faceScore > 0.9 && livenessScore < 0.4) is suspect
    expect(result.suspect).toBe(true);
  });
});
