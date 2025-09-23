import crypto from "node:crypto";

import OpenAI from "openai";

import { prisma } from "../db/prisma";
import { getEmbeddingsModel } from "../config/flags";

export type EmbeddingProfile = {
  userId: string;
  values?: string[] | null;
  interests?: string[] | null;
  bio?: string | null;
};

function computeVersion(profile: EmbeddingProfile): string {
  const hash = crypto.createHash("sha256");
  hash.update(profile.userId);
  hash.update("|");
  hash.update(JSON.stringify({
    values: profile.values ?? [],
    interests: profile.interests ?? [],
    bio: profile.bio ?? "",
  }));
  return hash.digest("hex");
}

function buildEmbeddingText(profile: EmbeddingProfile): string | null {
  const segments: string[] = [];
  const values = (profile.values ?? []).filter((value) => typeof value === "string" && value.trim().length > 0);
  const interests = (profile.interests ?? []).filter((value) => typeof value === "string" && value.trim().length > 0);
  const bio = typeof profile.bio === "string" ? profile.bio.trim() : "";

  if (values.length > 0) {
    segments.push(`Values: ${values.join(", ")}`);
  }
  if (interests.length > 0) {
    segments.push(`Interests: ${interests.join(", ")}`);
  }
  if (bio.length > 0) {
    segments.push(`Bio: ${bio}`);
  }

  if (segments.length === 0) {
    return null;
  }
  return segments.join("\n");
}

export async function ensureProfileEmbedding(profile: EmbeddingProfile | null | undefined) {
  if (!profile?.userId) {
    return null;
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return null;
  }

  const text = buildEmbeddingText(profile);
  if (!text) {
    return null;
  }

  const model = getEmbeddingsModel();
  const version = computeVersion(profile);

  try {
    const existing = await prisma.profileEmbedding.findUnique({ where: { userId: profile.userId } });
    if (existing && existing.model === model && existing.version === version && Array.isArray(existing.vector)) {
      return existing.vector as number[];
    }

    const client = new OpenAI({ apiKey });
    const response = await client.embeddings.create({ model, input: text });
    const vector = response.data?.[0]?.embedding;
    if (!Array.isArray(vector)) {
      return null;
    }

    await prisma.profileEmbedding.upsert({
      where: { userId: profile.userId },
      create: {
        userId: profile.userId,
        model,
        version,
        vector,
      },
      update: {
        model,
        version,
        vector,
      },
    });

    return vector as number[];
  } catch (error) {
    console.warn("profile_embedding_failed", error);
    return null;
  }
}
