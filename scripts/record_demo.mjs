import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const BASE_URL = process.env.FINCORE_WEB_URL || 'http://localhost:3000';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT_DIR = path.resolve('docs', 'demo');
const SHOTS_DIR = path.join(OUT_DIR, 'screenshots');

fs.mkdirSync(SHOTS_DIR, { recursive: true });

function pickExecutable() {
  if (fs.existsSync(CHROME_PATH)) return CHROME_PATH;
  if (fs.existsSync(EDGE_PATH)) return EDGE_PATH;
  return undefined;
}

async function main() {
  const executablePath = pickExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const consoleErrors = [];
  const failedRequests = [];
  let cssBytes = 0;

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: {
      dir: OUT_DIR,
      size: { width: 1440, height: 900 },
    },
  });

  const page = await context.newPage();
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`console.error: ${msg.text()}`);
  });
  page.on('response', async (res) => {
    const url = res.url();
    if (url.includes('/_next/static/') && res.status() >= 400) {
      failedRequests.push(`${res.status()} ${url}`);
    }
    if (url.includes('/_next/static/css/') && res.status() === 200) {
      try {
        const body = await res.body();
        cssBytes = Math.max(cssBytes, body.length);
      } catch {
        // ignore stream reuse
      }
    }
  });

  // 1. Landing Page
  await page.goto(`${BASE_URL}/`, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS_DIR, '01_landing.png'), fullPage: false });

  // 2. Login Page
  await page.getByRole('link', { name: /Launch App/i }).click();
  await page.waitForURL('**/login');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS_DIR, '02_login.png'), fullPage: false });

  // 3. Sign in as Customer Alice -> Dashboard
  await page.getByRole('button', { name: /Sign In/i }).click();
  await page.waitForURL('**/dashboard');
  await page.waitForSelector('text=Alice Morgan', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('text=SIMULATED FUNDS', { timeout: 10000 });
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(SHOTS_DIR, '03_dashboard.png'), fullPage: false });

  // Trigger simulated $500 top-up on dashboard
  const topupBtn = page.getByRole('button', { name: /Add \$500\.00 Simulated Credit/i }).first();
  if (await topupBtn.isVisible()) {
    await topupBtn.click();
    await page.waitForTimeout(1200);
  }

  // 4. Wallets & Ledger
  await page.goto(`${BASE_URL}/wallets`, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS_DIR, '04_wallets.png'), fullPage: false });

  // 5. Beneficiaries
  await page.goto(`${BASE_URL}/beneficiaries`, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(SHOTS_DIR, '05_beneficiaries.png'), fullPage: false });

  // 6. Transfers (High-value PIN preview + Idempotent Replay)
  await page.goto(`${BASE_URL}/transfers`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  const amountInput = page.locator('#tx-amount');
  await amountInput.fill('550.00');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: /Submit Transfer/i }).click();
  await page.waitForTimeout(1300);
  // Replay exact same Idempotency-Key
  await page.getByRole('button', { name: /Submit Transfer/i }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS_DIR, '06_transfers.png'), fullPage: false });

  // 7. Payments & Webhooks
  await page.goto(`${BASE_URL}/payments`, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(SHOTS_DIR, '07_payments.png'), fullPage: false });

  // 8. Disputes
  await page.goto(`${BASE_URL}/disputes`, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(SHOTS_DIR, '08_disputes.png'), fullPage: false });

  // 9. Statements
  await page.goto(`${BASE_URL}/statements`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.waitForFunction(() => {
    const sel = document.querySelector('#stmt-acc');
    return sel && sel.options && sel.options.length > 0;
  }, { timeout: 10000 }).catch(() => {});
  const genStmtBtn = page.getByRole('button', { name: /Generate 30-Day Statement/i });
  if ((await genStmtBtn.isVisible()) && (await genStmtBtn.isEnabled())) {
    await genStmtBtn.click();
    await page.waitForTimeout(1300);
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, '09_statements.png'), fullPage: false });

  // 10. Switch to Finance Admin -> Ops Console
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'load' });
  await page.getByText('finance@fincore.sim').click();
  await page.getByRole('button', { name: /Sign In/i }).click();
  await page.waitForURL('**/ops');
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: /Reauthenticate Sensitive Session/i }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: /Run Settlement Reconciliation/i }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS_DIR, '10_ops.png'), fullPage: false });

  const videoPath = await page.video().path();
  await context.close();

  // Rename WebM to deterministic filename
  const finalWebm = path.join(OUT_DIR, 'FinCore_Walkthrough_Demo.webm');
  if (videoPath && fs.existsSync(videoPath)) {
    if (fs.existsSync(finalWebm)) fs.unlinkSync(finalWebm);
    fs.renameSync(videoPath, finalWebm);
  }

  // 11. Mobile Viewport Check (390x844)
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mobileCtx.newPage();
  await mPage.goto(`${BASE_URL}/login`, { waitUntil: 'load' });
  await mPage.getByRole('button', { name: /Sign In/i }).click();
  await mPage.waitForURL('**/dashboard');
  await mPage.waitForTimeout(1200);
  await mPage.screenshot({ path: path.join(SHOTS_DIR, '11_mobile_dashboard.png'), fullPage: false });
  await mobileCtx.close();

  await browser.close();

  console.log(
    JSON.stringify(
      {
        status: 'OK',
        cssBytes,
        consoleErrors,
        failedRequests,
        videoFile: finalWebm,
        screenshotsDir: SHOTS_DIR,
      },
      null,
      2
    )
  );
  if (failedRequests.length > 0 || cssBytes < 10000) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
