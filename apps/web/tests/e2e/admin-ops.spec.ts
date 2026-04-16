import { expect, test } from "@playwright/test";

import { mockAuthenticatedUser } from "./helpers/auth";
import { CORS_HEADERS, apiPath, fulfillPreflight } from "./helpers/route";

test.describe("Admin ops health", () => {
  test("renders the read-only pilot health and trust registry surfaces", async ({ page }) => {
    await mockAuthenticatedUser(page, {
      userId: "admin-user-1",
      email: "admin@example.com",
      backendToken: "admin-backend-token",
      seedLaunchGate: true,
    });

    await page.route(apiPath("/me(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          user: {
            id: "admin-user-1",
            email: "admin@example.com",
            emailVerifiedAt: new Date().toISOString(),
            phone: null,
            phoneVerifiedAt: null,
            state: "ACTIVE",
            role: "ADMIN",
            intakeComplete: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          profile: null,
          intake: {
            id: "intake-1",
            status: "SUBMITTED",
            updatedAt: new Date().toISOString(),
          },
          features: {
            canAccessIntake: true,
            canUseMessaging: true,
            canSeeDiscovery: true,
            profileStatus: "ACTIVE",
          },
          nextStep: "READY_TO_USE",
        }),
      });
    });

    await page.route("**/api/admin/stakes/active", (route) => {
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/admin/memberships/past-due", (route) => {
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/admin/identity?state=*", (route) => {
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/admin/match-ops/metrics?limit=7", (route) => {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          metrics: {
            latest: null,
            trend: [],
            derivedRates: {
              chatOpenRatePer100VerifiedActiveUsers: null,
              firstMessageRate: null,
              successfulDateRate: null,
              noShowRate: null,
            },
            alerts: [],
          },
        }),
      });
    });
    await page.route("**/api/admin/experiments/match-ranking/rollout", (route) => {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          key: "match_ranker_v1",
          featureFlags: {
            experimentsEnabled: true,
            rcfaEnabled: true,
            rcfaMatchRankingEnabled: true,
            rcfaExplanationsEnabled: true,
          },
          canonicalBackend: {
            service: "apps/backend",
            legacyService: "packages/api",
          },
          experiment: null,
          assignments: [],
          exposures: [],
          outcomes: [],
        }),
      });
    });
    await page.route("**/api/admin/pilot/health", (route) => {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          item: {
            generatedAt: new Date().toISOString(),
            region: {
              regionKey: "dfw",
              name: "Dallas-Fort Worth",
              mode: "INVITE_ONLY",
              regionEnabled: true,
              admitsPaused: false,
              invitesPaused: false,
              newMemberDailyCap: 25,
              activeMemberCap: 150,
              fallbackMessage: null,
            },
            waitlist: { total: 11, last7d: 5 },
            invites: { created: 8, redeemed: 3, active: 5 },
            members: { usersInScope: 14, active: 9, newToday: 2 },
            verificationFunnel: {
              intakeComplete: 12,
              phoneVerified: 10,
              selfieApproved: 8,
              rcfaCompleted: 7,
              matchable: 9,
            },
            trust: [
              {
                key: "phone_verification",
                label: "Phone verification",
                mode: "vendor_backed",
                providerConfigured: true,
                providerName: "twilio_verify",
                health: "healthy",
                memberClaim: "Phone is confirmed with a one-time verification code.",
                disabledReason: null,
              },
            ],
            moderation: {
              openCases: 2,
              urgentCases: 1,
              casesLast7d: 3,
              reportsLast7d: 3,
              severityMix: { low: 1, medium: 1, high: 1, critical: 0 },
            },
            concierge: {
              threads: 6,
              backlogThreads: 2,
              userMessages24h: 15,
              assistantMessages24h: 13,
              fallbackResponses24h: 2,
              modelResponses24h: 11,
              averageLatencyMs24h: 840,
            },
            matchFlow: {
              latest: null,
              trend: [],
              derivedRates: {
                chatOpenRatePer100VerifiedActiveUsers: null,
                firstMessageRate: null,
                successfulDateRate: null,
                noShowRate: null,
              },
              alerts: [],
            },
            stakes: {
              activeIntents: 1,
              releasedBothLast7d: 2,
              failedLast7d: 0,
            },
            privacy: {
              dueCounts: {
                chemistryPhotosDue: 0,
                faceCheckMediaDue: 1,
                selfieSessionsDue: 0,
                exportsDue: 1,
                pendingDeletionRequests: 1,
                blockedDeletionRequests: 0,
                readyExports: 1,
              },
              backlog: {
                oldestPendingDeletionAgeHours: 6,
                oldestReadyExportAgeHours: 2,
              },
              latestJobs: {
                purge: { status: "completed", completedAt: new Date().toISOString() },
                accountDeletion: { status: "completed", completedAt: new Date().toISOString() },
              },
            },
            alerts: [
              {
                key: "concierge_backlog",
                title: "Concierge backlog threads",
                status: "watch",
                value: 2,
                threshold: 5,
                summary: "Concierge backlog threads is inside the healthy band.",
              },
            ],
          },
        }),
      });
    });

    await page.goto("/admin/ops");

    await expect(page.getByRole("heading", { name: "Pilot support dashboard" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pilot health snapshot" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Trust registry" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Verification, moderation, and concierge" })).toBeVisible();
    await expect(page.getByText("Dallas-Fort Worth")).toBeVisible();
    await expect(page.getByText("Phone verification")).toBeVisible();
    await expect(page.getByText("Concierge load")).toBeVisible();
  });
});
