// Loads /login before the tests. On a cold cache the Vite (2.x) dev server
// pre-bundles dependencies during the first page load, and that first load
// sometimes breaks with "styled_default is not a function" (modules from two
// bundling passes mixed); a reload then works. Doing that here keeps the
// tests from hitting the broken first load. Dev server only: builds are fine.
const { chromium } = require('@playwright/test');
const { existsSync } = require('fs');

// Same browser choice as playwright.config.ts
const sandboxChromium = process.env.PLAYWRIGHT_CHROMIUM_PATH || '/opt/pw-browsers/chromium';
const baseUrl = process.env.E2E_BASE_URL || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({
    ...(existsSync(sandboxChromium) ? { executablePath: sandboxChromium } : {}),
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('pageerror', e.message));
  let ready = false;
  for (let attempt = 1; attempt <= 3 && !ready; attempt++) {
    await page.goto(`${baseUrl}/login`);
    ready = await page.waitForSelector('input[name="username"]', { timeout: 60000 }).then(() => true, () => false);
    console.log(`Attempt ${attempt}: login form ${ready ? 'ready' : 'not shown'}`);
  }
  await browser.close();
  if (!ready) process.exitCode = 1;
})();
