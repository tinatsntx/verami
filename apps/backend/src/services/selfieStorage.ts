import { promises as fs } from "fs";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import path from "path";
import { randomUUID } from "crypto";

import { getOptionalEnv } from "../shared/env.js";

const uploadsDir = path.resolve(process.cwd(), "uploads", "selfies");
const storageProvider = (getOptionalEnv("SELFIE_STORAGE_PROVIDER") ?? "local").toLowerCase() === "s3" ? "s3" : "local";

let s3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (!s3Client) {
    const region = getOptionalEnv("SELFIE_S3_REGION");
    const accessKeyId = getOptionalEnv("SELFIE_S3_ACCESS_KEY_ID");
    const secretAccessKey = getOptionalEnv("SELFIE_S3_SECRET_ACCESS_KEY");
    if (!region || !accessKeyId || !secretAccessKey) {
      throw new Error("Missing S3 configuration for selfie storage");
    }
    s3Client = new S3Client({
      region,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return s3Client;
}

async function ensureDir() {
  await fs.mkdir(uploadsDir, { recursive: true });
}

function safeKey(userId: string, filename: string): string {
  return `selfies/${userId}/${filename}`;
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

function extractLegacySafeKey(value: string): { key: string | null; legacy: boolean } {
  const normalized = value.replace(/\\/g, "/").trim();
  if (!normalized.length) {
    return { key: null, legacy: false };
  }
  if (normalized.startsWith("selfies/")) {
    return { key: normalized, legacy: false };
  }

  const idx = normalized.lastIndexOf("/selfies/");
  if (idx === -1) {
    return { key: null, legacy: true };
  }
  const slice = normalized.slice(idx + 1); // include leading selfies/...
  if (!slice.startsWith("selfies/")) {
    return { key: null, legacy: true };
  }
  return { key: slice, legacy: true };
}

export function normalizeSelfieKey(input: string, expectedUserId?: string): { key: string; legacy: boolean } {
  const candidate = extractLegacySafeKey(input);
  if (!candidate.key) {
    throw new Error("selfie_needs_reupload");
  }
  const match = /^selfies\/([a-zA-Z0-9-]{8,})\/([^/]+)$/.exec(candidate.key);
  if (!match) {
    throw new Error("selfie_needs_reupload");
  }
  const userId = match[1];
  const filePart = match[2];
  if (expectedUserId && expectedUserId !== userId) {
    console.warn("[selfie] userId mismatch for legacy key", { expectedUserId, userId });
    throw new Error("selfie_needs_reupload");
  }
  const filename = path.posix.basename(filePart);
  if (!filename || filename.includes("..")) {
    throw new Error("selfie_needs_reupload");
  }
  const safe = assertSafeKey(`selfies/${userId}/${filename}`);
  return { key: safe, legacy: candidate.legacy || candidate.key !== safe };
}

export async function uploadSelfie(userId: string, file: Express.Multer.File): Promise<string> {
  const fallbackExt = path.extname(file.originalname) || ".jpg";
  const ext = deriveExtension(file.mimetype) ?? fallbackExt;
  const filename = `${Date.now()}-${randomUUID()}${ext}`;
  const key = safeKey(userId, filename);
  const { key: safe } = normalizeSelfieKey(key, userId);

  if (storageProvider === "s3") {
    const bucket = getOptionalEnv("SELFIE_S3_BUCKET");
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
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
  const targetPath = path.resolve(uploadsDir, safe.replace(/^selfies\//, ""));
  if (!targetPath.startsWith(uploadsDir)) {
    console.warn("[selfie] resolved path outside base", { safe, targetPath });
    throw new Error("invalid_selfie_key");
  }
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, file.buffer);
  return safe;
}

export async function downloadSelfie(
  key: string,
  expectedUserId?: string,
): Promise<{ data?: Buffer; contentType?: string; url?: string }> {
  const { key: safe } = normalizeSelfieKey(key, expectedUserId);

  if (storageProvider === "s3") {
    const bucket = getOptionalEnv("SELFIE_S3_BUCKET");
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
    }
    const client = getS3Client();
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: safe,
    });
    const url = await getSignedUrl(client, command, { expiresIn: 300 });
    return { url };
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

export function buildPublicSelfieUrl(key: string): string {
  const safe = assertSafeKey(key);
  if (storageProvider === "s3") {
    const bucket = getOptionalEnv("SELFIE_S3_BUCKET");
    const region = getOptionalEnv("SELFIE_S3_REGION") ?? "us-east-1";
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
