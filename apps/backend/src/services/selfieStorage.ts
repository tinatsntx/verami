import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";

import { getOptionalEnv } from "../shared/env.js";

const uploadsDir = path.resolve(process.cwd(), "uploads", "selfies");

async function ensureDir() {
  await fs.mkdir(uploadsDir, { recursive: true });
}

export async function uploadSelfie(userId: string, file: Express.Multer.File): Promise<string> {
  await ensureDir();
  const fallbackExt = path.extname(file.originalname) || ".jpg";
  const ext = deriveExtension(file.mimetype) ?? fallbackExt;
  const filename = `${userId}-${Date.now()}-${randomUUID()}${ext}`;
  const fullPath = path.join(uploadsDir, filename);
  await fs.writeFile(fullPath, file.buffer);
  return fullPath;
}

export async function downloadSelfie(filePath: string): Promise<Buffer> {
  return fs.readFile(filePath);
}

export function buildPublicSelfieUrl(filePath: string): string {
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
