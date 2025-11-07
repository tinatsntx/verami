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

vi.mock("../src/lib/redis", () => ({
  getRedis: () => ({
    del: redisDelMock
  })
}));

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

vi.mock("../src/lib/prisma", () => {
  const prisma = {
    user: {
      findUnique: async ({ where, select }: any) => {
        const record = users.get(where.id);
        if (!record) return null;
        if (select) {
          const response: Record<string, unknown> = {};
          if (select.incognito) {
            response.incognito = record.incognito;
          }
          return response;
        }
        return hydrateUser(record);
      },
      update: async ({ where, data, select }: any) => {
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
          return response;
        }
        return hydrated;
      },
      findMany: async ({ take }: any = {}) => {
        const all = Array.from(users.values()).map(hydrateUser);
        return typeof take === "number" ? all.slice(0, take) : all;
      }
    },
    userLike: {
      upsert: async ({ where, update, create }: any) => {
        const key = where.fromUserId_toUserId;
        const existing = likes.find(
          (edge) => edge.fromUserId === key.fromUserId && edge.toUserId === key.toUserId
        );
        if (existing) {
          if (typeof update.curated === "boolean") {
            existing.curated = update.curated;
          }
          return existing;
        }
        const record: StoredLike = {
          fromUserId: create.fromUserId,
          toUserId: create.toUserId,
          curated: Boolean(create.curated),
          createdAt: new Date()
        };
        likes.push(record);
        return record;
      }
    },
    userBlock: {
      findFirst: async () => null
    },
    riskScore: {
      findUnique: async () => ({ score: 0 })
    }
  };
  return { prisma };
});

import { featureFlags } from "../src/featureFlags/sdk";
import {
  getIncognitoStatus,
  listFeedProfiles,
  sendLike,
  setIncognito
} from "../src/services/profileService";

const flagSpy = vi.spyOn(featureFlags, "isEnabled");

describe("incognito flow e2e", () => {
  beforeEach(() => {
    users.clear();
    likes.length = 0;
    redisDelMock.mockClear();
    flagSpy.mockClear();
    flagSpy.mockResolvedValue(true);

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
