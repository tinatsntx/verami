import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import path from "path";

import { downloadSelfie, uploadSelfie } from "./selfieStorage";

const baseDir = path.resolve(process.cwd(), "uploads", "selfies");

describe("selfieStorage", () => {
  const userId = "user-test";

  beforeAll(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  afterAll(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  it("rejects traversal keys", async () => {
    await expect(downloadSelfie("../etc/passwd")).rejects.toThrow();
  });

  it("saves and reads a local selfie with safe key", async () => {
    const key = await uploadSelfie(userId, {
      originalname: "photo.jpg",
      mimetype: "image/jpeg",
      buffer: Buffer.from("hello-selfie"),
      size: 12,
      fieldname: "file",
      stream: undefined as any,
      destination: "",
      filename: "",
      path: "",
    } as Express.Multer.File);

    expect(key.startsWith("selfies/")).toBe(true);
    const result = await downloadSelfie(key);
    expect(result.data?.toString()).toBe("hello-selfie");
  });
});
