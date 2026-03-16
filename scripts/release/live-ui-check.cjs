#!/usr/bin/env node

const { chromium } = require("playwright");

const DEFAULT_WEB_URL = "https://verami-intake-web-node.onrender.com";
const DEFAULT_ZIP = "75201";
const DEFAULT_TIMEOUT_MS = 20_000;

const webBaseUrl = (process.env.VERAMI_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/+$/, "");
const zipCode = process.env.VERAMI_PILOT_ZIP ?? DEFAULT_ZIP;
const timeoutMs = Number.parseInt(process.env.LIVE_UI_TIMEOUT_MS ?? String(DEFAULT_TIMEOUT_MS), 10);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(timeoutMs);

  try {
    await page.goto(`${webBaseUrl}/launch-gate`, { waitUntil: "networkidle" });
    await Promise.race([
      page.getByRole("heading", { name: /you.?re in/i }).waitFor(),
      page.getByRole("heading", { name: /confirm your area/i }).waitFor(),
    ]);

    const betaHeading = page.getByRole("heading", { name: /you.?re in/i });
    const confirmAreaHeading = page.getByRole("heading", { name: /confirm your area/i });
    const betaVisible = await betaHeading.isVisible().catch(() => false);
    const confirmAreaVisible = await confirmAreaHeading.isVisible().catch(() => false);

    let finalUrl = page.url();
    let googleVisible = false;
    let emailVisible = false;
    let betaCtasVisible = false;

    if (betaVisible) {
      const createAccountButton = page.getByRole("button", { name: /create account/i });
      const loginButton = page.getByRole("button", { name: /log in instead/i });
      const createAccountVisible = await createAccountButton.isVisible().catch(() => false);
      const loginVisible = await loginButton.isVisible().catch(() => false);
      betaCtasVisible = createAccountVisible && loginVisible;
      assert(
        betaCtasVisible,
        "[live-ui] Expected both create-account and login CTAs to be visible on the beta launch gate.",
      );
    } else if (confirmAreaVisible) {
      await page.getByRole("button", { name: /use zip instead/i }).click();

      const zipInput = page.getByRole("textbox", { name: /zip code/i });
      await zipInput.fill(zipCode);

      await Promise.all([
        page.waitForURL(/\/login(\?|$)/),
        page.getByRole("button", { name: /check zip/i }).click(),
      ]);

      await page.getByRole("heading", { name: /log into your account/i }).waitFor();

      const googleButton = page.getByRole("button", { name: /continue with google/i });
      const emailButton = page.getByRole("button", { name: /send magic link/i });

      googleVisible = await googleButton.isVisible().catch(() => false);
      emailVisible = await emailButton.isVisible().catch(() => false);

      assert(
        googleVisible || emailVisible,
        "[live-ui] Expected at least one login provider CTA to be visible on /login.",
      );
      finalUrl = page.url();
    } else {
      throw new Error("[live-ui] Launch gate did not reach a recognized ready state.");
    }

    console.log("[live-ui] PASS");
    console.log(` - launch gate URL: ${webBaseUrl}/launch-gate`);
    console.log(` - pilot zip: ${zipCode}`);
    console.log(` - final URL: ${finalUrl}`);
    console.log(` - beta state visible: ${betaVisible}`);
    console.log(` - confirm-area state visible: ${confirmAreaVisible}`);
    console.log(` - beta CTAs visible: ${betaCtasVisible}`);
    console.log(` - providers visible: google=${googleVisible}, email=${emailVisible}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error("[live-ui] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
