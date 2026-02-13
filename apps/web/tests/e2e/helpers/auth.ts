import type { Page } from "@playwright/test";

const JSON_HEADERS = { "Content-Type": "application/json" } as const;

type MockAuthOptions = {
  userId?: string;
  email?: string;
  backendToken?: string;
  seedLaunchGate?: boolean;
};

export async function mockAuthenticatedUser(page: Page, options: MockAuthOptions = {}) {
  const context = page.context();
  const userId = options.userId ?? "e2e-user";
  const email = options.email ?? "e2e@example.com";
  const backendToken = options.backendToken ?? "e2e-backend-token";
  const seedLaunchGate = options.seedLaunchGate ?? true;

  if (seedLaunchGate) {
    await page.addInitScript(({ storedUserId }) => {
      window.localStorage.setItem(
        "verami:launch-gate",
        JSON.stringify({
          mode: "IN_PILOT",
          allowed: true,
          checkedAt: Date.now(),
          userId: storedUserId,
          inviteRequired: false,
        }),
      );
    }, { storedUserId: userId });
  }

  await context.route("**/api/auth/session**", (route) => {
    route.fulfill({
      status: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        user: { id: userId, email },
        backendToken,
      }),
    });
  });

  await context.route("**/v1/launch/status**", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          regionKey: "dfw",
          name: "Dallas-Fort Worth",
          mode: "PUBLIC",
          inviteRequired: false,
          radiusMiles: 40,
        }),
      });
      return;
    }

    route.fulfill({
      status: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        allowed: true,
        mode: "IN_PILOT",
        reason: "IN_PILOT",
        needsWaitlist: false,
        inviteAccepted: false,
        riskFlags: [],
        reasonCodes: ["GPS_IN_PILOT"],
        recommendedNextStep: "CONTINUE",
        pilotRegionName: "Dallas-Fort Worth",
      }),
    });
  });
}
