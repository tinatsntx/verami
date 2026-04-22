import AxeBuilder from "@axe-core/playwright";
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
    const focusables = Array.from(document.querySelectorAll(focusableSelectors))
      .filter((node) => {
        const nodeStyle = window.getComputedStyle(node);
        const hidden = nodeStyle.display === "none" || nodeStyle.visibility === "hidden";
        const disabled = (node as HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).disabled;
        return !hidden && !disabled && node.getAttribute("aria-hidden") !== "true";
      })
      .map((node) => node);
    return focusables.includes(element);
  }, handle);
  expect(isInOrder, "element is not reachable via sequential tab navigation").toBe(true);
}

test.describe("Intake wizard", () => {
  test("submitting with optional interests omitted keeps UI accessible", async ({ page }) => {
    const now = new Date().toISOString();
    const email = `nophantom-${Date.now()}@example.com`;
    await mockAuthenticatedUser(page, {
      userId: "nophantom-user",
      email,
      backendToken: "nophantom-backend-token",
      seedLaunchGate: true,
    });
    await page.addInitScript((storedEmail) => {
      window.sessionStorage.setItem("duet:lastSubmittedEmail", storedEmail as string);
    }, email);
    const matchesResponse = {
      ok: true,
      nextCursor: "cursor-2",
      items: [
        {
          id: "candidate-1",
          score: 64,
          reasons: ["Jordan is based in Austin."],
          conflicts: ["No major conflicts identified from stored fields."],
          safeProfileSummary: {
            displayName: "Jordan",
            city: "Austin",
          },
        },
      ],
    };

    const sessionResponse = {
      user: {
        id: "nophantom-user",
        email,
        emailVerifiedAt: now,
        intakeComplete: true,
        phone: null,
        phoneVerifiedAt: null,
        state: "ACTIVE",
        role: "USER",
        createdAt: now,
        updatedAt: now,
      },
      profile: null,
      intake: {
        id: "intake-1",
        status: "SUBMITTED" as const,
        updatedAt: now,
      },
      features: {
        canAccessIntake: true,
        canUseMessaging: true,
        canSeeDiscovery: true,
        profileStatus: "ACTIVE" as const,
      },
      nextStep: "READY_TO_USE" as const,
    };

    await page.route("**/v1/csrf-token", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, csrfEnabled: false, csrfToken: "stub-token" }),
      });
    });

    await page.route(apiPath("/me(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({ status: 200, headers: CORS_HEADERS, body: JSON.stringify(sessionResponse) });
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
          user: { id: "nophantom-user", name: "Casey", email },
          launchGate: { mode: "IN_PILOT", checkedAt: now },
          intake: { status: "submitted", lastUpdatedAt: now },
          nextBestActions: [],
          profileReadinessPercent: 85,
          relationshipProfile: {
            band: "GROWING",
            overallScore: 72,
            trustScore: 80,
            outcomeScore: 65,
            explicitSignals: {
              relationshipIntent: "long term",
              valuesCount: 1,
              interestsCount: 0,
              dealbreakerCount: 0,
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
              dataQualityScore: 87,
              highlights: ["Signal is interpretable"],
            },
            behavior: {
              activeDays30: 0,
              chatsOpened30: 0,
              messagesSent30: 0,
              successfulDates90: 0,
              noShowOrFailedDates90: 0,
              reportsAgainst90: 0,
              outcomeScore: 65,
            },
            summaryBullets: ["Ready for first matches"],
          },
          profile: {
            snapshotSummary: {
              relationshipIntent: "long term",
              ageRange: { min: 30, max: 40 },
              distanceKm: 25,
              values: ["Curiosity"],
              interests: [],
              dealbreakers: [],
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
          dateStakes: { pendingCount: 0, activeCount: 0 },
          counts: { unreadMessages: 0, newMatches: 0 },
          messages: { concierge: null, matches: [] },
          operatingMetrics: {
            personal: {
              userId: "nophantom-user",
              activeDays30: 0,
              chatsOpened30: 0,
              messagesSent30: 0,
              successfulDates90: 0,
              noShowOrFailedDates90: 0,
              reportsAgainst90: 0,
              outcomeScore: 65,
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

    await page.goto("/");
    await page.goto("/results");
    await page.waitForURL("**/dashboard/matches");

    await expect(page.getByRole("heading", { name: "Your matches" })).toBeVisible();
    const accordionButton = page.getByRole("button", { name: /Why this match/i });
    const loadMoreButton = page.getByRole("button", { name: /Load more matches/i });

    await assertElementInTabOrder(accordionButton);
    await accordionButton.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("heading", { name: "Reasons" })).toBeVisible();

    await assertElementInTabOrder(loadMoreButton);

    const accessibilityScanResults = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
    const seriousViolations = accessibilityScanResults.violations.filter((violation) =>
      violation.impact === "serious" || violation.impact === "critical",
    );
    expect(seriousViolations, "axe should not report serious accessibility issues").toEqual([]);
  });
});
