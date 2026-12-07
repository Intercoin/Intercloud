/**
 * Intercloud Console End-to-End Tests
 *
 * Tests the full web console using Playwright
 *
 * Run with: node test/console.e2e.test.js
 */

// Use pre-installed playwright
const playwright = await import('playwright');
const { chromium } = playwright;
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';
import http from 'http';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const consolePath = join(__dirname, '..', 'web', 'console.html');

// Simple HTTP server to serve the console
function createServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const html = readFileSync(consolePath, 'utf-8');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    });

    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port });
    });
  });
}

// Test runner
async function runTests() {
  console.log('⛅️ Intercloud Console E2E Tests\n');

  const { server, port } = await createServer();
  const url = `http://127.0.0.1:${port}`;

  const browser = await chromium.launch({
    headless: true,
    executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });
  const page = await context.newPage();

  let passed = 0;
  let failed = 0;
  const errors = [];

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (e) {
      console.log(`  ✗ ${name}`);
      console.log(`    Error: ${e.message}`);
      errors.push({ name, error: e.message });
      failed++;
    }
  }

  async function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  try {
    // ═══════════════════════════════════════════════════════════════════════════
    // BASIC LOAD TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('Basic Load Tests:');

    await test('Console loads successfully', async () => {
      await page.goto(url);
      await page.waitForSelector('.sidebar');
    });

    await test('Logo displays ⛅️ emoji', async () => {
      const logo = await page.textContent('.logo');
      assert(logo.includes('⛅️'), 'Logo should be ⛅️');
    });

    await test('Brand name is Intercloud', async () => {
      const brand = await page.textContent('.brand');
      assert(brand.includes('Intercloud'), 'Brand should be Intercloud');
    });

    await test('Title contains Intercloud', async () => {
      const title = await page.title();
      assert(title.includes('Intercloud'), 'Title should contain Intercloud');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // NAVIGATION TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nNavigation Tests:');

    await test('10 navigation items exist (9 tabs + Docs)', async () => {
      const navItems = await page.$$('.nav-item');
      assert(navItems.length === 10, `Expected 10 nav items, got ${navItems.length}`);
    });

    await test('Overview page is active by default', async () => {
      const isActive = await page.$eval('#page-overview', el => el.classList.contains('active'));
      assert(isActive, 'Overview should be active');
    });

    await test('Navigate to Wallet tab', async () => {
      await page.click('[data-page="wallet"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-wallet', el => el.classList.contains('active'));
      assert(isActive, 'Wallet page should be active');
    });

    await test('Navigate to Watcher tab', async () => {
      await page.click('[data-page="watcher"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-watcher', el => el.classList.contains('active'));
      assert(isActive, 'Watcher page should be active');
    });

    await test('Navigate to Explorer tab', async () => {
      await page.click('[data-page="explorer"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-explorer', el => el.classList.contains('active'));
      assert(isActive, 'Explorer page should be active');
    });

    await test('Navigate to Rails tab', async () => {
      await page.click('[data-page="rails"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-rails', el => el.classList.contains('active'));
      assert(isActive, 'Rails page should be active');
    });

    await test('Navigate to RULES tab', async () => {
      await page.click('[data-page="rules"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-rules', el => el.classList.contains('active'));
      assert(isActive, 'Rules page should be active');
    });

    await test('Navigate to Swarms tab', async () => {
      await page.click('[data-page="swarms"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-swarms', el => el.classList.contains('active'));
      assert(isActive, 'Swarms page should be active');
    });

    await test('Navigate to Epochs tab', async () => {
      await page.click('[data-page="epochs"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-epochs', el => el.classList.contains('active'));
      assert(isActive, 'Epochs page should be active');
    });

    await test('Navigate to Settings tab', async () => {
      await page.click('[data-page="settings"]');
      await page.waitForTimeout(100);
      const isActive = await page.$eval('#page-settings', el => el.classList.contains('active'));
      assert(isActive, 'Settings page should be active');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // OVERVIEW PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nOverview Page Tests:');

    await page.click('[data-page="overview"]');
    await page.waitForTimeout(100);

    await test('Shows total staked value', async () => {
      const staked = await page.textContent('#totalStaked');
      assert(staked.includes('1,234,567'), 'Should show total staked');
    });

    await test('Shows active activities count', async () => {
      const activities = await page.textContent('#activeActivities');
      assert(activities.includes('8,421'), 'Should show active activities');
    });

    await test('Shows watchers online', async () => {
      const watchers = await page.textContent('#watchersOnline');
      assert(watchers.includes('1,847'), 'Should show watchers online');
    });

    await test('Shows current epoch', async () => {
      const epoch = await page.textContent('#currentEpoch');
      assert(epoch.includes('4,721'), 'Should show current epoch');
    });

    await test('Shows Green/Yellow/Red distribution', async () => {
      const features = await page.$$('.feature-card');
      assert(features.length === 3, 'Should show 3 status cards');
    });

    await test('Shows user balance', async () => {
      const balance = await page.textContent('#userBalance');
      assert(balance.includes('1,234'), 'Should show user balance');
    });

    await test('Shows recent activity table', async () => {
      const rows = await page.$$('#recentActivity tr');
      assert(rows.length >= 3, 'Should have recent activity rows');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // WALLET PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nWallet Page Tests:');

    await page.click('[data-page="wallet"]');
    await page.waitForTimeout(100);

    await test('Shows balance display', async () => {
      const balance = await page.$('.balance-display');
      assert(balance, 'Balance display should exist');
    });

    await test('Shows ❖ symbol', async () => {
      const symbol = await page.textContent('.balance-symbol');
      assert(symbol.includes('❖'), 'Should show ❖ symbol');
    });

    await test('Shows wallet address', async () => {
      const address = await page.textContent('#walletAddress');
      assert(address.startsWith('inter1'), 'Address should start with inter1');
    });

    await test('Has Receive button', async () => {
      const btn = await page.$('button:has-text("Receive")');
      assert(btn, 'Receive button should exist');
    });

    await test('Has Send button', async () => {
      const btn = await page.$('button:has-text("Send")');
      assert(btn, 'Send button should exist');
    });

    await test('Has Swap button', async () => {
      const btn = await page.$('button:has-text("Swap")');
      assert(btn, 'Swap button should exist');
    });

    await test('Shows power-of-2 coins', async () => {
      const coins = await page.$$('.stat-card');
      assert(coins.length >= 4, 'Should show power-of-2 coin denominations');
    });

    await test('Shows transaction history', async () => {
      const table = await page.$('.table');
      assert(table, 'Transaction table should exist');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // WATCHER PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nWatcher Page Tests:');

    await page.click('[data-page="watcher"]');
    await page.waitForTimeout(100);

    await test('Shows watcher status badge', async () => {
      const badge = await page.$('.status-badge.green');
      assert(badge, 'Should show green status badge');
    });

    await test('Shows stake amount', async () => {
      const content = await page.textContent('#page-watcher');
      assert(content.includes('1,000'), 'Should show stake amount');
    });

    await test('Shows leader lottery info', async () => {
      const content = await page.textContent('#page-watcher');
      assert(content.includes('Leader Lottery'), 'Should show leader lottery');
    });

    await test('Shows attestations count', async () => {
      const content = await page.textContent('#page-watcher');
      assert(content.includes('1,247'), 'Should show attestations count');
    });

    await test('Shows all-time stats', async () => {
      const content = await page.textContent('#page-watcher');
      assert(content.includes('847,291'), 'Should show total attestations');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // EXPLORER PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nExplorer Page Tests:');

    await page.click('[data-page="explorer"]');
    await page.waitForTimeout(200);

    await test('Has search box', async () => {
      const search = await page.$('.search-input');
      assert(search, 'Search input should exist');
    });

    await test('Shows activity list', async () => {
      const items = await page.$$('.activity-item');
      assert(items.length >= 3, 'Should show activity items');
    });

    await test('Shows network graph SVG', async () => {
      const svg = await page.$('#networkSvg');
      assert(svg, 'Network graph SVG should exist');
    });

    await test('Has graph filter selects', async () => {
      const filters = await page.$$('.filter-select');
      assert(filters.length >= 2, 'Should have filter selects');
    });

    await test('Has zoom controls', async () => {
      const zoomControls = await page.$('.zoom-controls');
      assert(zoomControls, 'Zoom controls should exist');
    });

    await test('Has view toggle buttons', async () => {
      const viewBtns = await page.$$('.view-btn');
      assert(viewBtns.length >= 3, 'Should have view toggle buttons');
    });

    await test('Has detail panel', async () => {
      const panel = await page.$('#detailPanel');
      assert(panel, 'Detail panel should exist');
    });

    await test('Has graph legend', async () => {
      const legend = await page.$('.graph-legend');
      assert(legend, 'Graph legend should exist');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // RAILS PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nRails Page Tests:');

    await page.click('[data-page="rails"]');
    await page.waitForTimeout(100);

    await test('Has Create Rail button', async () => {
      const btn = await page.$('button:has-text("Create Rail")');
      assert(btn, 'Create Rail button should exist');
    });

    await test('Shows rails table', async () => {
      const table = await page.$('.table');
      assert(table, 'Rails table should exist');
    });

    await test('Shows utilization progress bars', async () => {
      const bars = await page.$$('.progress-bar');
      assert(bars.length >= 2, 'Should show progress bars');
    });

    await test('Has capacity analysis form', async () => {
      const inputs = await page.$$('.form-input');
      assert(inputs.length >= 2, 'Should have form inputs');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // RULES PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nRULES Page Tests:');

    await page.click('[data-page="rules"]');
    await page.waitForTimeout(100);

    await test('Has rules editor', async () => {
      const editor = await page.$('#rulesTextarea');
      assert(editor, 'Rules editor should exist');
    });

    await test('Has test state editor', async () => {
      const editor = await page.$('#testState');
      assert(editor, 'Test state editor should exist');
    });

    await test('Has Run Test button', async () => {
      const btn = await page.$('button:has-text("Run Test")');
      assert(btn, 'Run Test button should exist');
    });

    await test('Shows result section', async () => {
      const result = await page.$('#testResult');
      assert(result, 'Result section should exist');
    });

    await test('Has keyword bar', async () => {
      const chips = await page.$$('.keyword-chip');
      assert(chips.length >= 4, 'Should have RULE/WHEN/REQUIRE/EFFECT chips');
    });

    await test('Evaluate rule returns success', async () => {
      await page.click('button:has-text("Run Test")');
      await page.waitForTimeout(100);
      const result = await page.textContent('#testResult');
      assert(result.includes('passed') || result.includes('true') || result.includes('success'), 'Rule should evaluate successfully');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // SWARMS PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nSwarms Page Tests:');

    await page.click('[data-page="swarms"]');
    await page.waitForTimeout(100);

    await test('Shows swarm list', async () => {
      const items = await page.$$('.activity-item');
      assert(items.length >= 1, 'Should show swarm items');
    });

    await test('Shows swarm grid visualization', async () => {
      const grid = await page.$('.swarm-grid');
      assert(grid, 'Swarm grid should exist');
    });

    await test('Shows leader in grid', async () => {
      const leader = await page.$('.swarm-node.leader');
      assert(leader, 'Leader node should exist');
    });

    await test('Shows ejected node', async () => {
      const ejected = await page.$('.swarm-node.ejected');
      assert(ejected, 'Ejected node should exist');
    });

    await test('Shows self-healing timeline', async () => {
      const timeline = await page.$('.timeline');
      assert(timeline, 'Timeline should exist');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // EPOCHS PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nEpochs Page Tests:');

    await page.click('[data-page="epochs"]');
    await page.waitForTimeout(100);

    await test('Shows countdown', async () => {
      const countdown = await page.$('.countdown');
      assert(countdown, 'Countdown should exist');
    });

    await test('Countdown has hours/minutes/seconds', async () => {
      const hours = await page.textContent('#hours');
      const minutes = await page.textContent('#minutes');
      const seconds = await page.textContent('#seconds');
      assert(hours && minutes && seconds, 'Should have time values');
    });

    await test('Shows RANDAO status', async () => {
      const content = await page.textContent('#page-epochs');
      assert(content.includes('RANDAO'), 'Should show RANDAO status');
    });

    await test('Shows bounty lottery', async () => {
      const content = await page.textContent('#page-epochs');
      assert(content.includes('Bounty'), 'Should show bounty lottery');
    });

    await test('Shows epoch history table', async () => {
      const rows = await page.$$('#page-epochs .table tbody tr');
      assert(rows.length >= 3, 'Should have epoch history rows');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // SETTINGS PAGE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nSettings Page Tests:');

    await page.click('[data-page="settings"]');
    await page.waitForTimeout(100);

    await test('Shows identity section', async () => {
      const content = await page.textContent('#page-settings');
      assert(content.includes('Identity'), 'Should show identity section');
    });

    await test('Shows SPHINCS+ option', async () => {
      const content = await page.textContent('#page-settings');
      assert(content.includes('SPHINCS+'), 'Should show SPHINCS+ option');
    });

    await test('Shows notification checkboxes', async () => {
      const checkboxes = await page.$$('#page-settings input[type="checkbox"]');
      assert(checkboxes.length >= 4, 'Should have notification checkboxes');
    });

    await test('Has theme buttons', async () => {
      const lightBtn = await page.$('button:has-text("Light")');
      const darkBtn = await page.$('button:has-text("Dark")');
      assert(lightBtn && darkBtn, 'Should have theme buttons');
    });

    await test('Has export buttons', async () => {
      const exportBtn = await page.$('button:has-text("Export Wallet")');
      assert(exportBtn, 'Should have export button');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // WALLET CONNECTION TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nWallet Connection Tests:');

    await test('Connect button exists', async () => {
      const btn = await page.$('#connectBtn');
      assert(btn, 'Connect button should exist');
    });

    await test('Connect button toggles state', async () => {
      await page.click('#connectBtn');
      await page.waitForTimeout(100);
      const text = await page.textContent('#connectBtn');
      assert(text.includes('inter1'), 'Should show truncated address when connected');

      // Toggle back
      await page.click('#connectBtn');
      await page.waitForTimeout(100);
      const text2 = await page.textContent('#connectBtn');
      assert(text2.includes('Connect'), 'Should show Connect when disconnected');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // THEME TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nTheme Tests:');

    await test('Theme toggle works', async () => {
      await page.click('.theme-toggle');
      await page.waitForTimeout(100);
      const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
      assert(theme === 'dark' || theme === 'light', 'Theme should toggle');
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // MOBILE RESPONSIVE TESTS
    // ═══════════════════════════════════════════════════════════════════════════

    console.log('\nMobile Responsive Tests:');

    await test('Mobile nav hidden on desktop', async () => {
      const nav = await page.$('.mobile-nav');
      const isVisible = await nav.isVisible();
      assert(!isVisible, 'Mobile nav should be hidden on desktop');
    });

    await page.setViewportSize({ width: 375, height: 667 }); // iPhone SE
    await page.waitForTimeout(100);

    await test('Sidebar hidden on mobile', async () => {
      const sidebar = await page.$('#sidebar');
      const box = await sidebar.boundingBox();
      assert(box.x < 0, 'Sidebar should be off-screen on mobile');
    });

    await test('Mobile nav visible on mobile', async () => {
      const nav = await page.$('.mobile-nav');
      const isVisible = await nav.isVisible();
      assert(isVisible, 'Mobile nav should be visible on mobile');
    });

    await test('Hamburger menu opens sidebar', async () => {
      // Use page.evaluate since the button may not be fully visible
      await page.evaluate(() => document.querySelector('.hamburger').click());
      await page.waitForTimeout(300);
      const sidebar = await page.$('#sidebar');
      const hasOpenClass = await sidebar.evaluate(el => el.classList.contains('open'));
      assert(hasOpenClass, 'Sidebar should have open class');
    });

    await test('Overlay visible when sidebar open', async () => {
      const overlay = await page.$('.overlay');
      const hasVisibleClass = await overlay.evaluate(el => el.classList.contains('visible'));
      assert(hasVisibleClass, 'Overlay should be visible');
    });

    await test('Clicking overlay closes sidebar', async () => {
      await page.evaluate(() => document.querySelector('.overlay').click());
      await page.waitForTimeout(300);
      const sidebar = await page.$('#sidebar');
      const hasOpenClass = await sidebar.evaluate(el => el.classList.contains('open'));
      assert(!hasOpenClass, 'Sidebar should not have open class');
    });

    // Reset viewport
    await page.setViewportSize({ width: 1280, height: 800 });

  } finally {
    await browser.close();
    server.close();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SUMMARY
  // ═══════════════════════════════════════════════════════════════════════════

  console.log('\n' + '═'.repeat(60));
  console.log(`\n⛅️ Results: ${passed} passed, ${failed} failed\n`);

  if (errors.length > 0) {
    console.log('Failures:');
    errors.forEach(({ name, error }) => {
      console.log(`  - ${name}: ${error}`);
    });
  }

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(e => {
  console.error('Test runner error:', e);
  process.exit(1);
});
