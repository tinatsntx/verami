import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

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
    const email = `nophantom-${Date.now()}@example.com`;
    const sanitizedSubmission = {
      account: { email, phone: "", otpConsent: true },
      basics: {
        displayName: "Casey",
        birthdate: "1989-02-14",
        pronouns: "",
        relationshipIntent: "long_term",
      },
      location: {
        city: "Austin",
        coordinates: { latitude: 30.2672, longitude: -97.7431 },
        willingToTravelKm: 25,
        availability: { timezone: "America/Chicago" },
      },
      preferences: {
        ageMin: 30,
        ageMax: 40,
        values: ["Curiosity"],
        // interests intentionally omitted to verify "no phantom data"
      },
      dealbreakers: {
        mustNot: [],
        lifestyle: {
          smoking: "no",
          drinking: "no",
          wantsKids: "open",
        },
        safety: [],
      },
      media: {
        photos: [],
        selfieVerified: false,
      },
      review: {
        matchmakingConsent: true,
        verificationConsent: true,
        notesForMatchmaker: "",
      },
    } as const;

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

    await page.route("**/v1/intake/draft?*", (route) => {
      route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ ok: true, draft: null, updatedAt: null }) });
    });

    await page.route("**/v1/intake/save-draft", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, draft: {}, updatedAt: new Date().toISOString() }),
      });
    });

    await page.route("**/v1/intake/submit", async (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, submittedAt: new Date().toISOString(), submission: sanitizedSubmission }),
      });
    });

    await page.route("**/v1/matches**", (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("email")).toBe(email);
      route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(matchesResponse) });
    });

    await page.goto("/intake/account");

    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Email address").blur();
    await page
      .getByLabel("I consent to Duet sending one-time passcodes to verify this contact information.")
      .check();
    await page.getByRole("button", { name: /Continue to Basics/i }).click();

    await page.getByLabel("What should we call you?").fill("Casey");
    await page.getByRole("radio", { name: "Long-term partnership" }).check();
    await page.getByRole("button", { name: /Continue to Location/i }).click();

    await page.getByLabel("City or neighborhood").fill("Austin");
    await page.getByLabel("Preferred timezone").selectOption("America/Chicago");
    await page.getByRole("button", { name: /Continue to Preferences/i }).click();

    // Preferences step: leave optional interests empty on purpose
    await page.getByRole("button", { name: /Continue to Deal-breakers/i }).click();

    await page.getByLabel("Smoking").selectOption("no");
    await page.getByLabel("Drinking").selectOption("no");
    await page.getByLabel("Kids").selectOption("open");
    await page.getByRole("button", { name: /Continue to Media/i }).click();

    await page.getByRole("button", { name: /Continue to Review/i }).click();

    const submitButton = page.getByRole("button", { name: /Submit intake/i });
    await page
      .getByLabel("I consent to Duet using this information to surface matches and share a short intro with prospects.")
      .check();
    await page
      .getByLabel("I consent to optional identity checks (selfie/video) through Duet's verification partners.")
      .check();

    await assertElementInTabOrder(submitButton);

    await submitButton.click();
    await expect(page.getByRole("status")).toContainText("Intake submitted");

    await page.goto("/results");

    await expect(page.getByRole("heading", { name: "Your matches" })).toBeVisible();
    const accordionButton = page.getByRole("button", { name: /Why this match/i });
    const loadMoreButton = page.getByRole("button", { name: /Load more matches/i });

    await assertElementInTabOrder(accordionButton);
    await accordionButton.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("heading", { name: "Reasons" })).toBeVisible();

    await assertElementInTabOrder(loadMoreButton);

    const accessibilityScanResults = await new AxeBuilder({ page }).analyze();
    const seriousViolations = accessibilityScanResults.violations.filter((violation) =>
      violation.impact === "serious" || violation.impact === "critical",
    );
    expect(seriousViolations, "axe should not report serious accessibility issues").toEqual([]);
  });
});
