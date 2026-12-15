const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const THUMBS = path.join(DOCS, 'assets', 'thumbs');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  fs.mkdirSync(THUMBS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--disable-background-networking']
  });
  try {
    const files = fs.readdirSync(path.join(DOCS, 'examples')).filter(f => f.endsWith('.html')).sort();
    for (const f of files) {
      const name = f.replace(/\.html$/, '');
      const page = await browser.newPage({ offline: true, viewport: { width: 720, height: 560 }, deviceScaleFactor: 2 });
      await page.goto(pathToFileURL(path.join(DOCS, 'examples', f)).href);
      await page.waitForTimeout(150);
      const target = name === 'unit-circle'
        ? page.locator('.graph-grid').first()
        : page.locator('.plot-card svg.plot').first();
      await target.screenshot({ path: path.join(THUMBS, `${name}.png`) });
      await page.close();
    }
    console.log(`Generated ${files.length} crisp thumbnails in docs/assets/thumbs/`);
  } finally {
    await browser.close();
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
