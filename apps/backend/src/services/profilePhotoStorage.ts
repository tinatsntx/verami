import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { getOptionalEnv } from "../shared/env.js";

export const PROFILE_PHOTO_KEY_PREFIX = "profile-photos/";
export const PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX = "/uploads/profile-photos";

const uploadsDir = path.resolve(process.cwd(), "uploads", "profile-photos");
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
  return getOptionalEnv("SELFIE_S3_BUCKET") ?? resolveS3BucketFromUrl(getOptionalEnv("SELFIE_BUCKET_URL")) ?? null;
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
  const accessKeyId = getOptionalEnv("SELFIE_S3_ACCESS_KEY_ID") ?? getOptionalEnv("SELFIE_BUCKET_ACCESS_KEY");
  const secretAccessKey =
    getOptionalEnv("SELFIE_S3_SECRET_ACCESS_KEY") ?? getOptionalEnv("SELFIE_BUCKET_SECRET_KEY");
  if (!accessKeyId || !secretAccessKey) {
    return null;
  }
  return { accessKeyId, secretAccessKey };
}

function getS3Client(): S3Client {
  if (!s3Client) {
    const credentials = resolveS3Credentials();
    s3Client = new S3Client({
      region: resolveS3Region(),
      credentials: credentials ?? undefined,
    });
  }
  return s3Client;
}

function resolveStorageProvider(): "s3" | "local" {
  if (configuredStorageProvider !== "s3") {
    return "local";
  }
  const bucket = resolveS3Bucket();
  if (!bucket) {
    console.warn("[profile-photo] missing S3 bucket; falling back to local storage");
    return "local";
  }
  return "s3";
}

function deriveExtension(mimeType?: string | null): string {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  return ".jpg";
}

function mimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

function assertSafeProfilePhotoKey(key: string): string {
  if (!key.startsWith(PROFILE_PHOTO_KEY_PREFIX) || key.includes("..")) {
    throw new Error("invalid_profile_photo_key");
  }
  return key;
}

function toLocalPath(key: string): string {
  const safe = assertSafeProfilePhotoKey(key);
  const relativePath = safe.replace(PROFILE_PHOTO_KEY_PREFIX, "");
  const fullPath = path.resolve(uploadsDir, relativePath);
  if (!fullPath.startsWith(uploadsDir)) {
    throw new Error("invalid_profile_photo_key");
  }
  return fullPath;
}

function toLocalPublicPath(key: string): string {
  const safe = assertSafeProfilePhotoKey(key);
  const relativePath = safe
    .replace(PROFILE_PHOTO_KEY_PREFIX, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX}/${relativePath}`;
}

async function readLocalProfilePhotoDataUrl(key: string): Promise<string | null> {
  try {
    const fullPath = toLocalPath(key);
    const bytes = await fs.readFile(fullPath);
    return `data:${mimeFromPath(fullPath)};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

async function ensureDir() {
  await fs.mkdir(uploadsDir, { recursive: true });
}

async function uploadProfilePhotoLocal(key: string, file: Express.Multer.File): Promise<string> {
  await ensureDir();
  const fullPath = toLocalPath(key);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, file.buffer);
  return key;
}

export function normalizeProfilePhotoStorageKey(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.length) {
    return null;
  }
  try {
    return assertSafeProfilePhotoKey(trimmed);
  } catch {
    return null;
  }
}

export async function uploadProfilePhoto(userId: string, file: Express.Multer.File): Promise<string> {
  const filename = `${Date.now()}-${randomUUID()}${deriveExtension(file.mimetype)}`;
  const key = assertSafeProfilePhotoKey(`${PROFILE_PHOTO_KEY_PREFIX}${userId}/${filename}`);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      return uploadProfilePhotoLocal(key, file);
    }
    const client = getS3Client();
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype || "image/jpeg",
        }),
      );
      return key;
    } catch (error: any) {
      console.error("[profile-photo] s3 upload failed, falling back to local storage", error?.message || error);
    }
  }

  return uploadProfilePhotoLocal(key, file);
}

export async function resolveProfilePhotoDisplayUrl(value: string): Promise<string> {
  const trimmed = value.trim();
  if (!trimmed.length) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const key = normalizeProfilePhotoStorageKey(trimmed);
  if (!key) {
    return trimmed;
  }

  // Always prefer a local file if present. This keeps images renderable when
  // S3 upload fell back to local storage for the same key.
  const localDataUrl = await readLocalProfilePhotoDataUrl(key);
  if (localDataUrl) {
    return localDataUrl;
  }

  if (resolveStorageProvider() === "s3") {
    const bucket = resolveS3Bucket();
    if (bucket) {
      try {
        const signed = await getSignedUrl(
          getS3Client(),
          new GetObjectCommand({
            Bucket: bucket,
            Key: key,
          }),
          { expiresIn: 60 * 60 },
        );
        return signed;
      } catch (error: any) {
        console.error("[profile-photo] failed to resolve signed URL, trying local fallback", error?.message || error);
        const region = resolveS3Region();
        return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
      }
    }
  }
  return toLocalPublicPath(key);
}
