import { expect, test } from "@playwright/test";
import { mockAuthenticatedUser } from "./helpers/auth";
import { CORS_HEADERS, apiPath, fulfillPreflight } from "./helpers/route";

const JSON_HEADERS = { "Content-Type": "application/json" } as const;

async function assertElementInTabOrder(locator: import("@playwright/test").Locator) {
  await expect(locator).toBeVisible();
  const handle = await locator.elementHandle();
  expect(handle).not.toBeNull();
  const isInOrder = await locator.page().evaluate((element) => {
    if (!element) return false;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") {
      return false;
    }
    const focusableSelectors =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusables = Array.from(document.querySelectorAll(focusableSelectors)).filter((node) => {
      const nodeStyle = window.getComputedStyle(node);
      const hidden = nodeStyle.display === "none" || nodeStyle.visibility === "hidden";
      const disabled = (node as HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).disabled;
      return !hidden && !disabled && node.getAttribute("aria-hidden") !== "true";
    });
    return focusables.includes(element);
  }, handle);
  expect(isInOrder, "element is not reachable via sequential tab navigation").toBe(true);
}

test.describe("Results persona explain", () => {
  test("shows matchmaker narrative and feedback controls", async ({ page }) => {
    const now = new Date().toISOString();
    const email = `insights-${Date.now()}@example.com`;
    await mockAuthenticatedUser(page, {
      userId: "insights-user",
      email,
      backendToken: "insights-backend-token",
      seedLaunchGate: true,
    });

    const matchesResponse = {
      ok: true,
      items: [
        {
          id: "candidate-42",
          score: 91,
          reasons: ["Shared love of being outdoors."],
          conflicts: ["Schedules might need coordination."],
          safeProfileSummary: {
            displayName: "Jamie",
            city: "Denver",
          },
          explanations: {
            personaNarrative:
              "I see a spark here—both of you light up when weekends involve sun and fresh air. Reach out while the energy is high!",
            personaReasons: ["Both highlighted weekend adventures", "Shared curiosity about outdoor festivals"],
            personaConflicts: ["Distances stretch beyond 20km, so coordinate meetups deliberately."],
          },
        },
      ],
      nextCursor: undefined,
    };

    const capturedFeedback: Array<{ email: string; matchId: string; action: string }> = [];

    await page.addInitScript((storedEmail) => {
      window.sessionStorage.setItem("duet:lastSubmittedEmail", storedEmail as string);
    }, email);

    await page.route(apiPath("/me(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          user: {
            id: "insights-user",
            email,
            emailVerifiedAt: now,
            intakeComplete: true,
            phone: "+12125550102",
            phoneVerifiedAt: now,
            state: "ACTIVE",
            role: "USER",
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

    await page.route("**/v1/csrf-token", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, csrfEnabled: false, csrfToken: "stub-token" }),
      });
    });

    await page.route("**/v1/rcfa/status", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          ok: true,
          latest: {
            completedAt: now,
            interpretability: "INTERPRETABLE",
          },
          session: null,
        }),
      });
    });

    await page.route("**/v1/verification/status", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          ok: true,
          phoneVerified: true,
          selfieStatus: "approved",
          verificationLevel: 2,
          nextSteps: [],
        }),
      });
    });

    await page.route("**/v1/me/god-mode", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, enabled: false, tier: "MEMBER" }),
      });
    });

    await page.route("**/v1/me/dashboard", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          ok: true,
          user: { id: "insights-user", name: "Tina", email },
          launchGate: { mode: "IN_PILOT", checkedAt: now },
          intake: { status: "submitted", lastUpdatedAt: now },
          nextBestActions: [],
          profileReadinessPercent: 92,
          relationshipProfile: {
            band: "HIGH_SIGNAL",
            overallScore: 82,
            trustScore: 90,
            outcomeScore: 78,
            explicitSignals: {
              relationshipIntent: "long term",
              valuesCount: 2,
              interestsCount: 2,
              dealbreakerCount: 1,
              politicsConsent: false,
            },
            verification: {
              phoneVerified: true,
              selfieApproved: true,
              faceCheckPassed: false,
            },
            chemistry: {
              status: "off",
              hasInsights: false,
              tagCount: 0,
            },
            rcfa: {
              status: "complete",
              interpretability: "INTERPRETABLE",
              dataQualityScore: 88,
              highlights: ["Consistent profile"],
            },
            behavior: {
              activeDays30: 10,
              chatsOpened30: 2,
              messagesSent30: 5,
              successfulDates90: 1,
              noShowOrFailedDates90: 0,
              reportsAgainst90: 0,
              outcomeScore: 78,
            },
            summaryBullets: ["High-signal profile"],
          },
          profile: {
            snapshotSummary: {
              relationshipIntent: "long term",
              ageRange: { min: 30, max: 45 },
              distanceKm: 25,
              values: ["Adventure", "Playfulness"],
              interests: ["Live music", "Weekend trips"],
              dealbreakers: ["Non-communicator"],
              politicsConsent: false,
              politics: null,
            },
            photos: [],
            photoCount: 0,
            photoLimit: 9,
          },
          verification: {
            phoneVerified: true,
            phoneVerifiedAt: now,
            selfieStatus: "approved",
            selfieReviewReason: null,
          },
          membership: {
            status: "active",
            tier: "MEMBER",
            membershipSource: "PAYPAL",
            membershipActiveUntil: null,
            paypalSubscriptionId: "sub_123",
          },
          dateStakes: {
            pendingCount: 0,
            activeCount: 0,
          },
          counts: {
            unreadMessages: 0,
            newMatches: 0,
          },
          messages: {
            concierge: null,
            matches: [],
          },
          operatingMetrics: {
            personal: {
              userId: "insights-user",
              activeDays30: 10,
              chatsOpened30: 2,
              messagesSent30: 5,
              successfulDates90: 1,
              noShowOrFailedDates90: 0,
              reportsAgainst90: 0,
              outcomeScore: 78,
            },
            system: {
              windowDays: 30,
              verifiedActiveUsers: 10,
              chatsOpened: 5,
              matchesWithFirstMessage: 4,
              successfulDates: 2,
              positiveFeedbackCount: 3,
              hardNoFeedbackCount: 1,
              successfulDatesPer100VerifiedActiveUsers: 20,
            },
          },
          matchDrop: null,
        }),
      });
    });

    await page.route("**/v1/matches**", (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("email")).toBe(email);
      route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(matchesResponse) });
    });

    await page.route("**/v1/feedback", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}");
      capturedFeedback.push(body);
      await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ ok: true }) });
    });

    await page.goto("/");
    await page.goto("/results");
    await page.waitForURL("**/dashboard/matches");

    await expect(page.getByRole("heading", { name: "Your matches" })).toBeVisible();
    await expect(
      page.getByText(
        "I see a spark here—both of you light up when weekends involve sun and fresh air. Reach out while the energy is high!",
      ),
    ).toBeVisible();

    await expect(page.getByRole("heading", { name: "Why this match" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Potential friction" })).toBeVisible();

    const moreButton = page.getByRole("button", { name: "More like this" });
    const lessButton = page.getByRole("button", { name: "Less like this" });
    const hardNoButton = page.getByRole("button", { name: "Hard no" });

    await assertElementInTabOrder(moreButton);
    await assertElementInTabOrder(lessButton);
    await assertElementInTabOrder(hardNoButton);

    await moreButton.click();

    await expect(page.getByText("Thanks for sharing that. We'll tune future matches.")).toBeVisible();

    expect(capturedFeedback).toHaveLength(1);
    expect(capturedFeedback[0]).toMatchObject({ email, matchId: "candidate-42", action: "more_like_this" });
  });
});
