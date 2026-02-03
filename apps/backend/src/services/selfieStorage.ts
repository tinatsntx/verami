import { promises as fs } from "fs";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import path from "path";
import { randomUUID } from "crypto";

import { getOptionalEnv } from "../shared/env.js";

const uploadsDir = path.resolve(process.cwd(), "uploads", "selfies");
const configuredStorageProvider =
  (getOptionalEnv("SELFIE_STORAGE_PROVIDER") ?? "local").toLowerCase() === "s3" ? "s3" : "local";

let s3Client: S3Client | null = null;

type S3Credentials = { accessKeyId: string; secretAccessKey: string };

const resolveS3BucketFromUrl = (raw?: string | null): string | null => {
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
};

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
    const region = resolveS3Region();
    const credentials = resolveS3Credentials();
    s3Client = new S3Client({
      region,
      credentials: credentials ?? undefined,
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

export async function uploadSelfie(userId: string, file: Express.Multer.File): Promise<string> {
  const fallbackExt = path.extname(file.originalname) || ".jpg";
  const ext = deriveExtension(file.mimetype) ?? fallbackExt;
  const filename = `${Date.now()}-${randomUUID()}${ext}`;
  const key = safeKey(userId, filename);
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
): Promise<{ data?: Buffer; contentType?: string; url?: string }> {
  const safe = assertSafeKey(key);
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

export async function downloadSelfieBytes(key: string): Promise<Buffer> {
  const safe = assertSafeKey(key);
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
