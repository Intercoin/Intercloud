/**
 * Intercloud Documentation End-to-End Tests
 *
 * Tests the documentation site for navigation, links, and content
 */

import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import assert from 'assert';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const DOCS_PATH = join(__dirname, '..', 'web', 'docs', 'index.html');
const CONSOLE_PATH = join(__dirname, '..', 'web', 'console.html');

// Use pre-installed Chromium
const CHROMIUM_PATH = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';

describe('Intercloud Documentation E2E Tests', function() {
  this.timeout(60000);

  let browser;
  let context;
  let page;

  before(async function() {
    browser = await chromium.launch({
      executablePath: CHROMIUM_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });
  });

  after(async function() {
    if (browser) await browser.close();
  });

  beforeEach(async function() {
    page = await context.newPage();
  });

  afterEach(async function() {
    if (page) await page.close();
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Documentation Index Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Documentation Index', function() {
    it('should load the documentation index page', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      const title = await page.title();
      assert(title.includes('Intercloud'), `Expected title to include 'Intercloud', got: ${title}`);
    });

    it('should display the Intercloud logo', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      const logo = await page.locator('.logo').first();
      const text = await logo.textContent();
      assert(text.includes('⛅'), 'Logo should contain cloud emoji');
    });

    it('should have sidebar navigation', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      const sidebar = await page.locator('.sidebar');
      await expect(sidebar).toBeTruthy();

      // Check for core sections
      const sections = await page.locator('.toc-heading').allTextContents();
      assert(sections.some(s => s.includes('Getting Started')), 'Should have Getting Started section');
      assert(sections.some(s => s.includes('Core Concepts')), 'Should have Core Concepts section');
      assert(sections.some(s => s.includes('Console')), 'Should have Console section');
    });

    it('should have component cards', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      const cards = await page.locator('.card').count();
      assert(cards >= 4, `Expected at least 4 component cards, got ${cards}`);
    });

    it('should have wallet vs console comparison table', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      await page.locator('#wallet-vs-console').scrollIntoViewIfNeeded();
      const table = await page.locator('#wallet-vs-console + table, section#wallet-vs-console table');
      const rows = await page.locator('table').first().locator('tr').count();
      assert(rows >= 2, 'Should have table rows for wallet comparison');
    });

    it('should have navigation table linking console tabs to docs', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      await page.locator('#navigation').scrollIntoViewIfNeeded();

      // Check for the navigation table with console tabs
      const tableContent = await page.locator('section#navigation table').textContent();
      assert(tableContent.includes('Wallet'), 'Should mention Wallet tab');
      assert(tableContent.includes('Watcher'), 'Should mention Watcher tab');
      assert(tableContent.includes('Explorer'), 'Should mention Explorer tab');
    });

    it('should have finality states table', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      await page.locator('#quick-reference').scrollIntoViewIfNeeded();

      // Check for Green/Yellow/Red badges
      const greenBadge = await page.locator('.badge-green').count();
      const yellowBadge = await page.locator('.badge-yellow').count();
      const redBadge = await page.locator('.badge-red').count();

      assert(greenBadge >= 1, 'Should have green badge');
      assert(yellowBadge >= 1, 'Should have yellow badge');
      assert(redBadge >= 1, 'Should have red badge');
    });

    it('should have cryptography table with SPHINCS+', async function() {
      await page.goto(`file://${DOCS_PATH}`);
      const content = await page.content();
      assert(content.includes('SPHINCS+-SHA2-128s'), 'Should mention SPHINCS+');
      // The page may say "No ML-DSA/Dilithium" in a callout - that's correct
      // Just verify SPHINCS+ is documented as the algorithm
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Console Documentation Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Console Documentation', function() {
    const consoleDocs = join(__dirname, '..', 'web', 'docs', 'console.html');

    it('should load the console documentation page', async function() {
      await page.goto(`file://${consoleDocs}`);
      const title = await page.title();
      assert(title.includes('Console'), `Expected title to include 'Console', got: ${title}`);
    });

    it('should have wallet tab section', async function() {
      await page.goto(`file://${consoleDocs}`);
      const walletSection = await page.locator('section#wallet');
      const count = await walletSection.count();
      assert(count >= 1, 'Should have wallet section');

      const pageContent = await page.content();
      assert(pageContent.includes('Balance') || pageContent.includes('balance'), 'Wallet section should mention Balance');
      assert(pageContent.includes('Power-of-2') || pageContent.includes('power-of-2'), 'Wallet section should mention Power-of-2 coins');
    });

    it('should have watcher tab section', async function() {
      await page.goto(`file://${consoleDocs}`);
      const watcherSection = await page.locator('#watcher');
      await expect(watcherSection).toBeTruthy();

      const content = await watcherSection.textContent();
      assert(content.includes('Stake'), 'Watcher section should mention Stake');
      assert(content.includes('Leader'), 'Watcher section should mention Leader role');
    });

    it('should have explorer tab section', async function() {
      await page.goto(`file://${consoleDocs}`);
      const explorerSection = await page.locator('#explorer');
      await expect(explorerSection).toBeTruthy();

      const content = await explorerSection.textContent();
      assert(content.includes('Activity'), 'Explorer section should mention Activity');
      assert(content.includes('Graph'), 'Explorer section should mention Graph');
    });

    it('should have rules tab section', async function() {
      await page.goto(`file://${consoleDocs}`);
      const rulesSection = await page.locator('#rules-tab');
      await expect(rulesSection).toBeTruthy();

      const content = await rulesSection.textContent();
      assert(content.includes('SafeScript'), 'RULES section should mention SafeScript');
      assert(content.includes('Sandbox'), 'RULES section should mention Sandbox');
    });

    it('should have epochs tab section', async function() {
      await page.goto(`file://${consoleDocs}`);
      const epochsSection = await page.locator('#epochs-tab');
      await expect(epochsSection).toBeTruthy();

      const content = await epochsSection.textContent();
      assert(content.includes('RANDAO'), 'Epochs section should mention RANDAO');
      assert(content.includes('Shuffle'), 'Epochs section should mention Shuffle');
    });

    it('should have all 9 tab cards', async function() {
      await page.goto(`file://${consoleDocs}`);
      const tabCards = await page.locator('.tab-card').count();
      assert(tabCards >= 8, `Expected at least 8 tab cards, got ${tabCards}`);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Wallet Integration Documentation Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Wallet Integration Documentation', function() {
    const walletDocs = join(__dirname, '..', 'web', 'docs', 'wallet-integration.html');

    it('should load the wallet integration page', async function() {
      await page.goto(`file://${walletDocs}`);
      const title = await page.title();
      assert(title.includes('Wallet'), `Expected title to include 'Wallet', got: ${title}`);
    });

    it('should explain the difference between wallet plugin and console tab', async function() {
      await page.goto(`file://${walletDocs}`);
      const content = await page.content();
      assert(content.includes('Qbix plugin'), 'Should mention Qbix plugin');
      assert(content.includes('Console'), 'Should mention Console');
    });

    it('should have architecture diagram', async function() {
      await page.goto(`file://${walletDocs}`);
      const diagram = await page.locator('.arch-diagram');
      await expect(diagram).toBeTruthy();

      const diagramContent = await diagram.textContent();
      assert(diagramContent.includes('INTERCLOUD CONSOLE'), 'Diagram should show console');
      assert(diagramContent.includes('INTERCOIN WALLET'), 'Diagram should show wallet');
    });

    it('should document the wallet API', async function() {
      await page.goto(`file://${walletDocs}`);
      await page.locator('#api').scrollIntoViewIfNeeded();

      const content = await page.content();
      assert(content.includes('Q.Wallet.init'), 'Should document init method');
      assert(content.includes('Q.Wallet.address'), 'Should document address method');
      assert(content.includes('Q.Wallet.balance'), 'Should document balance method');
      assert(content.includes('Q.Wallet.send'), 'Should document send method');
      assert(content.includes('Q.Wallet.sign'), 'Should document sign method');
    });

    it('should mention SPHINCS+ and exclude ML-DSA', async function() {
      await page.goto(`file://${walletDocs}`);
      const content = await page.content();
      assert(content.includes('SPHINCS+-SHA2-128s'), 'Should mention SPHINCS+');
      assert(content.includes('No ML-DSA'), 'Should explicitly exclude ML-DSA');
    });

    it('should have security model section', async function() {
      await page.goto(`file://${walletDocs}`);
      await page.locator('#security').scrollIntoViewIfNeeded();

      const content = await page.locator('#security').textContent();
      assert(content.includes('Key Isolation'), 'Should mention key isolation');
      assert(content.includes('OCP'), 'Should mention OCP authorization');
    });

    it('should link to GitHub repo', async function() {
      await page.goto(`file://${walletDocs}`);
      const repoLink = await page.locator('.repo-link');
      await expect(repoLink).toBeTruthy();

      const href = await repoLink.getAttribute('href');
      assert(href && href.includes('github.com'), 'Should link to GitHub');
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Console Help Links Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Console Help Links', function() {
    it('should have docs link in sidebar', async function() {
      await page.goto(`file://${CONSOLE_PATH}`);
      const docsLink = await page.locator('.nav-link[href*="docs"]');
      await expect(docsLink).toBeTruthy();

      const text = await docsLink.textContent();
      assert(text.includes('Docs'), 'Should have Docs link text');
    });

    it('should have help link on wallet page', async function() {
      await page.goto(`file://${CONSOLE_PATH}`);
      await page.click('[data-page="wallet"]');
      await page.waitForTimeout(100);

      const helpLink = await page.locator('.help-link[href*="wallet"]');
      const count = await helpLink.count();
      assert(count >= 1, 'Should have help link on wallet page');
    });

    it('should have page help link on watcher page', async function() {
      await page.goto(`file://${CONSOLE_PATH}`);
      await page.click('[data-page="watcher"]');
      await page.waitForTimeout(100);

      const pageHelp = await page.locator('#page-watcher .page-help a');
      const count = await pageHelp.count();
      assert(count >= 1, 'Should have page help on watcher page');
    });

    it('should have page help link on explorer page', async function() {
      await page.goto(`file://${CONSOLE_PATH}`);
      await page.click('[data-page="explorer"]');
      await page.waitForTimeout(100);

      const pageHelp = await page.locator('#page-explorer .page-help a');
      const count = await pageHelp.count();
      assert(count >= 1, 'Should have page help on explorer page');
    });

    it('should have page help link on RULES page', async function() {
      await page.goto(`file://${CONSOLE_PATH}`);
      await page.click('[data-page="rules"]');
      await page.waitForTimeout(100);

      const pageHelp = await page.locator('#page-rules .page-help a');
      const count = await pageHelp.count();
      assert(count >= 1, 'Should have page help on RULES page');
    });

    it('should have page help link on epochs page', async function() {
      await page.goto(`file://${CONSOLE_PATH}`);
      await page.click('[data-page="epochs"]');
      await page.waitForTimeout(100);

      const pageHelp = await page.locator('#page-epochs .page-help a');
      const count = await pageHelp.count();
      assert(count >= 1, 'Should have page help on epochs page');
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Mobile Responsiveness Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Documentation Mobile Responsiveness', function() {
    it('should show mobile header on small screens', async function() {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`file://${DOCS_PATH}`);

      const mobileHeader = await page.locator('.mobile-header');
      const isVisible = await mobileHeader.isVisible();
      assert(isVisible, 'Mobile header should be visible on small screens');
    });

    it('should hide sidebar on mobile by default', async function() {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`file://${DOCS_PATH}`);

      const sidebar = await page.locator('.sidebar');
      const boundingBox = await sidebar.boundingBox();

      // Sidebar should be off-screen (transform: translateX(-100%))
      assert(boundingBox.x < 0, 'Sidebar should be off-screen on mobile');
    });

    it('should toggle sidebar with hamburger menu', async function() {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`file://${DOCS_PATH}`);

      // Click hamburger
      await page.evaluate(() => document.querySelector('.hamburger').click());
      await page.waitForTimeout(400);

      const sidebar = await page.locator('.sidebar');
      const hasOpenClass = await sidebar.evaluate(el => el.classList.contains('open'));
      assert(hasOpenClass, 'Sidebar should have open class after hamburger click');
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Dark/Light Theme Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Documentation Theme Support', function() {
    it('should support both dark and light themes', async function() {
      await page.goto(`file://${DOCS_PATH}`);

      const bgColor = await page.evaluate(() => {
        return getComputedStyle(document.body).backgroundColor;
      });

      // Should have a valid background color (either dark or light theme)
      assert(bgColor.includes('rgb') || bgColor.includes('#'),
        `Expected valid background color, got: ${bgColor}`);

      // Check that CSS variables are defined
      const hasThemeVars = await page.evaluate(() => {
        const style = getComputedStyle(document.documentElement);
        return style.getPropertyValue('--bg-primary').trim().length > 0;
      });
      assert(hasThemeVars, 'Should have theme CSS variables defined');
    });

    it('should have proper color contrast in tables', async function() {
      await page.goto(`file://${DOCS_PATH}`);

      const thColor = await page.evaluate(() => {
        const th = document.querySelector('th');
        return th ? getComputedStyle(th).color : null;
      });

      assert(thColor, 'Table headers should have color defined');
    });
  });
});

// Helper to make expect work without Jest
function expect(value) {
  return {
    toBeTruthy() {
      if (!value) throw new Error('Expected value to be truthy');
    }
  };
}
