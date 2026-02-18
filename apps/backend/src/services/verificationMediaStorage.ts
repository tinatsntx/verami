import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { getOptionalEnv } from "../shared/env.js";

type VerificationMediaKind = "id_front" | "id_back" | "selfie";

const uploadsDir = path.resolve(process.cwd(), "uploads", "verification-media");
const keyPrefix = "verification/id-age-check/";

const configuredStorageProvider =
  (getOptionalEnv("SELFIE_STORAGE_PROVIDER") ?? "local").toLowerCase() === "s3" ? "s3" : "local";

let s3Client: S3Client | null = null;

type S3Credentials = { accessKeyId: string; secretAccessKey: string };

function resolveS3BucketFromUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const hostParts = host.split(".");
    if (hostParts.length >= 3 && hostParts[1] === "s3") {
      return hostParts[0] || null;
    }
    if (hostParts[0] === "s3") {
      const pathParts = url.pathname.split("/").filter(Boolean);
      if (pathParts.length > 0) {
        return pathParts[0];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function resolveS3Bucket(): string | null {
  return (
    getOptionalEnv("SELFIE_S3_BUCKET") ??
    resolveS3BucketFromUrl(getOptionalEnv("SELFIE_BUCKET_URL")) ??
    null
  );
}

function resolveStorageProvider(): "s3" | "local" {
  if (configuredStorageProvider !== "s3") {
    return "local";
  }
  const bucket = resolveS3Bucket();
  if (!bucket) {
    return "local";
  }
  return "s3";
}

function resolveS3Region(): string {
  return (
    getOptionalEnv("SELFIE_S3_REGION") ??
    getOptionalEnv("SELFIE_BUCKET_REGION") ??
    process.env.AWS_REGION ??
    process.env.AWS_DEFAULT_REGION ??
    "us-east-1"
  );
}

function resolveS3Credentials(): S3Credentials | null {
  const accessKeyId =
    getOptionalEnv("SELFIE_S3_ACCESS_KEY_ID") ?? getOptionalEnv("SELFIE_BUCKET_ACCESS_KEY");
  const secretAccessKey =
    getOptionalEnv("SELFIE_S3_SECRET_ACCESS_KEY") ?? getOptionalEnv("SELFIE_BUCKET_SECRET_KEY");
  if (!accessKeyId || !secretAccessKey) {
    return null;
  }
  return { accessKeyId, secretAccessKey };
}

function getS3Client(): S3Client {
  if (!s3Client) {
    const region = resolveS3Region();
    const credentials = resolveS3Credentials();
    s3Client = new S3Client({
      region,
      credentials: credentials ?? undefined,
    });
  }
  return s3Client;
}

function deriveExtension(mimeType?: string | null): string {
  if (mimeType === "image/png") {
    return ".png";
  }
  return ".jpg";
}

function assertSafeKey(key: string): string {
  if (!key.startsWith(keyPrefix)) {
    throw new Error("invalid_verification_media_key");
  }
  if (key.includes("..")) {
    throw new Error("invalid_verification_media_key");
  }
  return key;
}

async function ensureDir() {
  await fs.mkdir(uploadsDir, { recursive: true });
}

function toLocalPath(key: string): string {
  const safe = assertSafeKey(key);
  const fullPath = path.resolve(uploadsDir, safe.replace(keyPrefix, ""));
  if (!fullPath.startsWith(uploadsDir)) {
    throw new Error("invalid_verification_media_key");
  }
  return fullPath;
}

export async function uploadIdAgeCheckMedia(
  userId: string,
  kind: VerificationMediaKind,
  file: Express.Multer.File,
): Promise<string> {
  const ext = deriveExtension(file.mimetype);
  const filename = `${kind}-${Date.now()}-${randomUUID()}${ext}`;
  const key = `${keyPrefix}${userId}/${filename}`;
  const safe = assertSafeKey(key);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      throw new Error("missing_s3_bucket");
    }
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: safe,
        Body: file.buffer,
        ContentType: file.mimetype || "image/jpeg",
      }),
    );
    return safe;
  }

  await ensureDir();
  const fullPath = toLocalPath(safe);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, file.buffer);
  return safe;
}

export async function deleteVerificationMedia(key: string): Promise<void> {
  const safe = assertSafeKey(key);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      return;
    }
    const client = getS3Client();
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: safe,
      }),
    );
    return;
  }

  const fullPath = toLocalPath(safe);
  try {
    await fs.unlink(fullPath);
  } catch (error: any) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}
