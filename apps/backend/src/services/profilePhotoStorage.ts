import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import sharp from "sharp";

import { getOptionalEnv } from "../shared/env.js";
import { resolveS3BucketFromUrl, resolveS3ClientOptions, type S3Credentials } from "./s3Endpoint";

export const PROFILE_PHOTO_KEY_PREFIX = "profile-photos/";
export const PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX = "/uploads/profile-photos";

const PROFILE_PHOTO_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const PROFILE_PHOTO_HEIC_MIME_TYPES = new Set(["image/heic", "image/heif"]);

const uploadsDir = path.resolve(process.cwd(), "uploads", "profile-photos");
const configuredStorageProvider =
  (getOptionalEnv("SELFIE_STORAGE_PROVIDER") ?? "local").toLowerCase() === "s3" ? "s3" : "local";

let s3Client: S3Client | null = null;

function resolveS3Bucket(): string | null {
  return getOptionalEnv("SELFIE_S3_BUCKET") ?? resolveS3BucketFromUrl(getOptionalEnv("SELFIE_BUCKET_URL")) ?? null;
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
    const bucketUrl = getOptionalEnv("SELFIE_BUCKET_URL");
    s3Client = new S3Client(
      resolveS3ClientOptions({
        bucketUrl,
        bucket: resolveS3Bucket(),
        region: getOptionalEnv("SELFIE_S3_REGION") ?? getOptionalEnv("SELFIE_BUCKET_REGION"),
        endpoint: getOptionalEnv("SELFIE_S3_ENDPOINT") ?? getOptionalEnv("SELFIE_BUCKET_ENDPOINT"),
        credentials: resolveS3Credentials(),
        awsRegion: process.env.AWS_REGION,
        awsDefaultRegion: process.env.AWS_DEFAULT_REGION,
      }),
    );
  }
  return s3Client;
}

async function localProfilePhotoExists(key: string): Promise<boolean> {
  try {
    await fs.access(toLocalPath(key));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return false;
    throw error;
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
  } catch (error) {
    const failure = error as { name?: string };
    if (failure.name === "NotFound" || failure.name === "NoSuchKey") return false;
    throw error;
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

function resolveUploadedMimeType(file: Express.Multer.File): string {
  const mimeType = file.mimetype?.trim().toLowerCase() ?? "";
  if (mimeType) {
    return mimeType;
  }

  const fileName = file.originalname?.trim().toLowerCase() ?? "";
  if (fileName.endsWith(".heic")) return "image/heic";
  if (fileName.endsWith(".heif")) return "image/heif";
  if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) return "image/jpeg";
  if (fileName.endsWith(".png")) return "image/png";
  if (fileName.endsWith(".webp")) return "image/webp";
  return "";
}

export async function normalizeProfilePhotoUpload(
  file: Express.Multer.File,
): Promise<Express.Multer.File | null> {
  const mimeType = resolveUploadedMimeType(file);
  if (PROFILE_PHOTO_MIME_TYPES.has(mimeType)) {
    return mimeType === file.mimetype ? file : { ...file, mimetype: mimeType };
  }
  if (!PROFILE_PHOTO_HEIC_MIME_TYPES.has(mimeType)) {
    return null;
  }

  try {
    const buffer = await sharp(file.buffer, { failOn: "warning" })
      .rotate()
      .jpeg({ quality: 88 })
      .toBuffer();
    const baseName = (file.originalname || "profile-photo.heic").replace(/\.[^.]+$/, "");
    return {
      ...file,
      buffer,
      size: buffer.length,
      mimetype: "image/jpeg",
      originalname: `${baseName || "profile-photo"}.jpg`,
    };
  } catch {
    return null;
  }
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

export function createProfilePhotoStorageKey(userId: string, file: Express.Multer.File): string {
  const filename = `${Date.now()}-${randomUUID()}${deriveExtension(file.mimetype)}`;
  return assertSafeProfilePhotoKey(`${PROFILE_PHOTO_KEY_PREFIX}${userId}/${filename}`);
}

export async function uploadProfilePhoto(
  userId: string, file: Express.Multer.File, reservedKey?: string,
): Promise<string> {
  const key = reservedKey ?? createProfilePhotoStorageKey(userId, file);
  assertOwnedProfilePhotoKey(userId, key);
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

function assertOwnedProfilePhotoKey(userId: string, key: string): void {
  // Destructive operations accept only an exact owned upload key, never a URL
  // or a path inferred from one. Filenames generated by upload are single segments.
  const segments = key.split('/');
  if (
    !/^[a-zA-Z0-9_-]+$/.test(userId) ||
    segments.length !== 3 ||
    segments[0] !== 'profile-photos' ||
    segments[1] !== userId ||
    !/^[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp)$/.test(segments[2])
  ) {
    throw new Error('invalid_profile_photo_key');
  }
}

export async function deleteProfilePhoto(userId: string, key: string): Promise<void> {
  assertOwnedProfilePhotoKey(userId, key);
  let providerError: unknown;
  if (resolveStorageProvider() === 's3') {
    const bucket = resolveS3Bucket();
    if (!bucket) throw new Error('profile_photo_bucket_missing');
    try {
      await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      providerError = error;
    }
  }
  try {
    await fs.unlink(toLocalPath(key));
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
  }
  if (providerError) throw providerError;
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
        throw error;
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
