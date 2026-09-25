import { expect, test } from "@playwright/test";
import { CORS_HEADERS, apiPath, fulfillPreflight } from "./helpers/route";
import { mockAuthenticatedUser } from "./helpers/auth";

test.describe("Pilot intake smoke", () => {
  test("launch gate to chemistry", async ({ page }) => {
    const now = new Date().toISOString();
    const userId = "user-pilot-1";
    let phoneVerified = false;
    let intakeSubmitted = false;
    let savedDraft: Record<string, unknown> | null = null;
    let savedStep = "account";
    let releaseDraft: () => void = () => undefined;
    const draftReady = new Promise<void>((resolve) => { releaseDraft = resolve; });
    await mockAuthenticatedUser(page, {
      userId,
      email: "pilot@example.com",
      backendToken: "backend-token-123",
      seedLaunchGate: true,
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
            : savedDraft ? { id: "intake-1", status: "DRAFT", currentStep: savedStep, updatedAt: now } : null,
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

    await context.route(apiPath("/v1/intake/draft(?:\\?.*)?"), async (route) => {
      if (fulfillPreflight(route)) return;
      await draftReady;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, draft: savedDraft, currentStep: savedStep, updatedAt: now }),
      });
    });

    await context.route(apiPath("/v1/intake/status(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          progressPercent: intakeSubmitted ? 100 : 10,
          nextStepPath: intakeSubmitted ? "/dashboard" : "/intake/account",
          isComplete: intakeSubmitted,
        }),
      });
    });

    await context.route(apiPath("/v1/intake/save-draft(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      const payload = route.request().postDataJSON();
      savedDraft = payload.draft;
      savedStep = payload.currentStep;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, draft: {}, updatedAt: now }),
      });
    });

    await context.route(apiPath("/v1/intake/submit(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      intakeSubmitted = true;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          intake: { id: "intake-1", status: "SUBMITTED", updatedAt: now },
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

    await context.route(apiPath("/v1/me/chemistry(?:\\?.*)?"), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          chemistry: {
            enabled: false,
            v2Enabled: false,
            status: "off",
            updatedAt: null,
            photoCount: 0,
            maxPhotos: 0,
            consentAt: null,
            hasInsights: false,
            consentVersion: null,
            modules: {
              visualAttraction: true,
              styleTrendFit: true,
              premiumPolishCues: true,
              bodyPresentation: false,
            },
            selectedPhotoIds: [],
            bodyConsentAt: null,
            availablePhotos: [],
            insightsVersion: null,
            scan: {
              status: "off",
              createdAt: null,
              expiresAt: null,
              uploadedCount: 0,
              mobileDeepLink: null,
              mobileWebLink: null,
              sessionTtlMinutes: 15,
            },
          },
        }),
      });
    });

    await page.goto("/launch-gate");
    await page.waitForResponse("**/api/auth/session");
    await expect(page.getByRole("heading", { name: "You’re in the Texas beta." })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
    const draftRequest = page.waitForRequest(apiPath("/v1/intake/draft(?:\\?.*)?"));
    await page.goto("/intake/account");
    await expect(page.getByRole("heading", { name: "Verify your contact info" })).toBeVisible();
    await draftRequest;
    const phoneInput = page.getByRole("textbox", { name: /Phone number/i });
    await expect(phoneInput).toBeDisabled();
    releaseDraft();
    await expect(phoneInput).toBeEnabled();

    await phoneInput.fill("2125551010");
    await page.getByLabel("I consent to Verami sending one-time passcodes to verify this phone number.").check();
    await page.getByRole("button", { name: "Send code" }).click();

    await page.getByLabel("Enter the 6-digit code").fill("123456");
    await page.getByRole("button", { name: "Confirm code" }).click();
    await expect(page.getByRole("button", { name: "Verifying..." })).toHaveCount(0);

    const continueBasics = page.getByRole("button", { name: "Save and continue" });
    await expect(continueBasics).toBeEnabled();
    await continueBasics.click();

    await page.getByLabel("What should we call you?").fill("Jamie");
    // Reproduce the mobile dead end: the expanded journey must return to the
    // existing form, keeping in-progress answers and keyboard focus intact.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText('Your progress & what comes next', { exact: true }).click();
    await page.getByText('View all 6 stages', { exact: true }).click();
    const profileStage = page.getByRole('link', { name: /Build your profile/ });
    await expect(page.getByRole('link', { name: /Verify trust basics/ })).not.toContainText(
      'Ready',
    );
    await profileStage.click();
    await expect(page).toHaveURL(/\/intake\/basics#intake-form$/);
    await expect(page.getByRole('main', { name: 'Current profile step' })).toBeFocused();
    await expect(page.getByLabel('What should we call you?')).toHaveValue('Jamie');
    await page.getByRole('link', { name: 'Continue filling out your profile' }).click();
    await expect(page.getByRole('main', { name: 'Current profile step' })).toBeFocused();
    await page.getByText('Your progress & what comes next', { exact: true }).click();
    await page.getByLabel("Date of birth").fill("02 / 14 / 1989");
    await page.getByRole("button", { name: "Woman", exact: true }).click();
    await page.getByRole("button", { name: "Straight", exact: true }).click();
    await page.getByRole("button", { name: "Monogamous", exact: true }).click();
    await page.getByRole("radio", { name: "Long-term partnership" }).check();
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByLabel("City or neighborhood").fill("Austin");
    await page.getByLabel("Postal or ZIP code").fill("78701");
    await page.getByLabel("Preferred timezone").selectOption("America/Chicago");
    await page.getByRole("button", { name: "Save and continue" }).click();

    await page.locator('input[name="ageMin"]').fill("28");
    await page.locator('input[name="ageMax"]').fill("35");
    await page.getByRole("button", { name: "Save and continue" }).click();

    await page.getByLabel("Smoking").selectOption("no");
    await page.getByLabel("Drinking").selectOption("no");
    await page.getByLabel("Kids").selectOption("open");
    await page.getByRole("button", { name: "Continue to Photos & trust" }).click();

    await expect(page).toHaveURL(/\/intake\/media$/);
    expect(savedStep).toBe("media");
    // A fresh sign-in entry must restore the durable step and saved answers.
    await page.goto("/login");
    await expect(page).toHaveURL(/\/intake\/media$/);
    await page.getByText('Your progress & what comes next', { exact: true }).click();
    await page.getByRole('link', { name: 'Open Boundaries', exact: true }).click();
    await expect(page.getByLabel('Kids')).toHaveValue('open');
    await page.getByRole('link', { name: 'Open Photos & trust', exact: true }).click();
    await expect(page).toHaveURL(/\/intake\/media$/);
    expect(savedStep).toBe("media");
    await page.screenshot({ path: "output/playwright/profile-photo-resume-mobile.png", fullPage: true });

    await page.getByRole("button", { name: "Save and continue" }).click();

    await page.getByLabel("I consent to Verami using this information to surface matches and share a short intro with prospects.").check();
    await page.getByLabel("I consent to phone verification and, when member photo review is enabled, baseline selfie review. Any live Face Check is separate and follows the requirement shown for matching or messaging.").check();
    await page.getByRole("button", { name: "Finish profile setup" }).click();

    await expect(page.getByText("Intake submitted.")).toBeVisible();
    await page.getByRole("link", { name: "Start RCFA Quick check-in" }).click();
    await expect(page.getByRole("heading", { name: "Thanks - you're done." })).toBeVisible();
    await page.getByRole("button", { name: "Continue to Chemistry" }).click();

    await expect(page.getByRole("heading", { name: "Chemistry" })).toBeVisible();
  });
});
