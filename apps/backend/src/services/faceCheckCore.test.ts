import { describe, expect, it } from "vitest";

import {
  cosineSimilarity,
  estimateHeadPose,
  type FaceDetectionResult,
  type FaceLandmarks,
  validateLivenessSteps,
} from "@duet/shared";

function buildLandmarks(noseX: number): FaceLandmarks {
  return {
    leftEye: { x: 10, y: 20 },
    rightEye: { x: 20, y: 20 },
    nose: { x: noseX, y: 28 },
    mouthLeft: { x: 12, y: 34 },
    mouthRight: { x: 18, y: 34 },
  };
}

function buildDetection(landmarks: FaceLandmarks): FaceDetectionResult {
  return {
    faceCount: 1,
    confidence: 0.95,
    box: { x: 0.2, y: 0.2, width: 0.4, height: 0.5 },
    landmarks,
  };
}

describe("facecheck core math", () => {
  it("computes cosine similarity for common vector cases", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBe(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([1, 2, 3], [1, 2])).toBe(0);
  });

  it("estimates yaw direction from landmarks", () => {
    const leftPose = estimateHeadPose(buildLandmarks(13));
    const frontPose = estimateHeadPose(buildLandmarks(15));
    const rightPose = estimateHeadPose(buildLandmarks(17));

    expect(leftPose.yaw).toBeLessThan(frontPose.yaw);
    expect(rightPose.yaw).toBeGreaterThan(frontPose.yaw);
  });

  it("passes liveness when step identity is consistent and yaw changes enough", () => {
    const front = buildLandmarks(15);
    const left = buildLandmarks(13);
    const right = buildLandmarks(17);

    const result = validateLivenessSteps(
      {
        front: {
          detection: buildDetection(front),
          embedding: [1, 0, 0],
          pose: estimateHeadPose(front),
        },
        left: {
          detection: buildDetection(left),
          embedding: [0.99, 0.03, 0],
          pose: estimateHeadPose(left),
        },
        look_up: null,
        look_down: null,
        right: {
          detection: buildDetection(right),
          embedding: [0.98, 0.06, 0],
          pose: estimateHeadPose(right),
        },
        smile: null,
      },
      {
        minYawDeltaDegrees: 6,
        minIdentitySimilarity: 0.7,
      },
    );

    expect(result.passed).toBe(true);
    expect(result.reasonCodes).toEqual([]);
    expect(result.scores.identityMinSimilarity).toBeGreaterThanOrEqual(0.7);
  });

  it("accepts horizontal head-turn movement even when yaw sign is inverted", () => {
    const front = buildLandmarks(15);
    const left = buildLandmarks(17);

    const result = validateLivenessSteps(
      {
        front: {
          detection: buildDetection(front),
          embedding: [1, 0, 0],
          pose: estimateHeadPose(front),
        },
        left: {
          detection: buildDetection(left),
          embedding: [0.99, 0.03, 0],
          pose: estimateHeadPose(left),
        },
        look_up: null,
        look_down: null,
        right: null,
        smile: {
          detection: buildDetection(front),
          embedding: [0.98, 0.05, 0],
          pose: estimateHeadPose(front),
        },
      },
      {
        minYawDeltaDegrees: 6,
        minIdentitySimilarity: 0.7,
      },
    );

    expect(result.passed).toBe(true);
    expect(result.reasonCodes).not.toContain("left_pose_change_too_small");
    expect(result.scores.yawLeftDelta).toBeGreaterThanOrEqual(6);
  });

  it("fails liveness when embeddings are inconsistent", () => {
    const front = buildLandmarks(15);
    const left = buildLandmarks(13);
    const right = buildLandmarks(17);

    const result = validateLivenessSteps(
      {
        front: {
          detection: buildDetection(front),
          embedding: [1, 0, 0],
          pose: estimateHeadPose(front),
        },
        left: {
          detection: buildDetection(left),
          embedding: [0, 1, 0],
          pose: estimateHeadPose(left),
        },
        look_up: null,
        look_down: null,
        right: {
          detection: buildDetection(right),
          embedding: [0, 0, 1],
          pose: estimateHeadPose(right),
        },
        smile: null,
      },
      {
        minYawDeltaDegrees: 6,
        minIdentitySimilarity: 0.75,
      },
    );

    expect(result.passed).toBe(false);
    expect(result.reasonCodes).toContain("identity_inconsistent");
  });
});
