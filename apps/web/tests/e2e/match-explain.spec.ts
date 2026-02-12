import { expect, test } from "@playwright/test";
import { mockAuthenticatedUser } from "./helpers/auth";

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
    const email = `insights-${Date.now()}@example.com`;
    await mockAuthenticatedUser(page);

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

    await page.route("**/v1/csrf-token", (route) => {
      route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ ok: true, csrfEnabled: false, csrfToken: "stub-token" }),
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
