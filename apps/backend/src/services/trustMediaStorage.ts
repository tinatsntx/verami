import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { getOptionalEnv } from "../shared/env.js";
import { resolveS3BucketFromUrl, resolveS3ClientOptions, type S3Credentials } from "./s3Endpoint";

type TrustMediaDomain = "facecheck" | "chemistry";
type FaceCheckStep = "front" | "left" | "right" | "look_up" | "look_down" | "smile";

const uploadsDir = path.resolve(process.cwd(), "uploads", "trust-media");
const configuredStorageProvider =
  (getOptionalEnv("SELFIE_STORAGE_PROVIDER") ?? "local").toLowerCase() === "s3" ? "s3" : "local";

const keyPrefixByDomain: Record<TrustMediaDomain, string> = {
  facecheck: "verification/facecheck/",
  chemistry: "chemistry/uploads/",
};

let s3Client: S3Client | null = null;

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
    throw new Error("trust_media_s3_bucket_missing");
  }
  return "s3";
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

function deriveExtension(mimeType?: string | null): string {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  return ".jpg";
}

function getDomainPrefix(domain: TrustMediaDomain): string {
  return keyPrefixByDomain[domain];
}

function assertSafeKey(domain: TrustMediaDomain, key: string): string {
  const prefix = getDomainPrefix(domain);
  if (!key.startsWith(prefix)) {
    throw new Error("invalid_trust_media_key");
  }
  if (key.includes("..")) {
    throw new Error("invalid_trust_media_key");
  }
  return key;
}

async function ensureDir() {
  await fs.mkdir(uploadsDir, { recursive: true });
}

function toLocalPath(domain: TrustMediaDomain, key: string): string {
  const safe = assertSafeKey(domain, key);
  const relativePath = safe.replace(getDomainPrefix(domain), "");
  const fullPath = path.resolve(uploadsDir, domain, relativePath);
  if (!fullPath.startsWith(path.resolve(uploadsDir, domain))) {
    throw new Error("invalid_trust_media_key");
  }
  return fullPath;
}

async function uploadLocal(domain: TrustMediaDomain, key: string, file: Express.Multer.File): Promise<string> {
  await ensureDir();
  const fullPath = toLocalPath(domain, key);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, file.buffer);
  return key;
}

function createMediaKey(
  domain: TrustMediaDomain,
  userId: string,
  filenamePrefix: string,
  mimeType?: string | null,
): string {
  return assertSafeKey(
    domain,
    `${getDomainPrefix(domain)}${userId}/${filenamePrefix}-${Date.now()}-${randomUUID()}${deriveExtension(mimeType)}`,
  );
}

async function uploadMediaAtKey(
  domain: TrustMediaDomain,
  key: string,
  file: Express.Multer.File,
): Promise<string> {
  const safe = assertSafeKey(domain, key);
  const provider = resolveStorageProvider();
  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      throw new Error("trust_media_s3_bucket_missing");
    }
    const client = getS3Client();
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: safe,
          Body: file.buffer,
          ContentType: file.mimetype || "image/jpeg",
        }),
      );
      return safe;
    } catch (error: any) {
      console.error("[trust-media] s3 upload failed", {
        domain,
        key: safe,
        error: error?.message || String(error),
      });
      throw error;
    }
  }
  return uploadLocal(domain, safe, file);
}

async function uploadMedia(
  domain: TrustMediaDomain,
  userId: string,
  filenamePrefix: string,
  file: Express.Multer.File,
): Promise<string> {
  const key = createMediaKey(domain, userId, filenamePrefix, file.mimetype);
  return uploadMediaAtKey(domain, key, file);
}

export function createFaceCheckMediaKey(
  userId: string,
  attemptId: string,
  step: FaceCheckStep,
  mimeType?: string | null,
): string {
  return createMediaKey("facecheck", userId, `${attemptId}-${step}`, mimeType);
}

export async function uploadFaceCheckMediaAtKey(
  key: string,
  file: Express.Multer.File,
): Promise<string> {
  return uploadMediaAtKey("facecheck", key, file);
}

export async function uploadFaceCheckMedia(
  userId: string,
  attemptId: string,
  step: FaceCheckStep,
  file: Express.Multer.File,
): Promise<string> {
  const key = createFaceCheckMediaKey(userId, attemptId, step, file.mimetype);
  return uploadFaceCheckMediaAtKey(key, file);
}

export async function uploadChemistryMedia(userId: string, file: Express.Multer.File): Promise<string> {
  return uploadMedia("chemistry", userId, "photo", file);
}

export async function deleteTrustMedia(domain: TrustMediaDomain, key: string): Promise<void> {
  const safe = assertSafeKey(domain, key);
  const provider = resolveStorageProvider();
  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      const fullPath = toLocalPath(domain, safe);
      try {
        await fs.unlink(fullPath);
      } catch (error: any) {
        if (error?.code !== "ENOENT") {
          throw error;
        }
      }
      return;
    }
    try {
      await getS3Client().send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: safe,
        }),
      );
    } catch (error: any) {
      console.error("[trust-media] s3 delete failed", {
        domain,
        key: safe,
        error: error?.message || String(error),
      });
      const fullPath = toLocalPath(domain, safe);
      try {
        await fs.unlink(fullPath);
      } catch (localError: any) {
        if (localError?.code !== "ENOENT") {
          console.error("[trust-media] local cleanup after s3 delete failure also failed", {
            domain,
            key: safe,
            error: localError?.message || String(localError),
          });
        }
      }
      throw error;
    }
    const fullPath = toLocalPath(domain, safe);
    try {
      await fs.unlink(fullPath);
    } catch (error: any) {
      if (error?.code !== "ENOENT") {
        throw error;
      }
    }
    return;
  }

  const fullPath = toLocalPath(domain, safe);
  try {
    await fs.unlink(fullPath);
  } catch (error: any) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}

export async function downloadTrustMedia(domain: TrustMediaDomain, key: string): Promise<Buffer> {
  const safe = assertSafeKey(domain, key);
  const provider = resolveStorageProvider();
  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      const fullPath = toLocalPath(domain, safe);
      return fs.readFile(fullPath);
    }
    try {
      const response = await getS3Client().send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: safe,
        }),
      );
      const body = response.Body;
      if (!body) {
        throw new Error("trust_media_missing");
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
      throw new Error("unsupported_trust_media_stream");
    } catch (error: any) {
      console.warn("[trust-media] s3 download failed; attempting local fallback", {
        domain,
        key: safe,
        error: error?.message || String(error),
      });
      const fullPath = toLocalPath(domain, safe);
      return fs.readFile(fullPath);
    }
  }

  const fullPath = toLocalPath(domain, safe);
  return fs.readFile(fullPath);
}
