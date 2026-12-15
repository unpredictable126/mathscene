const { chromium } = require('playwright');
const sharp = require('sharp');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const b = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--disable-background-networking']
  });
  const buffers = [];
  const delay = [];
  const width = 1000, height = 640;

  try {
    const p = await b.newPage({ offline: true, viewport: { width: 1250, height: 800 }, deviceScaleFactor: 0.8 });

    const snap = async ms => {
      const data = await p.screenshot({ animations: 'disabled' });
      buffers.push(await sharp(data).removeAlpha().raw().toBuffer());
      delay.push(ms);
    };

    const setSlider = async val => {
      await p.locator('.ms-slider').first().fill(String(val));
      await p.locator('.ms-slider').first().dispatchEvent('input');
    };

    // 1. Stationary points sweep (-0.9 -> 0 -> 0.9) ~5.5s
    await p.goto(pathToFileURL(path.join(DOCS, 'examples/stationary-points.html')).href);
    await p.waitForTimeout(150);
    await snap(700);
    for (let x = -0.9; x <= 0.001; x += 0.09) {
      await setSlider(Number(x.toFixed(2)));
      await snap(90);
    }
    await setSlider(0);
    await snap(1400); // Pause at x = 0 ("0 · min" vs "0 · no ext.")
    for (let x = 0.1; x <= 0.85; x += 0.12) {
      await setSlider(Number(x.toFixed(2)));
      await snap(90);
    }
    await snap(600);

    // 2. Epsilon-Delta shrinking ~4.5s
    await p.goto(pathToFileURL(path.join(DOCS, 'examples/epsilon-delta.html')).href);
    await p.waitForTimeout(150);
    await snap(700);
    for (let eps = 0.85; eps >= 0.14; eps -= 0.06) {
      await setSlider(Number(eps.toFixed(2)));
      await snap(110);
    }
    await snap(1200);

    // 3. Taylor Sine order increasing ~5.0s
    await p.goto(pathToFileURL(path.join(DOCS, 'examples/taylor-sine.html')).href);
    await p.waitForTimeout(150);
    for (const n of [1, 1, 3, 5, 7, 9, 11, 13]) {
      await setSlider(n);
      await snap(n === 1 ? 450 : n === 13 ? 1600 : 420);
    }
  } finally {
    await b.close();
  }

  if (buffers.some(f => f.length !== width * height * 3)) {
    throw new Error('Unexpected frame dimensions');
  }
  const output = path.join(DOCS, 'assets/demo.gif');
  const info = await sharp(Buffer.concat(buffers), {
    raw: { width, height: height * buffers.length, channels: 3, pageHeight: height }
  })
    .gif({ loop: 0, delay, effort: 5, dither: 0, colours: 160, interFrameMaxError: 3 })
    .toFile(output);

  const totalMs = delay.reduce((a, b) => a + b, 0);
  console.log({ frames: buffers.length, bytes: info.size, mb: (info.size / 1048576).toFixed(2), totalMs });
  if (info.size >= 3 * 1024 * 1024) {
    throw new Error(`GIF too large: ${info.size} bytes`);
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
