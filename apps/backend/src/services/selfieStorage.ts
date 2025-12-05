import { promises as fs } from "fs";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Readable } from "stream";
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

export async function uploadSelfie(userId: string, file: Express.Multer.File): Promise<string> {
  const fallbackExt = path.extname(file.originalname) || ".jpg";
  const ext = deriveExtension(file.mimetype) ?? fallbackExt;
  const filename = `${Date.now()}-${randomUUID()}${ext}`;

  if (storageProvider === "s3") {
    const bucket = getOptionalEnv("SELFIE_S3_BUCKET");
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
    }
    const key = `selfies/${userId}/${filename}`;
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype || "image/jpeg",
      }),
    );
    return key;
  }

  await ensureDir();
  const fullPath = path.join(uploadsDir, filename);
  await fs.writeFile(fullPath, file.buffer);
  return fullPath;
}

export async function downloadSelfie(
  location: string,
): Promise<{ data: Buffer; contentType: string }> {
  const provider = inferProvider(location);

  if (provider === "s3") {
    const bucket = getOptionalEnv("SELFIE_S3_BUCKET");
    if (!bucket) {
      throw new Error("Missing SELFIE_S3_BUCKET");
    }
    const key = extractKey(location);
    const client = getS3Client();
    const response = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
    const stream = response.Body as Readable;
    const data = await streamToBuffer(stream);
    return { data, contentType: response.ContentType ?? "image/jpeg" };
  }

  const data = await fs.readFile(location);
  return { data, contentType: mimeFromPath(location) ?? "image/jpeg" };
}

export function buildPublicSelfieUrl(filePath: string): string {
  const provider = inferProvider(filePath);
  if (provider === "s3") {
    const bucket = getOptionalEnv("SELFIE_S3_BUCKET");
    const region = getOptionalEnv("SELFIE_S3_REGION") ?? "us-east-1";
    if (!bucket) {
      return filePath;
    }
    return `https://${bucket}.s3.${region}.amazonaws.com/${extractKey(filePath)}`;
  }

  const base = getOptionalEnv("SELFIE_BUCKET_URL");
  if (!base) {
    return filePath;
  }
  const filename = path.basename(filePath);
  return `${base.replace(/\/+$/, "")}/${filename}`;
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

function inferProvider(location: string): "s3" | "local" {
  if (location.includes("uploads/selfies") || location.includes("uploads\\selfies")) return "local";
  if (storageProvider === "s3") return "s3";
  if (location.startsWith("selfies/")) return "s3";
  if (/\.amazonaws\.com/.test(location)) return "s3";
  return "local";
}

function extractKey(location: string): string {
  if (location.startsWith("selfies/")) return location;
  const match = location.match(/\/selfies\/(.+)$/);
  if (match && match[1]) {
    return `selfies/${match[1]}`;
  }
  return location;
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
