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

    await page.getByRole("heading", { name: /confirm your area/i }).waitFor();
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

    const googleVisible = await googleButton.isVisible().catch(() => false);
    const emailVisible = await emailButton.isVisible().catch(() => false);

    assert(
      googleVisible || emailVisible,
      "[live-ui] Expected at least one login provider CTA to be visible on /login.",
    );

    console.log("[live-ui] PASS");
    console.log(` - launch gate URL: ${webBaseUrl}/launch-gate`);
    console.log(` - pilot zip routed to login: ${zipCode}`);
    console.log(` - final URL: ${page.url()}`);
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
