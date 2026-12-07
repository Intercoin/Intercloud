/**
 * Playwright E2E tests for Intercloud Web UI
 * Uses system pre-installed Playwright
 */

// Use dynamic import for playwright to handle both global and local installs
let chromium;
try {
  chromium = (await import('playwright')).chromium;
} catch {
  // Fallback to global install path
  chromium = (await import('/home/claude/.npm-global/lib/node_modules/playwright/index.mjs')).chromium;
}

const BASE_URL = 'http://localhost:8585';

async function runTests() {
  console.log('🧪 Starting Intercloud E2E tests...\n');

  let passed = 0;
  let failed = 0;

  // Test 1: API Status endpoint
  try {
    const res = await fetch(`${BASE_URL}/api/status`);
    const data = await res.json();
    if (data.crypto === 'SPHINCS+-SHA2-128s' && data.status === 'running') {
      console.log('✅ API /status returns correct data');
      passed++;
    } else {
      throw new Error(`Unexpected data: ${JSON.stringify(data)}`);
    }
  } catch (e) {
    console.log('❌ API /status test failed:', e.message);
    failed++;
  }

  // Test 2: API Info endpoint
  try {
    const res = await fetch(`${BASE_URL}/api/info`);
    const data = await res.json();
    if (data.currency === 'Intercoin X' && data.symbol === '❖' && data.sigSize === 7856) {
      console.log('✅ API /info returns correct currency details');
      passed++;
    } else {
      throw new Error(`Unexpected data: ${JSON.stringify(data)}`);
    }
  } catch (e) {
    console.log('❌ API /info test failed:', e.message);
    failed++;
  }

  // Browser tests
  const browser = await chromium.launch();
  const page = await browser.newPage();

  // Test 3: Web UI renders correctly
  try {
    await page.goto(BASE_URL);

    // Check title
    const title = await page.title();
    if (title !== 'Intercoin X ❖') {
      throw new Error(`Wrong title: ${title}`);
    }

    // Check logo
    const logo = await page.locator('.logo').textContent();
    if (logo !== '❖') {
      throw new Error(`Wrong logo: ${logo}`);
    }

    // Check heading
    const heading = await page.locator('h1').textContent();
    if (heading !== 'Intercoin X') {
      throw new Error(`Wrong heading: ${heading}`);
    }

    // Check buttons exist
    const receiveBtn = await page.locator('button:has-text("Receive")').isVisible();
    const sendBtn = await page.locator('button:has-text("Send")').isVisible();
    if (!receiveBtn || !sendBtn) {
      throw new Error('Buttons not visible');
    }

    // Check SPHINCS+ mention
    const statusText = await page.locator('.status').textContent();
    if (!statusText.includes('SPHINCS+')) {
      throw new Error(`Status missing SPHINCS+: ${statusText}`);
    }

    console.log('✅ Web UI displays correctly with all elements');
    passed++;
  } catch (e) {
    console.log('❌ Web UI display test failed:', e.message);
    failed++;
  }

  // Test 4: Address generation
  try {
    await page.goto(BASE_URL);

    // Wait for address to be generated
    await page.waitForFunction(() => {
      const addr = document.getElementById('address');
      return addr && addr.textContent.startsWith('inter1');
    }, { timeout: 5000 });

    const address = await page.locator('#address').textContent();
    if (!/^inter1[a-f0-9]{32}$/.test(address)) {
      throw new Error(`Invalid address format: ${address}`);
    }

    console.log('✅ Address is generated on page load');
    passed++;
  } catch (e) {
    console.log('❌ Address generation test failed:', e.message);
    failed++;
  }

  // Test 5: Take a screenshot of the UI
  try {
    await page.goto(BASE_URL);
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'test/screenshot.png', deviceScaleFactor: 2 });
    console.log('✅ Screenshot captured: test/screenshot.png');
    passed++;
  } catch (e) {
    console.log('❌ Screenshot test failed:', e.message);
    failed++;
  }

  await browser.close();

  console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(e => {
  console.error('Test suite error:', e);
  process.exit(1);
});
