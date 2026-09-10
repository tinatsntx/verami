import { promises as fs } from "fs";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import path from "path";
import { randomUUID } from "crypto";

import { getOptionalEnv } from "../shared/env.js";
import {
  resolveS3BucketFromUrl,
  resolveS3ClientOptions,
  resolveS3RegionFromUrl,
  type S3Credentials,
} from "./s3Endpoint";

const uploadsDir = path.resolve(process.cwd(), "uploads", "selfies");
const configuredStorageProvider =
  (getOptionalEnv("SELFIE_STORAGE_PROVIDER") ?? "local").toLowerCase() === "s3" ? "s3" : "local";

let s3Client: S3Client | null = null;

const resolveS3Bucket = (): string | null => {
  return (
    getOptionalEnv("SELFIE_S3_BUCKET") ??
    resolveS3BucketFromUrl(getOptionalEnv("SELFIE_BUCKET_URL")) ??
    null
  );
};

const resolveStorageProvider = (): "s3" | "local" => {
  if (configuredStorageProvider !== "s3") {
    return "local";
  }
  const bucket = resolveS3Bucket();
  if (!bucket) {
    console.warn("[selfie] missing S3 bucket; falling back to local storage");
    return "local";
  }
  return "s3";
};

const resolveS3Region = (): string => {
  return (
    resolveS3RegionFromUrl(getOptionalEnv("SELFIE_BUCKET_URL")) ??
    getOptionalEnv("SELFIE_S3_REGION") ??
    getOptionalEnv("SELFIE_BUCKET_REGION") ??
    process.env.AWS_REGION ??
    process.env.AWS_DEFAULT_REGION ??
    "us-east-1"
  );
};

const resolveS3Credentials = (): S3Credentials | null => {
  const accessKeyId =
    getOptionalEnv("SELFIE_S3_ACCESS_KEY_ID") ?? getOptionalEnv("SELFIE_BUCKET_ACCESS_KEY");
  const secretAccessKey =
    getOptionalEnv("SELFIE_S3_SECRET_ACCESS_KEY") ?? getOptionalEnv("SELFIE_BUCKET_SECRET_KEY");
  if (!accessKeyId || !secretAccessKey) {
    return null;
  }
  return { accessKeyId, secretAccessKey };
};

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

async function ensureDir() {
  await fs.mkdir(uploadsDir, { recursive: true });
}

function safeKey(userId: string, filename: string): string {
  return `selfies/${userId}/${filename}`;
}

async function uploadSelfieLocal(safeKeyValue: string, file: Express.Multer.File): Promise<string> {
  await ensureDir();
  const targetPath = path.resolve(uploadsDir, safeKeyValue.replace(/^selfies\//, ""));
  if (!targetPath.startsWith(uploadsDir)) {
    console.warn("[selfie] resolved path outside base", { safe: safeKeyValue, targetPath });
    throw new Error("invalid_selfie_key");
  }
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, file.buffer);
  return safeKeyValue;
}

async function deleteSelfieLocal(safeKeyValue: string): Promise<void> {
  await ensureDir();
  const targetPath = path.resolve(uploadsDir, safeKeyValue.replace(/^selfies\//, ""));
  if (!targetPath.startsWith(uploadsDir)) {
    console.warn("[selfie] resolved path outside base", { safe: safeKeyValue, targetPath });
    throw new Error("invalid_selfie_key");
  }

  try {
    await fs.unlink(targetPath);
  } catch (error: any) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}

function assertSafeKey(key: string): string {
  if (!key.startsWith("selfies/")) {
    console.warn("[selfie] invalid key prefix", { key });
    throw new Error("invalid_selfie_key");
  }
  if (key.includes("..")) {
    console.warn("[selfie] traversal detected", { key });
    throw new Error("invalid_selfie_key");
  }
  return key;
}

export function normalizeSelfieKey(input: string, expectedUserId?: string): { key: string; legacy: boolean } {
  const normalized = input.replace(/\\/g, "/").trim();
  const marker = normalized.lastIndexOf("/selfies/");
  const key = normalized.startsWith("selfies/")
    ? normalized
    : marker >= 0 ? normalized.slice(marker + 1) : "";
  const match = /^selfies\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_.-]+)$/.exec(key);
  if (!match || key.includes("..") || (expectedUserId && match[1] !== expectedUserId)) {
    throw new Error("selfie_needs_reupload");
  }
  return { key, legacy: input !== key };
}

export async function uploadSelfie(userId: string, file: Express.Multer.File): Promise<string> {
  const fallbackExt = path.extname(file.originalname) || ".jpg";
  const ext = deriveExtension(file.mimetype) ?? fallbackExt;
  const filename = `${Date.now()}-${randomUUID()}${ext}`;
  const key = safeKey(userId, filename);
  const { key: safe } = normalizeSelfieKey(key, userId);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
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
      console.error("[selfie] s3 upload failed, falling back to local storage", error?.message || error);
    }
  }

  return uploadSelfieLocal(safe, file);
}

export async function downloadSelfie(
  key: string,
  expectedUserId?: string,
): Promise<{ data?: Buffer; contentType?: string; url?: string }> {
  const { key: safe } = normalizeSelfieKey(key, expectedUserId);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
    }
    const client = getS3Client();
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: safe,
    });
    try {
      const url = await getSignedUrl(client, command, { expiresIn: 300 });
      return { url };
    } catch (error: any) {
      console.error("[selfie] s3 download failed, falling back to local storage", error?.message || error);
    }
  }

  await ensureDir();
  const fullPath = path.resolve(uploadsDir, safe.replace(/^selfies\//, ""));
  if (!fullPath.startsWith(uploadsDir)) {
    console.warn("[selfie] resolved path outside base", { key });
    throw new Error("invalid_selfie_key");
  }
  const data = await fs.readFile(fullPath);
  return { data, contentType: mimeFromPath(fullPath) ?? "image/jpeg" };
}

export async function downloadSelfieBytes(key: string, expectedUserId?: string): Promise<Buffer> {
  const { key: safe } = normalizeSelfieKey(key, expectedUserId);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
    }
    const client = getS3Client();
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: safe,
    });
    try {
      const response = await client.send(command);
      const body = response.Body;
      if (!body) {
        throw new Error("Missing S3 object body");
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

      throw new Error("Unsupported S3 body type");
    } catch (error: any) {
      console.error("[selfie] s3 download bytes failed, falling back to local storage", error?.message || error);
    }
  }

  await ensureDir();
  const fullPath = path.resolve(uploadsDir, safe.replace(/^selfies\//, ""));
  if (!fullPath.startsWith(uploadsDir)) {
    console.warn("[selfie] resolved path outside base", { key });
    throw new Error("invalid_selfie_key");
  }
  return fs.readFile(fullPath);
}

export async function deleteSelfie(key: string): Promise<void> {
  const safe = assertSafeKey(key);
  const provider = resolveStorageProvider();

  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
    }
    const client = getS3Client();
    try {
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: safe,
        }),
      );
      return;
    } catch (error: any) {
      console.error("[selfie] s3 delete failed, falling back to local cleanup", error?.message || error);
    }
  }

  await deleteSelfieLocal(safe);
}

export function buildPublicSelfieUrl(key: string): string {
  const safe = assertSafeKey(key);
  const provider = resolveStorageProvider();
  if (provider === "s3") {
    const bucket = resolveS3Bucket();
    const region = resolveS3Region();
    if (!bucket) {
      return safe;
    }
    return `https://${bucket}.s3.${region}.amazonaws.com/${safe}`;
  }

  const base = getOptionalEnv("SELFIE_BUCKET_URL");
  if (!base) {
    return safe;
  }
  return `${base.replace(/\/+$/, "")}/${safe.replace(/^selfies\//, "")}`;
}

function deriveExtension(mimeType?: string | null): string | null {
  if (!mimeType) {
    return null;
  }
  if (mimeType === "image/jpeg") {
    return ".jpg";
  }
  if (mimeType === "image/png") {
    return ".png";
  }
  return null;
}

function mimeFromPath(filePath: string): string | null {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  return null;
}
