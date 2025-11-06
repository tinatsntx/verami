import { beforeEach, describe, expect, test, vi } from "vitest";
import { listFeedProfiles } from "../src/services/profileService";
import { prisma } from "../src/lib/prisma";
import { featureFlags } from "../src/featureFlags/sdk";

type LikeEdge = {
  fromUserId: string;
  toUserId: string;
  curated: boolean;
};

type MockUser = {
  id: string;
  displayName: string | null;
  incognito: boolean;
  createdAt: Date;
  likesReceived: LikeEdge[];
  likesSent: LikeEdge[];
};

const viewerId = "viewer_1";

const baseIncognito: MockUser = {
  id: "incognito_1",
  displayName: "Hidden Gem",
  incognito: true,
  createdAt: new Date("2025-01-01T00:00:00Z"),
  likesReceived: [],
  likesSent: []
};

const publicUser: MockUser = {
  id: "public_1",
  displayName: "Visible",
  incognito: false,
  createdAt: new Date("2025-01-02T00:00:00Z"),
  likesReceived: [],
  likesSent: []
};

describe("profile service incognito guards", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test("hides incognito profiles until viewer likes them", async () => {
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    const findMany = vi.spyOn(prisma.user, "findMany");

    findMany.mockResolvedValueOnce([publicUser, baseIncognito] as any);
    const initial = await listFeedProfiles(viewerId);
    expect(initial.map((p) => p.id)).not.toContain(baseIncognito.id);

    const likedIncognito: MockUser = {
      ...baseIncognito,
      likesReceived: [{ fromUserId: viewerId, toUserId: baseIncognito.id, curated: false }]
    };
    findMany.mockResolvedValueOnce([publicUser, likedIncognito] as any);
    const afterLike = await listFeedProfiles(viewerId);
    const incognitoProfile = afterLike.find((p) => p.id === baseIncognito.id);
    expect(incognitoProfile).toBeDefined();
    expect(incognitoProfile?.visibility).toBe("liked_by_viewer");
  });

  test("reveals incognito profiles to recipients of outbound likes", async () => {
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    const findMany = vi.spyOn(prisma.user, "findMany");

    const likingIncognito: MockUser = {
      ...baseIncognito,
      likesSent: [{ fromUserId: baseIncognito.id, toUserId: viewerId, curated: false }]
    };

    findMany.mockResolvedValueOnce([publicUser, likingIncognito] as any);
    const feed = await listFeedProfiles(viewerId);
    const incognitoProfile = feed.find((p) => p.id === baseIncognito.id);
    expect(incognitoProfile).toBeDefined();
    expect(incognitoProfile?.visibility).toBe("liked_you");
  });
});
