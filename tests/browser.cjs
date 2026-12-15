const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const REVIEW = path.join(ROOT, 'review');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const saveShots = process.argv.includes('--screenshots');
  if (saveShots) fs.mkdirSync(REVIEW, { recursive: true });

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--disable-background-networking']
  });

  const errors = [];
  const track = (page, label) => {
    page.on('pageerror', e => errors.push(`${label}: pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${label}: console.error: ${m.text()}`); });
  };

  try {
    // 1. Check all 8 standalone examples at 1280 and 390
    const exFiles = fs.readdirSync(path.join(DOCS, 'examples')).filter(f => f.endsWith('.html')).sort();
    assert.equal(exFiles.length, 8, 'Expected 8 built examples');

    for (const f of exFiles) {
      const name = f.replace(/\.html$/, '');
      const url = pathToFileURL(path.join(DOCS, 'examples', f)).href;
      for (const [w, h] of [[1280, 820], [390, 844]]) {
        const page = await browser.newPage({ offline: true, viewport: { width: w, height: h } });
        track(page, `${name}@${w}`);
        await page.goto(url);
        await page.waitForTimeout(120);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        assert.equal(overflow, false, `${name}@${w} has horizontal overflow`);
        const svgCount = await page.locator('svg.plot').count();
        assert.ok(svgCount >= 1, `${name}@${w} missing svg.plot`);
        if (saveShots && w === 1280) {
          await page.screenshot({ path: path.join(REVIEW, `${name}-1280.png`), fullPage: true });
        }
        await page.close();
      }
    }

    // 2. Interactive checks: slider, steps, quiz, language toggle, download
    {
      const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 820 }, acceptDownloads: true });
      track(page, 'interactive');
      await page.goto(pathToFileURL(path.join(DOCS, 'examples/stationary-points.html')).href);
      await page.waitForTimeout(120);

      const beforeVal = await page.locator('.measure-number').first().textContent();
      await page.locator('.ms-slider').first().fill('0.5');
      await page.locator('.ms-slider').first().dispatchEvent('input');
      const afterVal = await page.locator('.measure-number').first().textContent();
      assert.notEqual(beforeVal, afterVal, 'Slider did not update slope readout');

      await page.locator('.ms-step-next').click();
      await page.waitForTimeout(450);
      const stepTxt = await page.locator('.ms-steps-count').textContent();
      assert.equal(stepTxt.trim(), '2 / 3');

      await page.locator('.ms-choice').first().click();
      const fb = await page.locator('.ms-quiz-fb').textContent();
      assert.ok(fb.includes('Correct!'));

      await page.locator('.ms-lang').click();
      const zhTitle = await page.locator('.ms-title').textContent();
      assert.ok(zhTitle.includes('驻点'));

      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.ms-download').click()
      ]);
      const dlPath = await dl.path();
      const dlHtml = fs.readFileSync(dlPath, 'utf8');
      assert.ok(!/<script[^>]*\bsrc=|@import|<link[^>]*\bhref="http/.test(dlHtml), 'Downloaded HTML has external refs');
      await page.close();
    }

    // 3. Gallery & Scene viewer
    {
      const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 820 } });
      track(page, 'gallery');
      await page.goto(pathToFileURL(path.join(DOCS, 'index.html')).href);
      await page.waitForTimeout(150);
      const cards = await page.locator('.ex-card').count();
      assert.equal(cards, 8, 'Gallery should show 8 cards');
      if (saveShots) await page.screenshot({ path: path.join(REVIEW, 'gallery-1280.png'), fullPage: true });
      await page.close();
    }

    // 4. Playground: valid preview & invalid error list
    {
      const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 820 } });
      track(page, 'playground');
      await page.goto(pathToFileURL(path.join(DOCS, 'playground.html')).href);
      await page.waitForTimeout(150);
      const okClass = await page.locator('#pg-status').getAttribute('class');
      assert.ok(okClass.includes('ok'), 'Playground should start valid');
      if (saveShots) await page.screenshot({ path: path.join(REVIEW, 'playground-1280.png'), fullPage: true });

      await page.locator('#pg-json').fill('{"mathscene":1,"title":"Bad","component":{"type":"tangent","fn":"sinn(x)","at":"x"}}');
      await page.waitForTimeout(450);
      const errClass = await page.locator('#pg-status').getAttribute('class');
      const errText = await page.locator('#pg-status').textContent();
      assert.ok(errClass.includes('err'), 'Playground should show error');
      assert.ok(errText.includes('component.fn'), 'Playground should show error path');
      await page.close();
    }

    // 5. Touch-only mode: drag SVG then click Reset
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, offline: true });
      const page = await ctx.newPage();
      track(page, 'touch');
      await page.goto(pathToFileURL(path.join(DOCS, 'examples/stationary-points.html')).href);
      await page.waitForTimeout(120);
      const box = await page.locator('svg.plot').first().boundingBox();
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5, { steps: 5 });
      await page.mouse.up();
      await page.locator('.ms-reset').click();
      const valAfterReset = await page.locator('.ms-p-val').first().textContent();
      assert.equal(valAfterReset.trim(), '−0.70');
      await ctx.close();
    }

    if (errors.length > 0) {
      console.error('Browser errors:\n' + errors.join('\n'));
      process.exit(1);
    }
    console.log('All browser tests passed (8 examples, gallery, playground, interactive, touch).');
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
