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
      page.getByRole("heading", { name: /you.?re in the dallas/i }).waitFor(),
      page.getByRole("heading", { name: /precise location to confirm dallas access/i }).waitFor(),
    ]);

    const betaHeading = page.getByRole("heading", { name: /you.?re in the dallas/i });
    const preciseLocationHeading = page.getByRole("heading", { name: /precise location to confirm dallas access/i });
    const betaVisible = await betaHeading.isVisible().catch(() => false);
    const preciseLocationVisible = await preciseLocationHeading.isVisible().catch(() => false);

    let finalUrl = page.url();
    let googleVisible = false;
    let emailVisible = false;
    let createAccountVisible = false;
    let zipFallbackVisible = false;

    if (betaVisible) {
      createAccountVisible = await page
        .getByRole("button", { name: /create account & start intake/i })
        .isVisible()
        .catch(() => false);
      assert(createAccountVisible, "[live-ui] Expected the launch gate continue CTA to be visible.");
    } else if (preciseLocationVisible) {
      const zipInput = page.getByRole("textbox", { name: /re-check with zip/i });
      zipFallbackVisible = await zipInput.isVisible().catch(() => false);
      if (zipFallbackVisible) {
        await zipInput.fill(zipCode);
        await page.getByRole("button", { name: /check zip/i }).click();
        await page.waitForTimeout(1500);
        createAccountVisible = await page
          .getByRole("button", { name: /create account & start intake/i })
          .isVisible()
          .catch(() => false);
      }
    } else {
      throw new Error("[live-ui] Launch gate did not reach a recognized ready state.");
    }

    await Promise.all([
      page.waitForURL(/\/login(\?|$)/),
      page.getByRole("button", { name: /log in to existing account/i }).click(),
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

    console.log("[live-ui] PASS");
    console.log(` - launch gate URL: ${webBaseUrl}/launch-gate`);
    console.log(` - pilot zip: ${zipCode}`);
    console.log(` - final URL: ${finalUrl}`);
    console.log(` - beta state visible: ${betaVisible}`);
    console.log(` - precise-location state visible: ${preciseLocationVisible}`);
    console.log(` - eligible CTA visible: ${createAccountVisible}`);
    console.log(` - zip fallback visible: ${zipFallbackVisible}`);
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
