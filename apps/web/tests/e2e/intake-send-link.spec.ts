import { expect, test } from "@playwright/test";

test.describe("intake send link", () => {
  test("succeeds for unauthenticated user", async ({ page }) => {
    await page.route("**/api/mock/me", (route) => route.fulfill({ status: 401, body: "" }));
    await page.route("**/api/mock/auth/start-email", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      }),
    );
    await page.route("**/api/mock/auth/request-email", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      }),
    );

    await page.goto("/intake/account");

    await page.getByLabel("Email").fill("smoke-test@example.com");
    await page.getByRole("button", { name: /send link/i }).click();

    await expect(page.getByText("We sent a magic link to your email. Open it to continue.")).toBeVisible();
  });
});
