// Repeatable browser checks against warm-refresh.mjs only. Every request stays local.
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../../output/playwright/warm-refresh/', import.meta.url));
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const blocked = [];
await context.route('**/*', route => {
  const url = new URL(route.request().url());
  if (url.hostname === '127.0.0.1' && ['4173', '5173'].includes(url.port)) return route.continue();
  blocked.push(url.origin);
  return route.abort();
});
const page = await context.newPage();
const report = { browser: browser.version(), fixture: 'Synthetic, in-memory; no real auth, SMS, or database', checks: [], screens: [], stateScans: [], blocked };
const check = name => { report.checks.push(name); console.log(`PASS ${name}`); };
const fixture = async state => {
  await page.goto(`http://127.0.0.1:5173/__fixture?state=${state}`);
};
const screenshot = async name => page.screenshot({ path: `${output}/${name}.png` });
const scanState = async name => {
  await page.waitForFunction(() => document.getAnimations().every(animation =>
    animation.effect?.getComputedTiming().iterations === Infinity || animation.playState !== 'running'));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name} overflow`);
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  assert.deepEqual(scan.violations.map(v => ({ id: v.id, targets: v.nodes.map(node => node.target) })), [], `${name} axe`);
  report.stateScans.push({ name, width: page.viewportSize().width, overflow: false, axeViolations: 0 });
};

try {
  let hero;
  for (const [name, url, ready] of [
    ['warm', 'http://127.0.0.1:4173/', 'A little spark.'],
    ['lilac', 'http://127.0.0.1:4173/?direction=lilac', 'A little spark.'],
    ['login', 'http://127.0.0.1:5173/__fixture?state=login', 'Continue with Google'],
    ['intake', 'http://127.0.0.1:5173/__fixture?state=account', 'Verify your contact info'],
    ['intro', 'http://127.0.0.1:5173/visual-preview.html', 'A little common ground'],
  ]) {
    await page.goto(url);
    await page.getByText(ready, { exact: false }).first().waitFor();
    if (name === 'warm' || name === 'lilac') {
      const data = await page.locator('.spark-hero').evaluate(el => ({ text: el.textContent, structure: [...el.querySelectorAll('*')].map(node => node.tagName), links: [...el.querySelectorAll('a')].map(a => [a.getAttribute('href'), a.dataset.cta, a.dataset.track]) }));
      if (hero) assert.deepEqual(data, hero); else hero = data;
    }
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
      assert.ok(layout.scrollWidth <= width, `${name} overflows at ${width}`);
      const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      assert.deepEqual(scan.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })), [], `${name} axe at ${width}`);
      await screenshot(`after-${name}-${width}`);
      report.screens.push({ name, width, overflow: false, axeViolations: 0 });
    }
    await page.screenshot({ path: `${output}/after-${name}-full.png`, fullPage: true });
    check(`${name}: 320/390/768/1440 reflow and axe`);
  }
  check('A/B heroes have identical copy, structure, destinations, and tracking hooks');

  await page.goto('http://127.0.0.1:4173/');
  const links = await page.locator('a[href]').evaluateAll(nodes => nodes.map(a => a.href));
  for (const href of [...new Set(links)]) {
    if (!href.startsWith('http://127.0.0.1:4173/')) continue;
    assert.equal((await context.request.get(href)).status(), 200, href);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Menu', { exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();
  await screenshot('after-home-menu-390');
  await page.getByText('Menu', { exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).not.toBeVisible();
  await page.getByRole('link', { name: 'See how it works' }).click();
  assert.equal(new URL(page.url()).hash, '#how-it-works');
  for (const question of await page.locator('.spark-faq summary').all()) {
    await question.click();
    await expect(question.locator('..')).toHaveAttribute('open', '');
    await question.click();
    await expect(question.locator('..')).not.toHaveAttribute('open', '');
  }
  check('Static links, mobile menu, section anchor and FAQ open/close');
  await page.locator('[data-cta="launch"]').first().click();
  await expect(page).toHaveURL(/\/launch-gate$/);
  await page.goto('http://127.0.0.1:4173/');
  await page.locator('[data-cta="waitlist"]').first().click();
  await expect(page).toHaveURL(/\/waitlist$/);
  check('Homepage entry and waitlist open existing local routes');

  for (const provider of ['Google', 'Apple']) {
    await fixture('login');
    const request = page.waitForRequest(r => r.url().includes(`/api/auth/signin/${provider.toLowerCase()}`));
    await page.getByRole('button', { name: `Continue with ${provider}`, exact: true }).click();
    assert.equal(new URLSearchParams((await request).postData()).get('callbackUrl'), '/dashboard');
    await expect(page).toHaveURL(/\/intake\/account(?:\?.*)?$/);
    await page.getByText('Verify your contact info', { exact: true }).waitFor();
  }
  check('Both simulated provider handlers preserve /dashboard callback and incomplete-account continuation');
  await fixture('login');
  await page.goto('http://127.0.0.1:5173/intake/account');
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fintake%2Faccount/);
  check('Unauthenticated intake keeps its login callback');
  await page.getByRole('button', { name: 'Continue with Google', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Continue with Apple', exact: true })).toBeFocused();
  assert.equal(await page.locator(':focus').evaluate(el => getComputedStyle(el).outlineWidth), '3px');
  await screenshot('after-login-keyboard-390');
  check('Provider keyboard navigation and visible focus');
  await fixture('login-error');
  await page.getByRole('button', { name: 'Continue with Google', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('We could not start sign in. Please try again.');
  await scanState('login-error');
  await screenshot('after-login-error-390');
  await fixture('unavailable');
  await expect(page.getByRole('status').filter({ hasText: 'Sign in is temporarily unavailable.' })).toBeVisible();
  await scanState('login-unavailable');
  await screenshot('after-login-unavailable-390');
  await fixture('loading');
  await page.getByText('Checking your session...', { exact: true }).waitFor();
  await screenshot('after-login-loading-390');
  check('Login error, unavailable and session-loading states are visible and announced');

  await fixture('account');
  const phone = page.locator('input[type="tel"]');
  await expect(phone).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Save and continue', exact: true })).toBeDisabled();
  await phone.pressSequentially('2125550123');
  await expect(phone).toBeFocused();
  const inputHandle = await phone.elementHandle();
  await page.getByText('Your progress & what comes next', { exact: true }).click();
  await page.getByText('View all 6 stages', { exact: true }).click();
  assert.ok(await inputHandle.evaluate(el => el.isConnected));
  await expect(phone).toHaveValue('2125550123');
  await page.setViewportSize({ width: 320, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await scanState('expanded-journey');
  await page.screenshot({ path: `${output}/after-intake-expanded-320.png`, fullPage: true });
  await page.getByRole('link', { name: 'Continue filling out your profile', exact: true }).click();
  await expect(phone).toHaveValue('2125550123');
  check('Typing keeps focus; expanding journey and returning to form preserve the input node and value');
  await page.getByRole('checkbox').check();
  const save = page.waitForResponse(r => r.url().endsWith('/v1/intake/save-draft') && r.status() === 200);
  await page.getByRole('button', { name: 'Save progress', exact: true }).click();
  await save;
  await page.reload();
  await expect(phone).toBeEnabled();
  await expect(phone).toHaveValue('2125550123');
  await expect(page.getByRole('checkbox')).toBeChecked();
  check('Successful fixture save resumes the phone and consent after reload');
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Enter the 6-digit code').fill('000000');
  await page.getByRole('button', { name: 'Confirm code', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Synthetic code incorrect' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm code', exact: true })).toBeEnabled();
  await scanState('incorrect-code');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await screenshot('after-intake-code-error-320');
  await page.getByLabel('Enter the 6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Confirm code', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Phone verified', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save and continue', exact: true })).toBeEnabled();
  await screenshot('after-intake-verified-320');
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
  await expect(page).toHaveURL(/\/intake\/basics$/);
  await expect(page.locator('.warm-spark.spark-intake')).toHaveCount(1);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/intake\/account$/);
  await expect(phone).toHaveValue('2125550123');
  check('Invalid code stays blocked; simulated valid code enables next; Back preserves answers; theme continues to Basics');

  await fixture('draft-error');
  await expect(page.getByRole('alert').filter({ hasText: "We couldn't load your saved details" })).toBeVisible();
  await scanState('draft-load-error');
  await page.screenshot({ path: `${output}/after-intake-draft-error-320.png`, fullPage: true });
  await fixture('save-error');
  await expect(phone).toBeEnabled();
  await phone.fill('2125550123');
  await page.getByRole('button', { name: 'Save progress', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save draft right now.' })).toBeVisible();
  await expect(phone).toHaveValue('2125550123');
  await scanState('draft-save-error');
  await page.screenshot({ path: `${output}/after-intake-save-error-320.png`, fullPage: true });
  check('Draft-load failure and save failure are visible; failed save retains entered value');
  check('Six expanded, error and unavailable states pass reflow and axe');
  await fixture('login');
  await page.getByRole('button', { name: 'Continue with Google', exact: true }).waitFor();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  assert.equal(await page.locator('main').evaluate(el => getComputedStyle(el).colorScheme), 'light');
  assert.equal(await page.getByRole('button', { name: 'Continue with Google', exact: true }).evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  await screenshot('after-login-dark-reduced-320');
  check('Existing light-only theme survives dark preference; reduced motion removes transitions');
  assert.deepEqual(blocked, [], 'The local preview attempted an external request');
  check('No external network requests');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error);
  await screenshot('check-failure');
  throw error;
} finally {
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
