import sharp from "sharp";

export type SelfieVerificationDecision = "approve" | "reject" | "needs_manual_review";

export type SelfieVerificationResult = {
  decision: SelfieVerificationDecision;
  reason: string;
  metrics?: {
    width?: number;
    height?: number;
    brightness?: number;
    contrast?: number;
    laplacianStdev?: number | null;
  };
};

export type VerifySelfieInput = {
  image: Buffer;
};

const MIN_DIMENSION = 480;
const MIN_TOTAL_PIXELS = 250_000;
const MIN_BRIGHTNESS = 40;
const MAX_BRIGHTNESS = 220;
const MIN_CONTRAST = 20;
const MIN_LAPLACIAN_STDEV = 10;

export async function verifySelfie(input: VerifySelfieInput): Promise<SelfieVerificationResult> {
  const image = sharp(input.image, { failOnError: false });
  const metadata = await image.metadata();
  const width = metadata.width ?? undefined;
  const height = metadata.height ?? undefined;

  const metrics: SelfieVerificationResult["metrics"] = {
    width,
    height,
  };

  if (!width || !height) {
    return { decision: "reject", reason: "invalid_image", metrics };
  }

  if (Math.min(width, height) < MIN_DIMENSION || width * height < MIN_TOTAL_PIXELS) {
    return { decision: "reject", reason: "resolution_too_low", metrics };
  }

  const stats = await image.stats();
  const r = stats.channels[0]?.mean ?? 0;
  const g = stats.channels[1]?.mean ?? 0;
  const b = stats.channels[2]?.mean ?? 0;
  const brightness = (r + g + b) / 3;
  metrics.brightness = round3(brightness);

  const contrast =
    stats.channels.reduce((sum, channel) => sum + (channel?.stdev ?? 0), 0) /
    Math.max(1, stats.channels.length);
  metrics.contrast = round3(contrast);

  if (brightness < MIN_BRIGHTNESS) {
    return { decision: "reject", reason: "too_dark", metrics };
  }
  if (brightness > MAX_BRIGHTNESS) {
    return { decision: "reject", reason: "too_bright", metrics };
  }
  if (contrast < MIN_CONTRAST) {
    return { decision: "reject", reason: "low_contrast", metrics };
  }

  const laplacianStdev = await computeLaplacianStdev(image);
  metrics.laplacianStdev = laplacianStdev === null ? null : round3(laplacianStdev);

  if (laplacianStdev !== null && laplacianStdev < MIN_LAPLACIAN_STDEV) {
    return { decision: "needs_manual_review", reason: "blurry", metrics };
  }

  return { decision: "approve", reason: "auto_approved", metrics };
}

function round3(value: number): number {
  return Number(value.toFixed(3));
}

async function computeLaplacianStdev(image: sharp.Sharp): Promise<number | null> {
  try {
    const resized = image
      .clone()
      .resize({
        width: 256,
        height: 256,
        fit: "inside",
        withoutEnlargement: true,
      })
      .greyscale()
      .convolve({
        width: 3,
        height: 3,
        kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0],
      });

    const stats = await resized.stats();
    return stats.channels[0]?.stdev ?? null;
  } catch {
    return null;
  }
}
