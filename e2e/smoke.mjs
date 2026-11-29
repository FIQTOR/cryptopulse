/**
 * Minimal end-to-end smoke test using the system Chrome (playwright-core, no
 * browser download). Run the built app first:
 *
 *   cd backend && npm run build
 *   SERVE_STATIC=1 STATIC_DIR=../frontend/dist PORT=8899 node dist/server.js
 *   E2E_URL=http://localhost:8899 node e2e/smoke.mjs
 */
import { chromium } from 'playwright-core';

const base = process.env.E2E_URL ?? 'http://localhost:8787';
const executablePath = process.env.CHROME_PATH || undefined;

const browser = await chromium.launch({
  channel: executablePath ? undefined : (process.env.CHROME_CHANNEL ?? 'chrome'),
  executablePath,
  headless: true,
});

const page = await browser.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (msg) => {
  if (msg.type() !== 'error') return;
  // Upstream 429/503s are expected on free APIs and already surfaced in the UI;
  // only JavaScript runtime errors should fail this smoke test.
  if (/favicon|Failed to load resource|net::ERR/i.test(msg.text())) return;
  errors.push(msg.text());
});

try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('text=CryptoPulse', { timeout: 15_000 });
  const homeTitle = await page.locator('h1').first().textContent();

  await page.goto(`${base}/compare`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('h1', { timeout: 15_000 });
  const compareHeading = await page.locator('h1').first().textContent();
  if (compareHeading?.includes('404')) throw new Error('Compare route rendered 404');

  // Settings renders without upstream data, so the smoke test does not fail
  // when a free API is rate-limited.
  await page.goto(`${base}/settings`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('h1', { timeout: 15_000 });
  const settingsHeading = await page.locator('h1').first().textContent();

  console.log(
    JSON.stringify(
      { ok: errors.length === 0, homeTitle, compareHeading, settingsHeading, errors },
      null,
      2,
    ),
  );

  if (errors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
