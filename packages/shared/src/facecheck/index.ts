import sharp from "sharp";

export type FaceCheckStep = "front" | "left" | "right" | "look_up" | "look_down" | "smile";

export type FaceLandmarks = {
  leftEye: { x: number; y: number };
  rightEye: { x: number; y: number };
  nose: { x: number; y: number };
  mouthLeft: { x: number; y: number };
  mouthRight: { x: number; y: number };
};

export type FaceBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type FaceDetectionResult = {
  faceCount: number;
  confidence: number;
  box: FaceBox;
  landmarks: FaceLandmarks;
};

export type HeadPose = {
  yaw: number;
  pitch: number;
  roll: number;
};

export type LivenessValidationInput = Record<
  FaceCheckStep,
  {
    detection: FaceDetectionResult | null;
    embedding: number[];
    pose: HeadPose;
  } | null
>;

export type LivenessValidationResult = {
  passed: boolean;
  reasonCodes: string[];
  scores: {
    identityMinSimilarity: number;
    yawLeftDelta: number;
    yawRightDelta: number;
    pitchUpDelta: number;
    pitchDownDelta: number;
  };
};

type EmbeddingCellStats = {
  mean: number;
  stdev: number;
};

const EMBEDDING_GRID = 8;
const EMBEDDING_SIZE = EMBEDDING_GRID * EMBEDDING_GRID * 2;
const MIN_DIMENSION = 256;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round3(value: number): number {
  return Number(value.toFixed(3));
}

async function toGreyscaleRaw(
  imageBuffer: Buffer,
  width: number,
  height: number,
): Promise<{ width: number; height: number; pixels: Uint8Array }> {
  const { data, info } = await sharp(imageBuffer, { failOnError: false })
    .rotate()
    .resize({ width, height, fit: "cover" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, pixels: data };
}

function indexFor(x: number, y: number, width: number): number {
  return y * width + x;
}

function estimateCenterFromBrightness(pixels: Uint8Array, width: number, height: number): { x: number; y: number } {
  let weightedX = 0;
  let weightedY = 0;
  let total = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = pixels[indexFor(x, y, width)] ?? 0;
      const weight = 255 - value;
      weightedX += x * weight;
      weightedY += y * weight;
      total += weight;
    }
  }
  if (total <= 0) {
    return { x: width / 2, y: height / 2 };
  }
  return {
    x: weightedX / total,
    y: weightedY / total,
  };
}

function approximateContrast(pixels: Uint8Array): number {
  if (!pixels.length) {
    return 0;
  }
  let sum = 0;
  for (let index = 0; index < pixels.length; index += 1) {
    sum += pixels[index] ?? 0;
  }
  const mean = sum / pixels.length;
  let variance = 0;
  for (let index = 0; index < pixels.length; index += 1) {
    const value = pixels[index] ?? 0;
    variance += (value - mean) ** 2;
  }
  return Math.sqrt(variance / pixels.length);
}

export async function detectFaceAndLandmarks(imageBuffer: Buffer): Promise<FaceDetectionResult | null> {
  const metadata = await sharp(imageBuffer, { failOnError: false }).metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (Math.min(width, height) < MIN_DIMENSION) {
    return null;
  }

  const raw = await toGreyscaleRaw(imageBuffer, 96, 96);
  const contrast = approximateContrast(raw.pixels);
  if (contrast < 12) {
    return null;
  }

  const center = estimateCenterFromBrightness(raw.pixels, raw.width, raw.height);
  const boxWidth = clamp(raw.width * 0.48, 24, raw.width * 0.8);
  const boxHeight = clamp(raw.height * 0.62, 30, raw.height * 0.9);
  const boxX = clamp(center.x - boxWidth / 2, 0, raw.width - boxWidth);
  const boxY = clamp(center.y - boxHeight * 0.48, 0, raw.height - boxHeight);
  const landmarks: FaceLandmarks = {
    leftEye: { x: boxX + boxWidth * 0.33, y: boxY + boxHeight * 0.36 },
    rightEye: { x: boxX + boxWidth * 0.67, y: boxY + boxHeight * 0.36 },
    nose: { x: boxX + boxWidth * 0.5, y: boxY + boxHeight * 0.55 },
    mouthLeft: { x: boxX + boxWidth * 0.38, y: boxY + boxHeight * 0.76 },
    mouthRight: { x: boxX + boxWidth * 0.62, y: boxY + boxHeight * 0.76 },
  };

  return {
    faceCount: 1,
    confidence: round3(clamp(contrast / 40, 0.5, 0.99)),
    box: {
      x: round3(boxX / raw.width),
      y: round3(boxY / raw.height),
      width: round3(boxWidth / raw.width),
      height: round3(boxHeight / raw.height),
    },
    landmarks,
  };
}

function summarizeCell(
  pixels: Uint8Array,
  width: number,
  cellX: number,
  cellY: number,
  cellWidth: number,
  cellHeight: number,
): EmbeddingCellStats {
  let sum = 0;
  let count = 0;
  for (let y = cellY; y < cellY + cellHeight; y += 1) {
    for (let x = cellX; x < cellX + cellWidth; x += 1) {
      const value = pixels[indexFor(x, y, width)] ?? 0;
      sum += value;
      count += 1;
    }
  }
  if (!count) {
    return { mean: 0, stdev: 0 };
  }
  const mean = sum / count;
  let variance = 0;
  for (let y = cellY; y < cellY + cellHeight; y += 1) {
    for (let x = cellX; x < cellX + cellWidth; x += 1) {
      const value = pixels[indexFor(x, y, width)] ?? 0;
      variance += (value - mean) ** 2;
    }
  }
  return {
    mean,
    stdev: Math.sqrt(variance / count),
  };
}

function normalizeVector(values: number[]): number[] {
  if (!values.length) {
    return [];
  }
  const magnitude = Math.sqrt(values.reduce((sum, current) => sum + current ** 2, 0));
  if (!Number.isFinite(magnitude) || magnitude <= 0) {
    return values.map(() => 0);
  }
  return values.map((value) => round3(value / magnitude));
}

export async function computeFaceEmbedding(imageBuffer: Buffer): Promise<number[]> {
  const raw = await toGreyscaleRaw(imageBuffer, 80, 80);
  const cellWidth = Math.floor(raw.width / EMBEDDING_GRID);
  const cellHeight = Math.floor(raw.height / EMBEDDING_GRID);
  const values: number[] = [];

  for (let row = 0; row < EMBEDDING_GRID; row += 1) {
    for (let column = 0; column < EMBEDDING_GRID; column += 1) {
      const stats = summarizeCell(
        raw.pixels,
        raw.width,
        column * cellWidth,
        row * cellHeight,
        cellWidth,
        cellHeight,
      );
      values.push(stats.mean / 255);
      values.push(stats.stdev / 128);
    }
  }

  if (values.length !== EMBEDDING_SIZE) {
    return normalizeVector(values);
  }
  return normalizeVector(values);
}

export function estimateHeadPose(landmarks: FaceLandmarks): HeadPose {
  const eyeCenterX = (landmarks.leftEye.x + landmarks.rightEye.x) / 2;
  const eyeCenterY = (landmarks.leftEye.y + landmarks.rightEye.y) / 2;
  const interEyeDistance = Math.max(0.0001, Math.abs(landmarks.rightEye.x - landmarks.leftEye.x));

  const yawNormalized = (landmarks.nose.x - eyeCenterX) / (interEyeDistance / 2);
  const pitchNormalized =
    (landmarks.nose.y - eyeCenterY) /
    Math.max(0.0001, ((landmarks.mouthLeft.y + landmarks.mouthRight.y) / 2 - eyeCenterY));
  const rollRadians = Math.atan2(
    landmarks.rightEye.y - landmarks.leftEye.y,
    landmarks.rightEye.x - landmarks.leftEye.x,
  );

  return {
    yaw: round3(clamp(yawNormalized * 35, -45, 45)),
    pitch: round3(clamp((pitchNormalized - 0.45) * 30, -35, 35)),
    roll: round3(clamp((rollRadians * 180) / Math.PI, -35, 35)),
  };
}

export function cosineSimilarity(vectorA: number[], vectorB: number[]): number {
  if (!vectorA.length || vectorA.length !== vectorB.length) {
    return 0;
  }
  let dot = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;
  for (let index = 0; index < vectorA.length; index += 1) {
    const left = vectorA[index] ?? 0;
    const right = vectorB[index] ?? 0;
    dot += left * right;
    magnitudeA += left * left;
    magnitudeB += right * right;
  }
  if (magnitudeA <= 0 || magnitudeB <= 0) {
    return 0;
  }
  return round3(dot / (Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB)));
}

export function validateLivenessSteps(
  resultsByStep: LivenessValidationInput,
  options?: {
    minYawDeltaDegrees?: number;
    minIdentitySimilarity?: number;
    minPitchDeltaDegrees?: number;
  },
): LivenessValidationResult {
  const minYawDeltaDegrees = options?.minYawDeltaDegrees ?? 8;
  const minIdentitySimilarity = options?.minIdentitySimilarity ?? 0.75;
  const minPitchDeltaDegrees = options?.minPitchDeltaDegrees ?? 5;
  const reasonCodes: string[] = [];

  const front = resultsByStep.front;
  const left = resultsByStep.left;
  const right = resultsByStep.right;
  const lookUp = resultsByStep.look_up;
  const lookDown = resultsByStep.look_down;

  if (!front) {
    return {
      passed: false,
      reasonCodes: ["missing_required_steps"],
      scores: {
        identityMinSimilarity: 0,
        yawLeftDelta: 0,
        yawRightDelta: 0,
        pitchUpDelta: 0,
        pitchDownDelta: 0,
      },
    };
  }

  for (const [step, result] of Object.entries(resultsByStep)) {
    if (!result) {
      continue;
    }
    if (!result.detection || result.detection.faceCount !== 1) {
      reasonCodes.push(`face_count_invalid_${step}`);
    }
  }

  const embeddings = [
    front.embedding,
    left?.embedding,
    right?.embedding,
    lookUp?.embedding,
    lookDown?.embedding,
    resultsByStep.smile?.embedding,
  ].filter((entry): entry is number[] => Array.isArray(entry) && entry.length > 0);
  let identityMinSimilarity = 0;
  if (embeddings.length >= 2) {
    const similarities: number[] = [];
    for (let index = 0; index < embeddings.length; index += 1) {
      for (let next = index + 1; next < embeddings.length; next += 1) {
        similarities.push(cosineSimilarity(embeddings[index]!, embeddings[next]!));
      }
    }
    identityMinSimilarity = Math.min(...similarities);
  }
  if (identityMinSimilarity < minIdentitySimilarity) {
    reasonCodes.push("identity_inconsistent");
  }

  const yawLeftDelta = left ? round3(Math.abs(front.pose.yaw - left.pose.yaw)) : 0;
  const yawRightDelta = right ? round3(Math.abs(right.pose.yaw - front.pose.yaw)) : 0;
  const pitchUpDelta = lookUp ? round3(front.pose.pitch - lookUp.pose.pitch) : 0;
  const pitchDownDelta = lookDown ? round3(lookDown.pose.pitch - front.pose.pitch) : 0;

  if (left && yawLeftDelta < minYawDeltaDegrees) {
    reasonCodes.push("left_pose_change_too_small");
  }
  if (right && yawRightDelta < minYawDeltaDegrees) {
    reasonCodes.push("right_pose_change_too_small");
  }
  if (!left && !right) {
    reasonCodes.push("horizontal_pose_change_missing");
  }

  if (lookUp && pitchUpDelta < minPitchDeltaDegrees) {
    reasonCodes.push("up_pose_change_too_small");
  }
  if (lookDown && pitchDownDelta < minPitchDeltaDegrees) {
    reasonCodes.push("down_pose_change_too_small");
  }

  const passed = reasonCodes.length === 0;
  return {
    passed,
    reasonCodes,
    scores: {
      identityMinSimilarity,
      yawLeftDelta,
      yawRightDelta,
      pitchUpDelta,
      pitchDownDelta,
    },
  };
}
