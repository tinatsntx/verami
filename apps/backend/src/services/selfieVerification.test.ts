import sharp from "sharp";

import { describe, expect, it } from "vitest";

import { verifySelfie } from "./selfieVerification";

async function solidImage(width: number, height: number, rgb: { r: number; g: number; b: number }) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { ...rgb, alpha: 1 },
    },
  })
    .jpeg()
    .toBuffer();
}

async function halfAndHalfImage(width: number, height: number) {
  const right = await sharp({
    create: {
      width: Math.floor(width / 2),
      height,
      channels: 3,
      background: { r: 235, g: 235, b: 235, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 25, g: 25, b: 25, alpha: 1 },
    },
  })
    .composite([{ input: right, left: Math.floor(width / 2), top: 0 }])
    .png()
    .toBuffer();
}

describe("verifySelfie", () => {
  it("rejects small resolution", async () => {
    const image = await solidImage(500, 500, { r: 120, g: 120, b: 120 });
    const result = await verifySelfie({ image });
    expect(result.decision).toBe("reject");
    expect(result.reason).toBe("resolution_too_low");
  });

  it("rejects too dark images", async () => {
    const image = await solidImage(800, 800, { r: 0, g: 0, b: 0 });
    const result = await verifySelfie({ image });
    expect(result.decision).toBe("reject");
    expect(result.reason).toBe("too_dark");
  });

  it("approves a clear high-contrast image", async () => {
    const image = await halfAndHalfImage(800, 800);
    const result = await verifySelfie({ image });
    expect(result.decision).toBe("approve");
    expect(result.reason).toBe("auto_approved");
  });
});

