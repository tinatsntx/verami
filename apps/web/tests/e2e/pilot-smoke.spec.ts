import { expect, test, type Route } from "@playwright/test";
import { mockAuthenticatedUser } from "./helpers/auth";

const JSON_HEADERS = { "Content-Type": "application/json" } as const;
const DEFAULT_ORIGIN = "http://127.0.0.1:5173";
const API_HOST = "https://api.verami.app";
const CORS_HEADERS = {
  ...JSON_HEADERS,
  "Access-Control-Allow-Origin": DEFAULT_ORIGIN,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
  Vary: "Origin",
} as const;

function fulfillPreflight(route: Route): boolean {
  if (route.request().method() !== "OPTIONS") {
    return false;
  }
  route.fulfill({
    status: 204,
    headers: CORS_HEADERS,
    body: "",
  });
  return true;
}

function apiPath(pathPattern: string): RegExp {
  return new RegExp(`^${API_HOST}${pathPattern}$`);
}

test.describe("Pilot intake smoke", () => {
  test("launch gate to concierge", async ({ page }) => {
    const now = new Date().toISOString();
    const userId = "user-pilot-1";
    let phoneVerified = false;
    let intakeSubmitted = false;
    await mockAuthenticatedUser(page, {
      userId,
      email: "pilot@example.com",
      backendToken: "backend-token-123",
      seedLaunchGate: false,
    });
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
      const phoneVerifiedAt = phoneVerified ? now : null;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          user: {
            id: userId,
            email: "pilot@example.com",
            emailVerifiedAt: now,
            phone: phoneVerified ? "+12125551010" : null,
            phoneVerifiedAt,
            state: intakeSubmitted ? "ACTIVE" : "VERIFIED_ONBOARDING",
            role: "USER",
            createdAt: now,
            updatedAt: now,
          },
          profile: null,
          intake: intakeSubmitted
            ? { id: "intake-1", status: "SUBMITTED", updatedAt: now }
            : null,
          features: {
            canAccessIntake: true,
            canUseMessaging: true,
            canSeeDiscovery: true,
            profileStatus: intakeSubmitted ? "ACTIVE" : "VERIFIED_ONBOARDING",
          },
          nextStep: intakeSubmitted ? "READY_TO_USE" : "COMPLETE_INTAKE",
        }),
      });
    });

    await context.route(apiPath("/v1/intake/draft(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, draft: null, updatedAt: null }),
      });
    });

    await context.route(apiPath("/v1/intake/save-draft(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, draft: {}, updatedAt: now }),
      });
    });

    await context.route(apiPath("/onboarding/intake(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({ status: 204, headers: CORS_HEADERS, body: "" });
    });

    await context.route(apiPath("/onboarding/submit(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      intakeSubmitted = true;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          intake: { id: "intake-1", status: "SUBMITTED" },
          user: {
            id: userId,
            email: "pilot@example.com",
            emailVerifiedAt: now,
            phone: "+12125551010",
            phoneVerifiedAt: now,
            state: "ACTIVE",
            role: "USER",
            createdAt: now,
            updatedAt: now,
          },
          nextStep: "READY_TO_USE",
        }),
      });
    });

    await context.route(apiPath("/api/identity/phone/start(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true }),
      });
    });

    await context.route(apiPath("/api/identity/phone/check(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      phoneVerified = true;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, phoneVerified: true }),
      });
    });

    await context.route(apiPath("/api/identity/status(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          phoneVerified,
          phoneVerifiedAt: phoneVerified ? now : null,
          selfieStatus: "approved",
          selfieReviewReason: null,
        }),
      });
    });

    await context.route(apiPath("/api/identity/selfie/session(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          token: "selfie-token",
          captureUrl: "https://example.com/verify/selfie?token=selfie-token",
        }),
      });
    });

    await context.route(apiPath("/v1/concierge/turn(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          stateToken: null,
          confidence: { overall: 0.62 },
          missingSignals: [],
          followUps: [],
          turn: {
            type: "done",
            snapshot: { valuesMap: {} },
            slate: [],
            explanations: ["Stop reason: confidence_target_met"],
          },
          requestId: "req-concierge",
        }),
      });
    });

    await context.route(apiPath("/v1/rcfa/start(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          session: {
            sessionId: "rcfa-session-1",
            form: "QUICK",
            status: "COMPLETED",
            item: null,
            totalItems: 44,
            answered: 44,
            recheckSuggested: false,
            completed: true,
          },
        }),
      });
    });

    await context.route(apiPath("/v1/rcfa/skip(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true }),
      });
    });

    await context.route(apiPath("/v1/verification/phone/start(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, result: { status: "pending" } }),
      });
    });

    await context.route(apiPath("/v1/verification/phone/check(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      phoneVerified = true;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, result: { status: "approved" } }),
      });
    });

    await context.route(apiPath("/v1/verification/phone/status(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          status: phoneVerified
            ? {
                status: "approved",
                phone: "+12125551010",
                verifiedAt: now,
              }
            : null,
        }),
      });
    });

    await page.goto("/launch-gate");
    await page.waitForResponse("**/api/auth/session");

    await page.getByRole("button", { name: "Use ZIP instead" }).click();
    await page.getByPlaceholder("ZIP code").fill("75201");
    await page.getByRole("button", { name: "Check ZIP" }).click();

    await page.waitForURL("**/intake/account");

    await page.getByRole("textbox", { name: /Phone number \+1/i }).fill("2125551010");
    await page.getByLabel("I consent to Duet sending one-time passcodes to verify this phone number.").check();
    await page.getByRole("button", { name: "Send code" }).click();

    await page.getByLabel("Enter the 6-digit code").fill("123456");
    await page.getByRole("button", { name: "Confirm code" }).click();
    await expect(page.getByRole("button", { name: "Verifying..." })).toHaveCount(0);

    const continueBasics = page.getByRole("button", { name: "Continue to Basics" });
    await expect(continueBasics).toBeEnabled();
    await continueBasics.click();

    await page.getByLabel("What should we call you?").fill("Jamie");
    await page.getByRole("button", { name: "Woman", exact: true }).click();
    await page.getByRole("button", { name: "Straight", exact: true }).click();
    await page.getByRole("button", { name: "Monogamous", exact: true }).click();
    await page.getByRole("radio", { name: "Long-term partnership" }).check();
    await page.getByRole("button", { name: "Continue to Location" }).click();

    await page.getByLabel("City or neighborhood").fill("Dallas");
    await page.getByLabel("Preferred timezone").selectOption("America/Chicago");
    await page.getByRole("button", { name: "Continue to Preferences" }).click();

    await page.locator('input[name="ageMin"]').fill("28");
    await page.locator('input[name="ageMax"]').fill("35");
    await page.getByRole("button", { name: "Continue to Deal-breakers" }).click();

    await page.getByLabel("Smoking").selectOption("no");
    await page.getByLabel("Drinking").selectOption("no");
    await page.getByLabel("Kids").selectOption("open");
    await page.getByRole("button", { name: "Continue to Media" }).click();

    await page.getByRole("button", { name: "Continue to Review & Consent" }).click();

    await page.getByLabel("I consent to Duet using this information to surface matches and share a short intro with prospects.").check();
    await page.getByLabel("I consent to optional identity checks (selfie/video) through Duet's verification partners.").check();
    await page.getByRole("button", { name: "Submit intake" }).click();

    await expect(page.getByText("Intake submitted.")).toBeVisible();
    await page.getByRole("link", { name: "Start RCFA Quick check-in" }).click();
    await expect(page.getByRole("heading", { name: "Thanks - you're done." })).toBeVisible();
    await page.getByRole("button", { name: "Continue to concierge" }).click();

    await expect(page.getByRole("heading", { name: "AI Matchmaker" })).toBeVisible();
  });
});
