#!/usr/bin/env node

const { chromium } = require("playwright");

const DEFAULT_WEB_URL = "https://verami-intake-web-node.onrender.com";
const DEFAULT_ZIP = "77002";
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
    const eligibleHeading = page.getByRole("heading", { name: /texas.*beta|you.?re in|ready to start/i });
    const needsGeoHeading = page.getByRole("heading", { name: /precise location.*texas access|precise location|re-check with zip/i });
    const ineligibleHeading = page.getByRole("heading", { name: /not live in your area yet|outside texas|couldn.?t open access here yet/i });
    const loginCta = page.getByRole("button", { name: /log in to existing account|log in instead/i });
    const zipFallbackInput = page.getByRole("textbox", { name: /re-check with zip/i });
    const zipFallbackButton = page.getByRole("button", { name: /check zip/i });

    await Promise.race([
      eligibleHeading.waitFor(),
      needsGeoHeading.waitFor(),
      ineligibleHeading.waitFor(),
    ]);

    let readyState = "unknown";
    let zipFallbackUsed = false;
    let finalUrl = page.url();
    let googleVisible = false;
    let emailVisible = false;
    let createAccountVisible = false;
    let zipFallbackVisible = false;

    const eligibleVisible = await eligibleHeading.isVisible().catch(() => false);
    const needsGeoVisible = await needsGeoHeading.isVisible().catch(() => false);
    const ineligibleVisible = await ineligibleHeading.isVisible().catch(() => false);

    if (eligibleVisible) {
      readyState = "eligible";
      createAccountVisible = await page
        .getByRole("button", { name: /create account & start intake/i })
        .isVisible()
        .catch(() => false);
    } else if (needsGeoVisible) {
      readyState = "needs_geo";
      zipFallbackUsed = true;
      zipFallbackVisible = true;

      assert(
        await zipFallbackInput.isVisible().catch(() => false),
        "[live-ui] Expected ZIP fallback input to be visible in the needs-geo state.",
      );
      assert(
        await zipFallbackButton.isVisible().catch(() => false),
        "[live-ui] Expected ZIP fallback submit button to be visible in the needs-geo state.",
      );

      await zipFallbackInput.fill(zipCode);
      await zipFallbackButton.click();
      await page.waitForLoadState("networkidle");
      createAccountVisible = await page
        .getByRole("button", { name: /create account & start intake/i })
        .isVisible()
        .catch(() => false);
    } else if (ineligibleVisible) {
      throw new Error("[live-ui] Launch gate stayed in the outside-Texas state before ZIP fallback.");
    } else {
      throw new Error("[live-ui] Launch gate did not reach a recognized ready state.");
    }

    const loginVisible = await loginCta.isVisible().catch(() => false);
    assert(loginVisible, "[live-ui] Expected a login CTA to be visible on the launch gate.");

    await Promise.all([
      page.waitForURL(/\/login(\?|$)/),
      loginCta.click(),
    ]);

    const googleButton = page.getByRole("button", { name: /continue with google/i });
    const emailButton = page.getByRole("button", { name: /send magic link/i });
    const authHeading = page.getByRole("heading", { name: /log into your account/i });

    await authHeading.waitFor();
    await Promise.race([
      googleButton.waitFor(),
      emailButton.waitFor(),
    ]);

    googleVisible = await googleButton.isVisible().catch(() => false);
    emailVisible = await emailButton.isVisible().catch(() => false);
    assert(
      googleVisible || emailVisible,
      "[live-ui] Expected at least one login provider CTA to be visible on /login.",
    );
    finalUrl = page.url();

    console.log("[live-ui] PASS");
    console.log(` - launch gate URL: ${webBaseUrl}/launch-gate`);
    console.log(` - Texas beta ZIP: ${zipCode}`);
    console.log(` - initial ready state: ${readyState}`);
    console.log(` - zip fallback used: ${zipFallbackUsed}`);
    console.log(` - final URL: ${finalUrl}`);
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
