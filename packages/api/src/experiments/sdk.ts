import crypto from "node:crypto";
import { ExperimentStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { publishEvent } from "../events/eventBus";
import { recordExperimentExposure } from "../analytics/dashboards";

type VariationConfig = {
  name: string;
  weight?: number;
};

type ExperimentConfig = {
  id: string;
  key: string;
  status: ExperimentStatus;
  variations: VariationConfig[];
};

type CachedExperiment = {
  expiresAt: number;
  config: ExperimentConfig | null;
};

const DEFAULT_TTL = 60_000;

export class ExperimentSDK {
  private cache = new Map<string, CachedExperiment>();

  constructor(private readonly ttlMs = DEFAULT_TTL) {}

  private async loadExperiment(key: string): Promise<ExperimentConfig | null> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.config;
    }

    try {
      const record = await prisma.experiment.findUnique({
        where: { key }
      });
      const config = record
        ? {
            ...record,
            variations: Array.isArray(record.variations)
              ? (record.variations as VariationConfig[])
              : []
          }
        : null;
      this.cache.set(key, { config, expiresAt: Date.now() + this.ttlMs });
      return config;
    } catch (error) {
      this.cache.set(key, { config: null, expiresAt: Date.now() + this.ttlMs });
      return null;
    }
  }

  private hashToBucket(experimentKey: string, userId: string) {
    const digest = crypto.createHash("sha256").update(`${experimentKey}:${userId}`).digest("hex");
    const bucket = Number.parseInt(digest.slice(0, 8), 16) / 0xffffffff;
    return bucket;
  }

  private pickVariation(experimentKey: string, userId: string, variations: VariationConfig[]): string {
    if (!variations.length) return "control";
    const total = variations.reduce((sum, v) => sum + (v.weight ?? 1), 0);
    const bucket = this.hashToBucket(experimentKey, userId);
    let cumulative = 0;
    for (const variation of variations) {
      cumulative += (variation.weight ?? 1) / total;
      if (bucket <= cumulative) {
        return variation.name;
      }
    }
    return variations[variations.length - 1].name;
  }

  async assign(userId: string, experimentKey: string, options: { logExposure?: boolean } = {}) {
    const experiment = await this.loadExperiment(experimentKey);
    if (!experiment || experiment.status !== ExperimentStatus.running) {
      return "control";
    }

    const existing = await prisma.experimentAssignment.findFirst({
      where: { userId, experimentId: experiment.id }
    });

    const variation =
      existing?.variation ?? this.pickVariation(experiment.key, userId, experiment.variations as VariationConfig[]);

    if (!existing) {
      await prisma.experimentAssignment.create({
        data: {
          userId,
          experimentId: experiment.id,
          variation
        }
      });
    }

    if (options.logExposure !== false) {
      publishEvent("experiment.exposure", {
        experimentKey: experiment.key,
        variation,
        userId
      });
      recordExperimentExposure(experiment.key, variation);
    }

    return variation;
  }
}

export const experimentSDK = new ExperimentSDK();
