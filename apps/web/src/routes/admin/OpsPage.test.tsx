import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OpsPage } from "./OpsPage";

describe("OpsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/admin/match-ops/metrics")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                metrics: {
                  latest: {
                    date: "2026-03-16T00:00:00.000Z",
                    computedAt: "2026-03-16T12:00:00.000Z",
                    windowDays: 28,
                    verifiedActiveUsers: 42,
                    chatsOpened: 30,
                    matchesWithFirstMessage: 24,
                    dateStakeAuthorizations: 16,
                    successfulDates: 12,
                    noShowOrFailedDates: 3,
                    positiveFeedbackCount: 8,
                    hardNoFeedbackCount: 2,
                    successfulDatesPer100VerifiedActiveUsers: 28.57,
                  },
                  trend: [
                    {
                      date: "2026-03-16T00:00:00.000Z",
                      computedAt: "2026-03-16T12:00:00.000Z",
                      windowDays: 28,
                      verifiedActiveUsers: 42,
                      chatsOpened: 30,
                      matchesWithFirstMessage: 24,
                      dateStakeAuthorizations: 16,
                      successfulDates: 12,
                      noShowOrFailedDates: 3,
                      positiveFeedbackCount: 8,
                      hardNoFeedbackCount: 2,
                      successfulDatesPer100VerifiedActiveUsers: 28.57,
                    },
                  ],
                  derivedRates: {
                    chatOpenRatePer100VerifiedActiveUsers: 71.43,
                    firstMessageRate: 80,
                    successfulDateRate: 75,
                    noShowRate: 20,
                  },
                  alerts: [
                    {
                      key: "chat_open_rate",
                      title: "Chat open rate / 100 verified actives",
                      status: "healthy",
                      value: 71.43,
                      unit: "percent",
                      direction: "below",
                      watchThreshold: 25,
                      alertThreshold: 10,
                      summary: "Chat open rate / 100 verified actives is inside the healthy band.",
                    },
                    {
                      key: "no_show_rate",
                      title: "No-show rate",
                      status: "watch",
                      value: 20,
                      unit: "percent",
                      direction: "above",
                      watchThreshold: 20,
                      alertThreshold: 35,
                      summary: "No-show rate is above the watch threshold and needs attention.",
                    },
                  ],
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        if (url.includes("/api/admin/experiments/match-ranking/rollout")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                key: "match_ranker_v1",
                featureFlags: {
                  experimentsEnabled: true,
                  rcfaEnabled: true,
                  rcfaMatchRankingEnabled: false,
                  rcfaExplanationsEnabled: true,
                },
                canonicalBackend: {
                  service: "apps/backend",
                  legacyService: "packages/api",
                },
                experiment: {
                  id: "exp-1",
                  key: "match_ranker_v1",
                  active: true,
                  startAt: "2026-03-16T00:00:00.000Z",
                  endAt: null,
                  allocation: [
                    {
                      variant: "control",
                      weight: 50,
                      baseVariant: "control",
                      rcfaRankingEnabled: false,
                    },
                    {
                      variant: "stability_rcfa",
                      weight: 50,
                      baseVariant: "stability",
                      rcfaRankingEnabled: true,
                    },
                  ],
                },
                assignments: [{ variant: "stability_rcfa", count: 1 }],
                exposures: [{ variant: "stability_rcfa", count: 1 }],
                outcomes: [{ variant: "stability_rcfa", type: "successful_date", count: 1 }],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        if (url.includes("/api/admin/pilot/health")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                item: {
                  generatedAt: "2026-03-16T12:00:00.000Z",
                  region: {
                    regionKey: "dfw",
                    name: "Dallas-Fort Worth",
                    mode: "INVITE_ONLY",
                    regionEnabled: true,
                    admitsPaused: false,
                    invitesPaused: false,
                    newMemberDailyCap: 25,
                    activeMemberCap: 250,
                    fallbackMessage: "Pilot access is limited while we pace admissions.",
                  },
                  waitlist: {
                    total: 120,
                    last7d: 24,
                  },
                  invites: {
                    created: 80,
                    redeemed: 36,
                    active: 18,
                  },
                  members: {
                    usersInScope: 58,
                    active: 34,
                    newToday: 4,
                  },
                  verificationFunnel: {
                    intakeComplete: 52,
                    phoneVerified: 40,
                    selfieApproved: 36,
                    rcfaCompleted: 28,
                    matchable: 34,
                  },
                  trust: [
                    {
                      key: "phone_verification",
                      label: "Phone verification",
                      mode: "vendor_backed",
                      providerConfigured: true,
                      providerName: "twilio_verify",
                      memberClaim: "Phone is confirmed with a one-time verification code.",
                      health: "healthy",
                      disabledReason: null,
                    },
                    {
                      key: "chemistry",
                      label: "Chemistry signals",
                      mode: "internal_eval_only",
                      providerConfigured: true,
                      providerName: "internal_chemistry_model_v2",
                      memberClaim: "Chemistry cues are experimental profile signals and not a verification result.",
                      health: "healthy",
                      disabledReason: null,
                    },
                  ],
                  moderation: {
                    openCases: 7,
                    urgentCases: 2,
                    casesLast7d: 11,
                    reportsLast7d: 9,
                    severityMix: {
                      low: 3,
                      medium: 2,
                      high: 1,
                      critical: 1,
                    },
                  },
                  concierge: {
                    threads: 14,
                    backlogThreads: 3,
                    userMessages24h: 19,
                    assistantMessages24h: 18,
                    fallbackResponses24h: 4,
                    modelResponses24h: 14,
                    averageLatencyMs24h: 860,
                  },
                  stakes: {
                    activeIntents: 5,
                    releasedBothLast7d: 6,
                    failedLast7d: 2,
                  },
                  privacy: {
                    dueCounts: {
                      chemistryPhotosDue: 3,
                      faceCheckMediaDue: 1,
                      selfieSessionsDue: 2,
                      exportsDue: 1,
                      pendingDeletionRequests: 2,
                      blockedDeletionRequests: 1,
                      readyExports: 4,
                    },
                    backlog: {
                      oldestPendingDeletionAgeHours: 18,
                      oldestReadyExportAgeHours: 6,
                    },
                    latestJobs: {
                      purge: { status: "SUCCEEDED", completedAt: "2026-03-16T11:45:00.000Z" },
                      accountDeletion: { status: "SUCCEEDED", completedAt: "2026-03-16T11:40:00.000Z" },
                    },
                  },
                  alerts: [
                    {
                      key: "report_spike",
                      title: "Reports in last 7 days",
                      status: "watch",
                      value: 9,
                      threshold: 10,
                      summary: "Reports in last 7 days is above the watch threshold.",
                    },
                  ],
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        return Promise.resolve(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders match operating metrics alongside existing ops cards", async () => {
    render(<OpsPage />);

    expect(await screen.findByText("Match operating system")).toBeInTheDocument();
    expect(screen.getByText("Pilot health snapshot")).toBeInTheDocument();
    expect(screen.getByText("Trust registry")).toBeInTheDocument();
    expect(screen.getByText("Verification, moderation, and concierge")).toBeInTheDocument();
    expect(screen.getByText("Dallas-Fort Worth")).toBeInTheDocument();
    expect(screen.getByText("Phone verification")).toBeInTheDocument();
    expect(screen.getByText("Concierge load")).toBeInTheDocument();
    expect(screen.getByText("Ranking rollout")).toBeInTheDocument();
    expect(screen.getByText("Canonical backend")).toBeInTheDocument();
    expect(screen.getByText("stability_rcfa")).toBeInTheDocument();
    expect(screen.getByText("Successful dates / 100 verified actives")).toBeInTheDocument();
    expect(screen.getByText("Date stake authorizations")).toBeInTheDocument();
    expect(screen.getByText("No-show rate")).toBeInTheDocument();
    expect(screen.getAllByText("28.57").length).toBeGreaterThan(0);
    expect(screen.getByText("Active stakes")).toBeInTheDocument();
    expect(screen.getByText("Past-due memberships")).toBeInTheDocument();
    expect(screen.getByText("Identity")).toBeInTheDocument();
  });
});
