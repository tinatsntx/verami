import { expect, test } from "@playwright/test";
import { CORS_HEADERS, apiPath, fulfillPreflight } from "./helpers/route";
import { mockAuthenticatedUser } from "./helpers/auth";

test.describe("Concierge turn flow", () => {
  test("starts via Turn API and advances on skip", async ({ page }) => {
    const calls: Array<{ event: { type: string } }> = [];
    await mockAuthenticatedUser(page, { userId: "test-user", email: "test@example.com" });
    const context = page.context();

    await context.route(apiPath("/v1/csrf-token(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, csrfEnabled: false, csrfToken: "stub-token" }),
      });
    });

    await context.route(apiPath("/me(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          user: {
            id: "test-user",
            email: "test@example.com",
            emailVerifiedAt: new Date().toISOString(),
            phone: null,
            phoneVerifiedAt: null,
            state: "ACTIVE",
            role: "USER",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          profile: null,
          intake: null,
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

    await context.route(apiPath("/v1/concierge/turn(?:\\?.*)?"), async (route) => {
      if (fulfillPreflight(route)) return;

      const body = JSON.parse(route.request().postData() ?? "{}");
      calls.push(body);

      if (body.event?.type === "start") {
        route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            stateToken: "token-1",
            confidence: { overall: 0.28 },
            missingSignals: ["Distance range", "Relationship intent"],
            followUps: [
              { id: "dealbreaker_distance", text: "How far are you open to travel?", kind: "single" },
            ],
            turn: {
              type: "question",
              question: {
                id: "dealbreaker_distance",
                kind: "single",
                text: "How far are you open to travel?",
                choices: ["<=5 km", "<=15 km", "<=25 km"],
                optional: true,
              },
            },
            requestId: "req-start",
          }),
        });
        return;
      }

      if (body.event?.type === "skip") {
        route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            stateToken: "token-2",
            confidence: { overall: 0.35 },
            missingSignals: ["Relationship intent"],
            followUps: [
              { id: "intent_level", text: "What's your relationship goal right now?", kind: "single" },
            ],
            turn: {
              type: "question",
              question: {
                id: "intent_level",
                kind: "single",
                text: "What's your relationship goal right now?",
                choices: ["Long-term partner", "Open to see", "Casual"],
              },
            },
            requestId: "req-skip",
          }),
        });
        return;
      }

      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          stateToken: null,
          confidence: { overall: 0.64 },
          missingSignals: [],
          followUps: [],
          turn: {
            type: "done",
            snapshot: {
              valuesMap: {
                intent: "long_term",
                distance_km: 25,
                age_range: { min: 28, max: 35 },
              },
            },
            slate: [
              {
                id: "candidate-1",
                displayName: "Jamie",
                summary: "Dallas-based and values aligned.",
              },
            ],
            explanations: ["Stop reason: confidence_target_met"],
          },
          requestId: "req-answer",
        }),
      });
    });

    await page.goto("/concierge");

    await expect(page.getByRole("heading", { name: "Verami Concierge" })).toBeVisible();
    await expect(page.locator("p", { hasText: "How far are you open to travel?" }).first()).toBeVisible();
    await expect(page.getByText("28%")).toBeVisible();
    await expect(page.getByText(/scroll up/i)).toHaveCount(0);

    await page.getByRole("button", { name: /Skip this question/i }).click();

    await expect(page.locator("p", { hasText: "What's your relationship goal right now?" }).first()).toBeVisible();

    await page.getByRole("button", { name: "Long-term partner" }).click();

    await expect(page.getByText("64%")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your curation summary is ready" })).toBeVisible();

    expect(calls[0]?.event?.type).toBe("start");
    expect(calls[1]?.event?.type).toBe("skip");
  });
});
