import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import path from "path";

import { downloadSelfie, downloadSelfieBytes, uploadSelfie, normalizeSelfieKey } from "./selfieStorage";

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
    const result = await downloadSelfie(key, userId);
    expect(result.data?.toString()).toBe("hello-selfie");
    const legacyPath = `/old/uploads/${key}`;
    expect((await downloadSelfieBytes(legacyPath, userId)).toString()).toBe("hello-selfie");
    await expect(downloadSelfieBytes(key, "other-user")).rejects.toThrow("selfie_needs_reupload");
  });

  it("normalizes legacy paths to safe keys", () => {
    const legacy = "/var/app/uploads/selfies/user-test/file.jpg";
    const { key, legacy: isLegacy } = normalizeSelfieKey(legacy, userId);
    expect(key).toBe("selfies/user-test/file.jpg");
    expect(isLegacy).toBe(true);
  });

  it("requires reupload when key cannot be normalized", () => {
    expect(() => normalizeSelfieKey("../../../evil")).toThrow("selfie_needs_reupload");
    expect(() => normalizeSelfieKey("selfies/other-user/file.jpg", "user-test")).toThrow("selfie_needs_reupload");
  });

  it.each([
    "selfies/user-test/../file.jpg",
    "selfies/user-test/nested/file.jpg",
    "selfies/user-test/file.jpg?token=private",
    "selfies/user-test/file..jpg",
    "selfies/user-test/",
  ])("rejects unsafe keys: %s", (key) => {
    expect(() => normalizeSelfieKey(key, userId)).toThrow("selfie_needs_reupload");
  });

  it("converts Windows paths and leaves canonical keys unchanged", () => {
    expect(normalizeSelfieKey("C:\\uploads\\selfies\\user-test\\file.jpg", userId))
      .toEqual({ key: "selfies/user-test/file.jpg", legacy: true });
    expect(normalizeSelfieKey("selfies/user-test/file.jpg", userId))
      .toEqual({ key: "selfies/user-test/file.jpg", legacy: false });
  });
});
