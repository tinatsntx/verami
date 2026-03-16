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
                    successfulDates: 12,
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
                      successfulDates: 12,
                      positiveFeedbackCount: 8,
                      hardNoFeedbackCount: 2,
                      successfulDatesPer100VerifiedActiveUsers: 28.57,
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
    expect(screen.getByText("Ranking rollout")).toBeInTheDocument();
    expect(screen.getByText("Canonical backend")).toBeInTheDocument();
    expect(screen.getByText("stability_rcfa")).toBeInTheDocument();
    expect(screen.getByText("Successful dates / 100 verified actives")).toBeInTheDocument();
    expect(screen.getAllByText("28.57").length).toBeGreaterThan(0);
    expect(screen.getByText("Active stakes")).toBeInTheDocument();
    expect(screen.getByText("Past-due memberships")).toBeInTheDocument();
    expect(screen.getByText("Identity")).toBeInTheDocument();
  });
});
