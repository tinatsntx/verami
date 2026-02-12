import { expect, test } from "@playwright/test";
import { mockAuthenticatedUser } from "./helpers/auth";

const JSON_HEADERS = { "Content-Type": "application/json" } as const;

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

    await page.route("**/v1/csrf-token", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, csrfEnabled: false, csrfToken: "stub-token" }),
      });
    });

    await page.route("**/me", (route) => {
      const phoneVerifiedAt = phoneVerified ? now : null;
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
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

    await page.route("**/v1/intake/draft?*", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, draft: null, updatedAt: null }),
      });
    });

    await page.route("**/v1/intake/save-draft", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, draft: {}, updatedAt: now }),
      });
    });

    await page.route("**/onboarding/intake", (route) => {
      route.fulfill({ status: 204, headers: JSON_HEADERS, body: "" });
    });

    await page.route("**/onboarding/submit", (route) => {
      intakeSubmitted = true;
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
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

    await page.route("**/api/identity/phone/start", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true }),
      });
    });

    await page.route("**/api/identity/phone/check", (route) => {
      phoneVerified = true;
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, phoneVerified: true }),
      });
    });

    await page.route("**/api/identity/status?*", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          phoneVerified,
          phoneVerifiedAt: phoneVerified ? now : null,
          selfieStatus: "approved",
          selfieReviewReason: null,
        }),
      });
    });

    await page.route("**/api/identity/selfie/session", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          ok: true,
          token: "selfie-token",
          captureUrl: "https://example.com/verify/selfie?token=selfie-token",
        }),
      });
    });

    await page.route("**/v1/concierge/turn", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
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

    await page.route("**/v1/rcfa/start**", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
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

    await page.route("**/v1/rcfa/skip**", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true }),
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
