import { beforeEach, describe, expect, test, vi } from "vitest";

type StoredUser = {
  id: string;
  displayName: string | null;
  incognito: boolean;
  createdAt: Date;
};

type StoredLike = {
  fromUserId: string;
  toUserId: string;
  curated: boolean;
  createdAt: Date;
};

const users = new Map<string, StoredUser>();
const likes: StoredLike[] = [];

const redisDelMock = vi.fn().mockResolvedValue(1);

function hydrateUser(user: StoredUser) {
  return {
    ...user,
    likesReceived: likes
      .filter((edge) => edge.toUserId === user.id)
      .map((edge) => ({ fromUserId: edge.fromUserId, toUserId: edge.toUserId, curated: edge.curated })),
    likesSent: likes
      .filter((edge) => edge.fromUserId === user.id)
      .map((edge) => ({ fromUserId: edge.fromUserId, toUserId: edge.toUserId, curated: edge.curated }))
  };
}

import { featureFlags } from "../src/featureFlags/sdk";
import {
  getIncognitoStatus,
  listFeedProfiles,
  sendLike,
  setIncognito
} from "../src/services/profileService";
import { prisma } from "../src/lib/prisma";
import * as redisLib from "../src/lib/redis";

describe("incognito flow e2e", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    users.clear();
    likes.length = 0;
    redisDelMock.mockClear();
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    vi.spyOn(redisLib, "getRedis").mockReturnValue({
      del: redisDelMock
    } as any);

    vi.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where, select }: any) => {
      const record = users.get(where.id);
      if (!record) return null;
      if (select) {
        const response: Record<string, unknown> = {};
        if (select.incognito) {
          response.incognito = record.incognito;
        }
        return response as any;
      }
      return hydrateUser(record) as any;
    });
    vi.spyOn(prisma.user, "update").mockImplementation(async ({ where, data, select }: any) => {
      const record = users.get(where.id);
      if (!record) throw new Error("user not found");
      if (typeof data.incognito === "boolean") {
        record.incognito = data.incognito;
      }
      const hydrated = hydrateUser(record);
      if (select) {
        const response: Record<string, unknown> = {};
        if (select.incognito) {
          response.incognito = record.incognito;
        }
        return response as any;
      }
      return hydrated as any;
    });
    vi.spyOn(prisma.user, "findMany").mockImplementation(async ({ take }: any = {}) => {
      const all = Array.from(users.values()).map(hydrateUser);
      return (typeof take === "number" ? all.slice(0, take) : all) as any;
    });
    vi.spyOn(prisma.userLike, "upsert").mockImplementation(async ({ where, update, create }: any) => {
      const key = where.fromUserId_toUserId;
      const existing = likes.find((edge) => edge.fromUserId === key.fromUserId && edge.toUserId === key.toUserId);
      if (existing) {
        if (typeof update.curated === "boolean") {
          existing.curated = update.curated;
        }
        return existing as any;
      }
      const record: StoredLike = {
        fromUserId: create.fromUserId,
        toUserId: create.toUserId,
        curated: Boolean(create.curated),
        createdAt: new Date()
      };
      likes.push(record);
      return record as any;
    });
    vi.spyOn(prisma.userBlock, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.riskScore, "findUnique").mockResolvedValue({ score: 0 } as any);

    users.set("incognito_user", {
      id: "incognito_user",
      displayName: "Quiet Quasar",
      incognito: false,
      createdAt: new Date("2025-01-01T00:00:00Z")
    });
    users.set("recipient_user", {
      id: "recipient_user",
      displayName: "Brave Beacon",
      incognito: false,
      createdAt: new Date("2025-01-02T00:00:00Z")
    });
  });

  test("toggle on/off persists and visibility updates for recipients", async () => {
    const initialStatus = await getIncognitoStatus("incognito_user");
    expect(initialStatus.incognito).toBe(false);

    await setIncognito("incognito_user", true);
    const toggledStatus = await getIncognitoStatus("incognito_user");
    expect(toggledStatus.incognito).toBe(true);

    const feedBefore = await listFeedProfiles("recipient_user");
    expect(feedBefore.map((p) => p.id)).not.toContain("incognito_user");

    await sendLike("incognito_user", "recipient_user");

    const feedAfterLike = await listFeedProfiles("recipient_user");
    const incognitoEntry = feedAfterLike.find((profile) => profile.id === "incognito_user");
    expect(incognitoEntry).toBeDefined();
    expect(incognitoEntry?.visibility).toBe("liked_you");

    await setIncognito("incognito_user", false);
    const feedAfterToggleOff = await listFeedProfiles("recipient_user");
    const visibleEntry = feedAfterToggleOff.find((profile) => profile.id === "incognito_user");
    expect(visibleEntry).toBeDefined();
    expect(visibleEntry?.visibility).toBe("public");
    expect(redisDelMock).toHaveBeenCalled();
  });
});
