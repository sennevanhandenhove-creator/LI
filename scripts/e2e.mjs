// End-to-end smoke test + screenshot capture against a running Umbra instance.
// Usage: BASE_URL=http://localhost:3000 OUT=./shots node scripts/e2e.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const OUT = process.env.OUT ?? './shots';
const CHROME = process.env.CHROME_PATH ?? '/usr/local/bin/google-chrome';
fs.mkdirSync(OUT, { recursive: true });

const problems = [];
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) problems.push(`console: ${m.text()}`); });
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/auth/me')) problems.push(`http ${r.status()}: ${r.url()}`); });

const shot = async (name, opts = {}) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: !!opts.full });
  console.log('shot', name);
};
const step = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); } catch (e) { problems.push(`step "${name}": ${e.message.split('\n')[0]}`); console.log('FAIL', name, e.message.split('\n')[0]); }
};

await page.goto(BASE);
await page.waitForSelector('input[type=email]');
await shot('01-login');
await step('login', async () => {
  await page.click('button:has-text("Sign in")');
  await page.waitForSelector('text=Threat overview');
});
await page.waitForTimeout(1200);
await shot('02-dashboard', { full: true });

await step('alerts list + filters', async () => {
  await page.click('a.nav-link:has-text("Alerts")');
  await page.waitForSelector('table.tbl tbody tr');
  await page.selectOption('select[aria-label=Severity]', 'critical');
  await page.waitForTimeout(600);
  await shot('03-alerts');
});

await step('alert detail + triage', async () => {
  await page.click('table.tbl tbody tr >> nth=0');
  await page.waitForSelector('text=Why this alert fired');
  await shot('04-alert-detail', { full: true });
  await page.click('button:has-text("Start review")');
  await page.waitForSelector('.badge.st-in_review');
  await page.fill('textarea[aria-label=Comment]', 'Verified against SOC runbook; escalating credential reset.');
  await page.click('button:has-text("Comment")');
  await page.waitForSelector('text=Verified against SOC runbook');
});

await step('create takedown request from alert', async () => {
  await page.click('button:has-text("Takedown request")');
  await page.click('button:has-text("Create draft")');
  await page.waitForSelector('text=takedown request opened, text=Takedown request opened', { timeout: 5000 }).catch(() => {});
});

await step('credential alert + identity remediation', async () => {
  await page.goto(`${BASE}/alerts?status=all&category=stealer_log`);
  await page.waitForSelector('table.tbl tbody tr');
  await page.click('table.tbl tbody tr >> nth=0');
  await page.waitForSelector('text=Credentials in this exposure');
  await page.click('button:has-text("Verify accounts")').catch(() => {});
  await page.waitForTimeout(600);
  await page.click('button:has-text("Revoke sign-in sessions")').catch(() => {});
  await page.waitForTimeout(800);
  await shot('05-alert-credentials', { full: true });
});

await step('exposures', async () => {
  await page.goto(`${BASE}/exposures`);
  await page.waitForSelector('table.tbl tbody tr');
  await shot('06-exposures');
});

await step('watchlist add asset + preview', async () => {
  await page.goto(`${BASE}/assets`);
  await page.waitForSelector('table.tbl tbody tr');
  await shot('07-watchlist');
  await page.click('button:has-text("Add asset")');
  await page.selectOption('.modal select >> nth=0', 'keyword');
  await page.fill('.modal input[type=text] >> nth=0', 'citrix');
  await page.click('button:has-text("Preview matches")');
  await page.waitForSelector('text=Would have matched');
  await shot('08-asset-preview');
  await page.click('button:has-text("Add & backfill")');
  await page.waitForSelector('text=historical match');
});

await step('search', async () => {
  await page.goto(`${BASE}/search?q=${encodeURIComponent('domain:northwindfinancial.example')}`);
  await page.waitForSelector('.result');
  await shot('09-search');
  await page.click('.result >> nth=0');
  await page.waitForSelector('.modal');
  await shot('10-search-item');
  await page.keyboard.press('Escape');
});

await step('actors', async () => {
  await page.goto(`${BASE}/actors`);
  await page.waitForSelector('table.tbl tbody tr');
  await shot('11-actors');
  await page.click('table.tbl tbody tr >> nth=0');
  await page.waitForSelector('text=Profile');
  await shot('12-actor-detail', { full: true });
});

await step('ransomware', async () => {
  await page.goto(`${BASE}/ransomware`);
  await page.waitForSelector('text=Leak-site victims');
  await page.waitForTimeout(800);
  await shot('13-ransomware', { full: true });
});

await step('response board', async () => {
  await page.goto(`${BASE}/response`);
  await page.waitForSelector('.kanban');
  await page.click('.kcard >> nth=0');
  await page.waitForSelector('.modal');
  await shot('14-response');
  await page.keyboard.press('Escape');
});

await step('reports', async () => {
  await page.goto(`${BASE}/reports`);
  await page.waitForSelector('text=Generated reports');
  await page.click('button:has-text("Generate") >> nth=0');
  await page.waitForSelector('text=Summary');
  await page.waitForTimeout(800);
  await shot('15-report', { full: true });
});

await step('sources', async () => {
  await page.goto(`${BASE}/sources`);
  await page.waitForSelector('table.tbl tbody tr');
  await shot('16-sources');
});

await step('settings integrations + test webhook', async () => {
  await page.goto(`${BASE}/settings`);
  await page.waitForSelector('text=Delivery log');
  await page.click('button:has-text("Send test") >> nth=0');
  await page.waitForSelector('text=signature:', { timeout: 10000 });
  await shot('17-integrations', { full: true });
});

await step('settings general/identity/audit', async () => {
  await page.click('button:has-text("Identity")');
  await page.waitForSelector('text=Identity provider');
  await shot('18-identity');
  await page.click('button:has-text("Audit log")');
  await page.waitForSelector('text=Security-relevant actions');
  await shot('19-audit');
});

await browser.close();
console.log('\nProblems:', problems.length);
problems.forEach((p) => console.log(' -', p));
process.exit(problems.length ? 1 : 0);
