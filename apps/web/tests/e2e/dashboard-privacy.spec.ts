import { expect, test } from "@playwright/test";

import { mockAuthenticatedUser } from "./helpers/auth";
import { CORS_HEADERS, apiPath, fulfillPreflight } from "./helpers/route";

test.describe("Dashboard privacy flows", () => {
  test("requests an export and schedules account deletion", async ({ page }) => {
    const now = new Date().toISOString();
    let exportRequested = false;
    let deletionRequested = false;

    await mockAuthenticatedUser(page, {
      userId: "privacy-user-1",
      email: "privacy@example.com",
      backendToken: "privacy-backend-token",
      seedLaunchGate: true,
    });

    const context = page.context();

    await context.route(apiPath("/me(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          user: {
            id: "privacy-user-1",
            email: "privacy@example.com",
            emailVerifiedAt: now,
            phone: "+12125550101",
            phoneVerifiedAt: now,
            state: "ACTIVE",
            role: "USER",
            intakeComplete: true,
            createdAt: now,
            updatedAt: now,
          },
          profile: null,
          intake: {
            id: "intake-1",
            status: "SUBMITTED",
            updatedAt: now,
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

    await context.route(apiPath("/v1/account/deletion-requests/current(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          data: deletionRequested
            ? {
                status: "pending",
                phase: "scheduled",
                requestId: "del-1",
                force: false,
                requestedAt: now,
                executableAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
                gracePeriodHours: 720,
                accountStatus: "active",
                holdActive: false,
                billingStatus: "paid",
              }
            : {
                status: "none",
                phase: "none",
                force: false,
                gracePeriodHours: 720,
                accountStatus: "active",
                holdActive: false,
                billingStatus: "paid",
              },
        }),
      });
    });

    await context.route(apiPath("/v1/account/deletion-export(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      if (route.request().method() === "POST") {
        exportRequested = true;
        route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            data: {
              jobId: "export-1",
              status: "ready",
              downloadToken: "download-1",
              expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            },
          }),
        });
        return;
      }
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          data: exportRequested
            ? {
                jobId: "export-1",
                status: "ready",
                downloadToken: "download-1",
                expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
              }
            : null,
        }),
      });
    });

    await context.route(apiPath("/v1/account/deletion-requests/reauth(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          data: {
            timestamp: 1234567890,
            signature: "signed-proof",
          },
        }),
      });
    });

    await context.route(apiPath("/v1/account/deletion-requests(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      deletionRequested = true;
      route.fulfill({
        status: 202,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          data: {
            status: "pending",
            phase: "scheduled",
            requestId: "del-1",
            force: false,
            requestedAt: now,
            executableAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            gracePeriodHours: 720,
            accountStatus: "active",
            holdActive: false,
            billingStatus: "paid",
          },
        }),
      });
    });

    await page.goto("/dashboard/privacy");

    await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
    await expect(page.getByText("Manage data export and account deletion requests from one place.")).toBeVisible();

    await page.getByRole("button", { name: "Request export" }).click();
    await expect(page.getByText("Data export requested. Refresh this page if status does not update.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download JSON export" })).toBeVisible();

    await page.getByLabel("Type DELETE to confirm").fill("DELETE");
    await page.getByRole("button", { name: "Request deletion" }).click();
    await expect(page.getByText("Deletion request submitted.")).toBeVisible();
    await expect(page.getByText(/Deletion requested and scheduled/i)).toBeVisible();
  });
});
