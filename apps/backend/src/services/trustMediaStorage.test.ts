import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { promises as fs } from "fs";
import path from "path";

import { downloadTrustMedia, uploadChemistryMedia } from "./trustMediaStorage";

const baseDir = path.resolve(process.cwd(), "uploads", "trust-media");

describe("trustMediaStorage", () => {
  beforeAll(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  afterAll(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  it("rejects traversal-like keys", async () => {
    await expect(downloadTrustMedia("chemistry", "../etc/passwd")).rejects.toThrow();
  });

  it("stores and reads chemistry media locally", async () => {
    const key = await uploadChemistryMedia("user-1", {
      originalname: "photo.jpg",
      mimetype: "image/jpeg",
      buffer: Buffer.from("chemistry-bytes"),
      size: 15,
      fieldname: "file",
      stream: undefined as any,
      destination: "",
      filename: "",
      path: "",
    } as Express.Multer.File);

    expect(key.startsWith("chemistry/uploads/user-1/")).toBe(true);
    const downloaded = await downloadTrustMedia("chemistry", key);
    expect(downloaded.toString()).toBe("chemistry-bytes");
  });
});
