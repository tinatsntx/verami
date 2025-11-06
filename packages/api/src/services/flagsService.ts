import { prisma } from "../lib/prisma";

export type FlagResponse = {
  name: string;
  enabled: boolean;
  description?: string | null;
  rollout: number;
};

export class FlagsService {
  async list(): Promise<FlagResponse[]> {
    const rows = await prisma.featureFlag.findMany({ orderBy: { name: "asc" } });
    return rows.map((row) => ({
      name: row.name,
      enabled: row.enabled,
      description: row.description,
      rollout: row.rollout
    }));
  }
}

export const flagsService = new FlagsService();
