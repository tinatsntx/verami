import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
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

function resolveS3RegionFromUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const hostParts = url.hostname.toLowerCase().split(".");
    const firstLabel = hostParts[0] ?? "";
    const dashedS3Match = firstLabel.match(/^s3[.-](.+)$/);
    if (dashedS3Match?.[1]) {
      return dashedS3Match[1];
    }
    const s3Index = hostParts.indexOf("s3");
    if (s3Index >= 0 && hostParts.length > s3Index + 1) {
      const candidate = hostParts[s3Index + 1];
      if (candidate && candidate !== "amazonaws" && candidate !== "dualstack") {
        return candidate;
      }
    }
    if (hostParts[0] === "s3" && hostParts.length > 1 && hostParts[1] !== "amazonaws") {
      return hostParts[1];
    }
  } catch {
    return null;
  }
  return null;
}

function resolveS3Region(): string {
  return (
    resolveS3RegionFromUrl(getOptionalEnv("SELFIE_BUCKET_URL")) ??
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

async function localProfilePhotoExists(key: string): Promise<boolean> {
  try {
    await fs.access(toLocalPath(key));
    return true;
  } catch {
    return false;
  }
}

async function s3ProfilePhotoExists(key: string): Promise<boolean> {
  const bucket = resolveS3Bucket();
  if (!bucket) {
    return false;
  }
  try {
    await getS3Client().send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
    return true;
  } catch {
    return false;
  }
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
      console.error("[profile-photo] s3 upload failed", error?.message || error);
      if (process.env.NODE_ENV === "production") {
        throw error;
      }
      console.warn("[profile-photo] falling back to local storage outside production");
    }
  }

  return uploadProfilePhotoLocal(key, file);
}

export async function resolveProfilePhotoDisplayUrl(value: string): Promise<string | null> {
  const trimmed = value.trim();
  if (!trimmed.length) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const key = normalizeProfilePhotoStorageKey(trimmed);
  if (!key) {
    return trimmed;
  }
  const hasLocalCopy = await localProfilePhotoExists(key);
  if (hasLocalCopy) {
    return toLocalPublicPath(key);
  }

  if (resolveStorageProvider() === "s3") {
    const bucket = resolveS3Bucket();
    if (bucket) {
      const exists = await s3ProfilePhotoExists(key);
      if (!exists) {
        return null;
      }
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
        console.error("[profile-photo] failed to resolve signed URL", error?.message || error);
        return null;
      }
    }
  }
  return null;
}

export async function downloadProfilePhotoBytes(key: string): Promise<Buffer> {
  const safe = assertSafeProfilePhotoKey(key);
  const hasLocalCopy = await localProfilePhotoExists(safe);
  if (hasLocalCopy) {
    return fs.readFile(toLocalPath(safe));
  }

  if (resolveStorageProvider() !== "s3") {
    throw new Error("profile_photo_not_found");
  }

  const bucket = resolveS3Bucket();
  if (!bucket) {
    throw new Error("profile_photo_not_found");
  }

  const response = await getS3Client().send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: safe,
    }),
  );
  const body = response.Body;
  if (!body) {
    throw new Error("profile_photo_not_found");
  }

  if (typeof (body as any).transformToByteArray === "function") {
    const bytes = await (body as any).transformToByteArray();
    return Buffer.from(bytes);
  }

  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }

  if (typeof (body as any).pipe === "function" || typeof (body as any)[Symbol.asyncIterator] === "function") {
    const chunks: Buffer[] = [];
    for await (const chunk of body as any) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  throw new Error("unsupported_profile_photo_stream");
}
