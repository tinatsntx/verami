// Only run against the loopback warm-refresh server. All data and actions are synthetic.
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../../output/playwright/warm-refresh/', import.meta.url));
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const blocked = [];
await context.route('**/*', route => {
  const url = new URL(route.request().url());
  if (url.hostname === '127.0.0.1' && ['4173', '5173'].includes(url.port)) return route.continue();
  blocked.push(url.origin);
  return route.abort();
});
await context.addInitScript(() => {
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
    throw new DOMException('Local review simulates a denied camera', 'NotAllowedError');
  };
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(String(error)));
const report = { browser: browser.version(), baseline: 'dd4bb4a41c8ce574387a99fae2cf7f750430b0e3', fixture: 'Synthetic local data; camera denied; no scoring or live integration', screens: [], states: [], checks: [], blocked, pageErrors };
const note = name => { report.checks.push(name); console.log(`PASS ${name}`); };
const shot = (name, fullPage = false) => page.screenshot({ path: `${output}/p2-${name}.png`, fullPage });
async function fixture(state) {
  await page.goto(`http://127.0.0.1:5173/__fixture?state=${state}`, { waitUntil: 'domcontentloaded' });
}
async function ready(state) {
  if (state.startsWith('intake-')) await page.locator('#intake-form').waitFor();
  if (state === 'intake-media') await page.getByRole('img', { name: 'Profile 1', exact: true }).waitFor();
  if (state === 'intake-rcfa') await page.getByText('When plans change suddenly, I stay fairly steady.', { exact: true }).waitFor();
  if (state === 'intake-chemistry') await page.getByRole('checkbox', { name: 'Include body presentation', exact: true }).waitFor();
  if (state === 'waitlist') await page.getByRole('heading', { name: 'Join the waitlist', exact: true }).waitFor();
  if (state === 'home') await page.getByRole('heading', { name: 'My next step', exact: true }).waitFor();
  if (state === 'verification') await page.getByRole('heading', { name: 'Verification checklist', exact: true }).waitFor();
  if (state === 'selfie') await page.getByText("We couldn't access your camera. Please allow camera access and try again.", { exact: true }).waitFor();
  if (state === 'id-check') await page.getByLabel('ID front', { exact: true }).waitFor();
  if (state === 'introductions') await page.getByText('Fictional example · A shared love of slow Sundays.', { exact: true }).waitFor();
  if (state === 'matches' || state === 'introductions') {
    await expect(page.getByRole('button', { name: 'Refresh matches', exact: true })).toBeEnabled();
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll('button')].find(el => el.textContent === 'Refresh matches');
      return button && getComputedStyle(button).opacity === '1';
    });
  }
  await page.evaluate(() => document.fonts.ready);
}
async function scan(name, kind = 'states') {
  await page.waitForFunction(() => document.getAnimations().every(animation =>
    animation.effect?.getComputedTiming().iterations === Infinity || animation.playState !== 'running'));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name} overflow`);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  assert.deepEqual(result.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })), [], `${name} axe`);
  report[kind].push({ name, width: page.viewportSize().width, overflow: false, axeViolations: 0 });
}

try {
  for (const state of ['intake-basics','intake-location','intake-preferences','intake-dealbreakers','intake-media','intake-review','intake-rcfa','intake-chemistry','waitlist','home','matches','verification','selfie','id-check','introductions']) {
    await fixture(state);
    await ready(state);
    for (const width of [320,390,768,1440]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await scan(state, 'screens');
      await shot(`after-${state}-${width}`);
    }
    note(`${state}: four widths, reflow and axe`);
  }

  await page.setViewportSize({ width: 320, height: 844 });
  await fixture('intake-basics');
  const name = page.locator('#displayName');
  await name.pressSequentially('Fictional reviewer');
  await expect(name).toBeFocused();
  const inputNode = await name.elementHandle();
  await page.getByText('Your progress & what comes next', { exact: true }).click();
  assert.ok(await inputNode.evaluate(el => el.isConnected));
  await expect(name).toHaveValue('Fictional reviewer');
  const saved = page.waitForResponse(r => r.url().endsWith('/v1/intake/save-draft') && r.status() === 200);
  await page.getByRole('button', { name: 'Save progress', exact: true }).click();
  await saved;
  await page.reload();
  await expect(name).toHaveValue('Fictional reviewer');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).isDisabled().then(disabled => assert.equal(disabled, true));
  note('Basics typing/focus, expanded progress, save/reload and required-field gating');

  await fixture('intake-media');
  await ready('intake-media');
  await page.locator('input[type="file"]').setInputFiles({ name: 'fictional-upload.png', mimeType: 'image/png', buffer: Buffer.from('synthetic upload failure fixture') });
  await page.getByText('Synthetic upload failure. The existing placeholder is preserved.', { exact: false }).waitFor();
  await expect(page.getByRole('img', { name: 'Profile 1', exact: true })).toBeVisible();
  await scan('photo-upload-error');
  await shot('state-photo-error-320', true);
  note('Device picker remains present; failed local upload preserves the stored fictional photo');

  await fixture('intake-rcfa');
  await ready('intake-rcfa');
  const answer = page.getByRole('button', { name: 'Agree', exact: true });
  await answer.focus();
  await page.keyboard.press('Enter');
  await page.getByText('Small problems can feel like big disasters to me.', { exact: true }).waitFor();
  await expect(page.getByText('When plans change suddenly, I stay fairly steady.', { exact: true })).toHaveCount(0);
  await scan('rcfa-next-public-item');
  await shot('state-rcfa-next-320', true);
  note('RCFA retains participant wording and one-item keyboard administration; fixture performs no scoring');

  await fixture('intake-chemistry');
  await ready('intake-chemistry');
  await page.getByRole('checkbox', { name: 'Include body presentation', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  assert.equal(await page.getByRole('dialog').evaluate(el => el.getBoundingClientRect().top), 0);
  await scan('chemistry-consent');
  await shot('state-chemistry-consent-320');
  await page.getByRole('button', { name: 'Keep off', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Include body presentation', exact: true })).not.toBeChecked();
  note('Optional Chemistry consent dialog remains reachable without requesting analysis');

  for (const state of ['waitlist','waitlist-error']) {
    await fixture(state);
    await page.locator('input[type="email"]').fill('preview@example.com');
    await page.getByLabel('ZIP code', { exact: false }).fill('10001');
    await page.locator('select').selectOption('serious_partnership');
    await page.getByRole('checkbox').check();
    await page.locator('button[type="submit"]').click();
    if (state === 'waitlist') await page.getByRole('status').waitFor();
    else await page.getByRole('alert').waitFor();
    await scan(state === 'waitlist' ? 'waitlist-success' : 'waitlist-failure');
    await shot(`state-${state}-320`, true);
  }
  await fixture('waitlist-texas');
  await page.getByRole('button', { name: 'Continue to Texas access', exact: true }).click();
  await expect(page).toHaveURL(/\/launch-gate\?state=TX$/);
  note('Waitlist consent, successful local response, network failure and Texas diversion remain intact');

  await fixture('home');
  await ready('home');
  await page.getByText('Your journey, at a glance', { exact: true }).click();
  await scan('expanded-member-journey');
  await shot('state-member-journey-320', true);
  const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation', exact: true });
  await mobileNav.getByText('More', { exact: true }).click();
  await mobileNav.getByRole('link', { name: 'Verification', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/verification$/);
  await ready('verification');
  await expect(mobileNav.locator('details')).not.toHaveAttribute('open', '');
  note('Member journey expands; mobile More navigates and closes after selection');

  await fixture('introductions');
  await ready('introductions');
  await page.getByRole('button', { name: 'Interested', exact: true }).click();
  await expect(page.getByText('Saved response: Interested', { exact: true })).toBeVisible();
  await scan('introduction-interested');
  await shot('state-introduction-response-320', true);
  note('Loaded fictional introduction and existing interest handler work through the local fixture');

  for (const state of ['home-error','verification-error','selfie-invalid','id-invalid','rcfa-error']) {
    await fixture(state);
    if (state === 'home-error') await page.getByRole('alert').waitFor();
    if (state === 'verification-error') await page.getByRole('alert').waitFor();
    if (state === 'selfie-invalid') await page.getByText('This selfie link has expired.', { exact: false }).waitFor();
    if (state === 'id-invalid') await page.getByText('This ID check link has expired.', { exact: true }).waitFor();
    if (state === 'rcfa-error') await page.getByText('We could not start the RCFA step. Please try again.', { exact: true }).waitFor();
    await scan(state);
    await shot(`state-${state}-320`, true);
  }
  note('Dashboard/verification failures, expired capture links and unavailable assessment remain readable');

  await fixture('home-loading');
  await page.getByRole('status', { name: 'Loading your account', exact: true }).waitFor();
  await scan('home-loading');
  await shot('state-home-loading-320');
  note('Account loading state is labelled and readable');

  await fixture('home');
  await ready('home');
  for (const route of ['messages','payments','settings','privacy','profile']) {
    await page.goto(`http://127.0.0.1:5173/dashboard/${route}`);
    await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).waitFor();
    await expect(page.locator('.warm-spark')).toHaveCount(0);
  }
  note('Warm Spark is absent from messaging, payments, settings, privacy and profile editing');
  await fixture('home');
  await ready('home');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  assert.equal(await page.locator('.spark-dashboard').evaluate(el => getComputedStyle(el).colorScheme), 'light');
  assert.equal(await page.getByRole('link', { name: 'Open verification', exact: true }).first().evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  note('Existing light theme and reduced motion are preserved');
  assert.deepEqual(blocked, []);
  // Untouched routes can fail their deliberately unavailable fixture APIs; renderer errors are still reported.
  assert.deepEqual(pageErrors, []);
  note('No external requests or renderer errors');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error);
  await shot('check-failure');
  throw error;
} finally {
  await writeFile(`${output}/p2-verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
