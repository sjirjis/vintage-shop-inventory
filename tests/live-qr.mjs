// Decodes every label's QR code on a running site: node tests/live-qr.mjs https://address [address inside the codes]
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
const BASE = process.argv[2].replace(/\/$/, '');
const INSIDE = process.argv[3] || BASE;
const b = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }));
let failed = false;
for (const deviceScaleFactor of [1, 2, 3]) {
  const p = await (await b.newContext({ deviceScaleFactor, viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(BASE); await p.waitForSelector('#results');
  await p.check('[data-pick-all]'); await p.click('#bar a:has-text("Print labels")'); await p.waitForSelector('.page.sheet');
  const miss = []; let good = 0;
  for (const l of await p.locator('.page .label').all()) {
    const png = PNG.sync.read(await l.screenshot());
    const got = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
    if (got?.startsWith(INSIDE + '/#t=')) good++; else miss.push(await l.getAttribute('data-n') + ':' + got);
  }
  failed ||= miss.length > 0 || !good;
  const size = await p.locator('.page .label svg').first().evaluate((s) => [s.getBoundingClientRect().width, s.getAttribute('viewBox')]).catch(() => null);
  console.log(`${deviceScaleFactor}x: ${good} read, missed [${miss}] size ${size}`);
}
await b.close();
if (failed) process.exit(1);
