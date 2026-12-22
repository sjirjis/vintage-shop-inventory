// Starts its own server on port 4420, drives it in a real browser (independent groups side by
// side, each visitor with their own data), then stops the server. TEST_URL = test another address.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = join(root, 'screenshots');
const out = join(root, 'tests', 'out');
mkdirSync(shots, { recursive: true });
mkdirSync(out, { recursive: true });
const LIVE = !!process.env.TEST_URL;
const BASE = (process.env.TEST_URL || 'http://localhost:4420').replace(/\/$/, '');
const UPWORK = 'https://www.upwork.com/freelancers/~01fefd062f114e8558';

if (!LIVE) {
  let busy = false;
  try { await fetch(BASE); busy = true; } catch {}
  if (busy) { console.error('Port 4420 is already in use. Stop that server first.'); process.exit(1); }
}
const server = LIVE ? null : spawn(process.execPath, [join(root, 'server.mjs')], { cwd: root, env: { ...process.env, PORT: '4420', PUBLIC_URL: '' }, stdio: 'inherit' });
const errors = [];
let passed = 0;
const ok = (name) => { passed++; console.log('PASS', name); };
let browser;

async function open({ width = 1440, height = 900, path = '/', ready = '#results', allow, ...more } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, ...more });
  const page = await context.newPage();
  watch(page, allow);
  await page.goto(BASE + path);
  await page.waitForSelector(ready);
  return page;
}
// `allow` lists console messages a test causes on purpose.
function watch(page, allow) {
  page.on('console', (m) => m.type() === 'error' && !allow?.test(m.text()) && errors.push(`${m.text()} ${m.location().url}`));
  page.on('pageerror', (e) => errors.push(String(e)));
}
const state = (page) => page.evaluate(() => fetch('/api/state').then((r) => r.json()));
const item = async (page, n) => (await state(page)).items.find((i) => i.n === n);
const post = (page, path, body) => page.evaluate(async ([path, body]) => {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}, [path, body]);
const go = async (page, hash, selector) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForSelector(selector); };
const toast = (page, pattern) => page.locator('#toast', { hasText: pattern }).waitFor();
const rows = (page) => page.locator('#results [data-n]').evaluateAll((els) => els.filter((e) => e.matches('tr, li')).map((e) => Number(e.dataset.n)));
const noSideScroll = async (page, label) => {
  const [w, win] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(w <= win, `${label}: page is ${w}px wide in a ${win}px window`);
};
const decode = (png) => {
  const { data, width, height } = PNG.sync.read(png);
  return jsQR(new Uint8ClampedArray(data), width, height)?.data;
};
// A real JPEG with a fake camera/location block spliced in, like a phone photo.
async function phonePhoto(page) {
  const b64 = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
    const g = c.getContext('2d');
    for (let i = 0; i < 1600; i += 40) { g.fillStyle = `hsl(${i / 6} 50% 55%)`; g.fillRect(i, 0, 40, 1200); }
    return c.toDataURL('image/jpeg', 0.95).split(',')[1];
  });
  const jpeg = Buffer.from(b64, 'base64');
  const exif = Buffer.from('Exif\0\0GPSLATITUDE-SECRET');
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)]);
}

const FULL = { name: 'Cobalt glass decanter', description: 'With stopper, "no chips".', size: '11 in', color: 'Cobalt blue', material: 'Glass', era: '1960s', source: 'Barn sale on Route 9', cost: '6.50', price: '44', location: 'Shelf C1' };

async function addEditMoveSellRemove() {
  const page = await open({ allow: /status of (400|404|413)/ });
  assert.equal((await rows(page)).length, 14);
  await page.screenshot({ path: join(shots, 'desktop.png') });
  await page.click('a.addtop');
  await page.waitForSelector('#form');
  for (const [k, v] of Object.entries(FULL)) await page.fill(`#form [name=${k}]`, v);
  const photo = await phonePhoto(page);
  await page.setInputFiles('#form input[data-photo]:not([capture])', { name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: photo });
  await page.waitForSelector('.preview img');
  await page.click('.savebar button');
  await toast(page, 'Added as V-0015');
  let it = await item(page, 15);
  for (const [k, v] of Object.entries(FULL)) assert.equal(it[k], k === 'cost' || k === 'price' ? Number(v) : v, k);
  assert.equal(it.status, 'In storage');
  assert(it.photo);
  ok('add with all fields gives the next item number');

  const stored = Buffer.from(await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch('/api/photo/15')).arrayBuffer()))));
  assert(photo.includes('GPSLATITUDE') && !stored.includes('GPSLATITUDE') && !stored.includes('Exif'), 'location data stripped');
  assert(stored.length < 90_000 && stored[0] === 0xff && stored[1] === 0xd8, `photo is ${stored.length} bytes`);
  const size = await page.locator('.itemhead img').evaluate(async (img) => { await img.decode(); return [img.naturalWidth, img.naturalHeight]; });
  assert(Math.max(...size) <= 720, `${size}`);
  const bad = await post(page, '/api/items/update', { n: 15, photo: photo.toString('base64') });
  assert.notEqual(bad.status, 200);
  const exifSmall = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 8, 69, 120, 105, 102, 0, 0, 0xff, 0xda, 0, 0]);
  assert.match((await post(page, '/api/items/update', { n: 15, photo: exifSmall.toString('base64') })).body.error, /location/);
  assert.match((await post(page, '/api/items/update', { n: 15, photo: Buffer.from('<svg/>').toString('base64') })).body.error, /JPEG/);
  ok('photo is shrunk, location data removed, and oversized or non-JPEG uploads refused');

  await page.click('a:has-text("Edit")');
  await page.waitForSelector('#form');
  await page.fill('#form [name=price]', '48');
  await page.fill('#form [name=era]', '1950s');
  await page.click('.savebar button');
  await toast(page, 'saved');
  it = await item(page, 15);
  assert.equal(it.price, 48);
  assert.equal(it.era, '1950s');
  assert(it.history.some((h) => h.text === 'Price changed from $44.00 to $48.00'));
  ok('edit changes the item and records the price change');

  await go(page, 'items', '#results');
  await page.click('tr[data-n="15"] [data-move]');
  await page.click('dialog [data-place="Garage"]');
  await toast(page, 'Moved from Shelf C1 to Garage');
  assert.equal((await item(page, 15)).location, 'Garage');
  ok('move: two taps from the list, history says from and to');

  await page.click('tr[data-n="15"] [data-move]');
  await page.click('dialog [data-set="Listed"]');
  await page.click('dialog [data-channel="Instagram"]');
  await toast(page, 'Listed on Instagram');
  it = await item(page, 15);
  assert.deepEqual([it.status, it.channel], ['Listed', 'Instagram']);
  assert.match(it.date, /^\d{4}-\d{2}-\d{2}$/);
  await go(page, 'item/15', '.mover');
  await page.click('.mover [data-set="Sold"]');
  await page.click('.mover [data-channel="Shop booth"]');
  await toast(page, 'Sold at the shop booth');
  it = await item(page, 15);
  assert.deepEqual([it.status, it.channel], ['Sold', 'Shop booth']);
  assert.deepEqual(it.history.map((h) => h.text).slice(-3), ['Moved from Shelf C1 to Garage', 'Listed on Instagram', 'Sold at the shop booth']);
  await page.fill('.newplace input', 'Car trunk');
  await page.click('.newplace button');
  await toast(page, 'Moved from Garage to Car trunk');
  assert((await state(page)).locations.includes('Car trunk'));
  ok('list on a channel, sell, and type a new location; channel and date recorded');

  await page.click('#panelBtn');
  const panel = await page.locator('#panel').innerText();
  assert.match(panel, /Sold at the shop booth[\s\S]*Listed on Instagram[\s\S]*Moved from Shelf C1[\s\S]*Item number V-0015 assigned/);
  await page.screenshot({ path: join(shots, 'panel.png') });
  await page.keyboard.press('Escape');
  assert(await page.locator('#panel').isHidden());
  ok('Behind the scenes lists each step with its time');

  await page.click('[data-remove="15"]');
  await toast(page, 'V-0015 removed');
  assert.equal(await item(page, 15), undefined);
  await page.click('#toast button');
  await toast(page, 'is back');
  it = await item(page, 15);
  assert(it.photo && it.history.at(-1).text === 'Brought back');
  assert.equal((await page.evaluate(() => fetch('/api/photo/15', { cache: 'no-store' }).then((r) => r.status))), 200);
  ok('remove offers Undo, which brings the item and its photo back');

  await page.click('#resetBtn');
  await page.click('dialog [data-reset]');
  await toast(page, 'Sample items are back');
  assert.equal((await state(page)).items.length, 14);
  assert.equal((await page.evaluate(() => fetch('/api/photo/15', { cache: 'no-store' }).then((r) => r.status))), 404);
  ok('reset restores the sample items and drops photos');
}

async function searchFiltersAndSpreadsheet() {
  const page = await open();
  const search = async (q) => { await page.fill('#q', q); return rows(page); };
  assert.deepEqual(await search('rayon'), [1]);
  assert.deepEqual(await search('V-0008'), [8]);
  assert.deepEqual(await search('auction'), [8, 12]);
  assert.deepEqual(await search('shop booth'), [5, 7]);
  assert.deepEqual(await search('amber estate'), [11]);
  assert.deepEqual(await search('recaned'), [12]);
  assert.equal((await search('zzzz')).length, 0);
  await page.click('[data-clear]');
  await page.click('#chips [data-status="Listed"]');
  assert.deepEqual(await rows(page), [1, 5, 8, 10]);
  await page.selectOption('#loc', 'Shelf B2');
  assert.deepEqual(await rows(page), [5]);
  await page.click('#chips [data-status=""]');
  assert.deepEqual(await rows(page), [5, 6]);
  assert.deepEqual(await page.locator('#chips .chip span').allInnerTexts(), ['14', '7', '4', '3']);
  ok('search covers all fields; status and location filters combine; counts by status');

  const nasty = { name: '=HYPERLINK("http://x","y")', description: 'Line one\nLine two, "quoted"', size: '+1', color: '-red', material: '@cmd', era: '  =2+2', source: '<img src=x onerror=alert(1)>', cost: '1.5', price: '$1,200', location: 'Bin, 9', status: 'Sold', channel: 'eBay', date: '2026-03-04' };
  assert.equal((await post(page, '/api/items/add', { fields: nasty })).status, 200);
  await page.reload();
  await page.waitForSelector('#results');
  assert.equal(await page.locator('main img[src=x]').count(), 0);
  assert.match(await page.locator('tr[data-n="15"]').innerText(), /<img src=x|=HYPERLINK/);
  await go(page, 'item/15', 'dl');
  assert.match(await page.locator('dl').innerText(), /<img src=x onerror=alert\(1\)>/);
  await go(page, 'items', '#results');
  ok('typed text is shown as text, never run');

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('a:has-text("Download spreadsheet")')]);
  const file = join(out, download.suggestedFilename());
  await download.saveAs(file);
  const raw = readFileSync(file);
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM');
  const table = parseCsv(raw.toString('utf8').slice(1));
  assert.deepEqual(table[0], ['Item number', 'Name', 'Description', 'Size', 'Color', 'Material', 'Era', 'Source', 'Cost', 'Price', 'Storage location', 'Status', 'Selling channel', 'Listed or sold date']);
  const { items } = await state(page);
  assert.equal(table.length, items.length + 1);
  const guard = (s) => (/^\s*[=+\-@]/.test(s) ? `'${s}` : s);
  items.forEach((i, k) => {
    const want = [`V-${String(i.n).padStart(4, '0')}`, i.name, i.description, i.size, i.color, i.material, i.era, i.source, i.cost?.toFixed(2) ?? '', i.price?.toFixed(2) ?? '', i.location, i.status, i.channel, i.date].map(guard);
    want.forEach((v, c) => assert.equal(table[k + 1][c], v, `row ${k + 1}, ${table[0][c]}`));
  });
  assert.deepEqual(table.at(-1).slice(1, 7), ['\'=HYPERLINK("http://x","y")', 'Line one\nLine two, "quoted"', "'+1", "'-red", "'@cmd", "'=2+2"]);
  ok('spreadsheet: BOM, every column of every row read back, formula text guarded');
}

function parseCsv(text) {
  const table = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { table.at(-1).push(cell); cell = ''; }
    else if (c === '\r') { table.at(-1).push(cell); cell = ''; table.push([]); i++; }
    else cell += c;
  }
  return table.filter((r) => r.length);
}

async function sharingAndPrivacy() {
  const laptop = await open({ allow: /status of 400/ });
  await laptop.click('#phoneBtn');
  const link = await laptop.inputValue('#link');
  assert.equal(decode(await laptop.locator('.bigqr').screenshot()), link, 'the QR code holds the link');
  assert.match(link, /#join=[0-9a-f]{16}\.[0-9a-f]{32}$/);
  await laptop.screenshot({ path: join(out, 'phone-dialog.png') });
  await laptop.click('dialog .close');
  const phone = await open({ width: 390, height: 844, path: link.slice(link.indexOf('/#')) });
  await toast(phone, 'same inventory');
  assert.equal(new URL(phone.url()).hash, '#items', 'code cleared from the address bar');
  assert.equal((await state(phone)).boxId, (await state(laptop)).boxId);
  const cookie = (await phone.context().cookies())[0];
  assert(cookie.httpOnly && cookie.sameSite === 'Lax' && cookie.secure === BASE.startsWith('https'));
  ok('phone joins through the QR link and the code leaves the address bar');

  await phone.click('li[data-n="2"] [data-move]');
  await phone.click('dialog [data-place="Bin 3"]');
  await laptop.locator('tr[data-n="2"]:has-text("Bin 3")').waitFor({ timeout: 8000 });
  await post(laptop, '/api/items/add', { fields: { name: 'Added on the laptop' } });
  await phone.locator('li:has-text("Added on the laptop")').waitFor({ timeout: 8000 });
  ok('a change on either device shows on the other within a few seconds');

  await phone.click('#bar a:has-text("+ Add item")');
  await phone.fill('#form [name=name]', 'Half typed');
  await post(laptop, '/api/items/update', { n: 3, fields: { location: 'Bin 3' } });
  await phone.waitForTimeout(3600);
  assert.equal(await phone.inputValue('#form [name=name]'), 'Half typed');
  ok('an update from the other device does not wipe a form being typed');

  const stranger = await open({ allow: /status of (401|404|410)/ });
  const [mine, theirs] = [await state(laptop), await state(stranger)];
  assert.notEqual(theirs.boxId, mine.boxId);
  assert.equal(theirs.items.length, 14);
  assert(!theirs.items.some((i) => i.name === 'Added on the laptop'));
  const join_ = await stranger.evaluate((box) => fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Inventory': box }, body: JSON.stringify({ key: '0'.repeat(32) }) }).then((r) => r.status), mine.boxId);
  assert.equal(join_, 410);
  const forged = { Cookie: `inv=${mine.boxId}.${'0'.repeat(32)}` };
  assert.equal((await fetch(`${BASE}/api/state`, { headers: forged })).status, 401);
  assert.equal((await fetch(`${BASE}/api/export.csv`, { headers: forged })).status, 401);
  assert.equal((await fetch(`${BASE}/api/tag?box=${mine.boxId}&item=1&t=00000000`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/export.csv`)).status, 401);
  assert.equal((await state(laptop)).items.length, mine.items.length, 'the forged cookie changed nothing');
  ok('a third visitor, a wrong code or a forged cookie cannot see the inventory');

  const session = (await laptop.context().cookies())[0];
  const foreign = await fetch(`${BASE}/api/reset`, { method: 'POST', headers: { Origin: 'http://elsewhere.example', 'Content-Type': 'application/json', Cookie: `inv=${session.value}` }, body: '{}' });
  assert.equal(foreign.status, 403);
  const huge = await fetch(`${BASE}/api/items/add`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `inv=${session.value}` }, body: JSON.stringify({ fields: { name: 'x'.repeat(300_000) } }) });
  assert.equal(huge.status, 413);
  await post(laptop, '/api/items/add', { fields: { name: 'n'.repeat(500), description: 'd'.repeat(5000) } });
  const long = (await state(laptop)).items.at(-1);
  assert.deepEqual([long.name.length, long.description.length], [80, 600]);
  for (const fields of [{ name: '' }, { name: 'a', price: '-1' }, { name: 'a', status: 'Gone' }, { name: 'a', status: 'Listed', channel: 'Craigslist' }]) {
    assert.equal((await post(laptop, '/api/items/add', { fields })).status, 400);
  }
  const page = await fetch(`${BASE}/`);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert([400, 404].includes((await fetch(`${BASE}/..%2fpackage.json`)).status));
  assert.equal(await laptop.getAttribute('#upworkLink', 'href'), UPWORK);
  assert.match(await laptop.getAttribute('#homeLink', 'href'), LIVE ? /^https:\/\/steven-portfolio\./ : /localhost:4310/);
  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  for (const icon of manifest.icons) assert.equal((await fetch(`${BASE}/${icon.src}`)).status, 200);
  ok('limits, validation, foreign-site requests, headers, links and home-screen files');
}

async function labels() {
  const page = await open();
  await post(page, '/api/items/update', { n: 5, fields: { price: '36.5' } });
  await page.reload();
  await page.waitForSelector('#results');
  await page.check('[data-pick-all]');
  await page.click('#bar a:has-text("Print labels")');
  await page.waitForSelector('.page.sheet');
  await page.screenshot({ path: join(out, 'labels.png'), fullPage: true });
  assert.equal(await page.locator('.page .label').count(), 14);
  const first = page.locator('.label[data-n="5"]');
  assert.match(await first.innerText(), /\$36\.50[\s\S]*Green pressed glass goblets[\s\S]*Size 6 in tall[\s\S]*V-0005/);
  const url = decode(await first.screenshot());
  const { items, boxId } = await state(page);
  assert.equal(url, `${BASE}/#t=${boxId}.5.${items.find((i) => i.n === 5).tag}`);

  const shopper = await open({ width: 390, height: 844, path: url.slice(url.indexOf('/#')), ready: '.tagcard h1' });
  const card = await shopper.locator('main').innerText();
  assert.match(card, /goblets[\s\S]*\$36\.50/);
  assert(!/Estate sale|Shelf B2|Cost/i.test(card), 'private fields are not shown');
  assert.equal((await shopper.context().cookies()).length, 0);
  await noSideScroll(shopper, 'tag');
  await shopper.screenshot({ path: join(out, 'mobile-tag.png') });
  const owner = await page.context().newPage();
  watch(owner);
  await owner.goto(url);
  await owner.waitForSelector('.mover');
  assert.equal(new URL(owner.url()).hash, '#item/5');
  await owner.close();
  ok('label QR decoded from the page: full item for the owner, tag details only for anyone else');

  const printed = await open({ path: '/#t=sample.8.0', ready: '.tagcard h1' });
  assert.match(await printed.locator('main').innerText(), /Brass mushroom lamp[\s\S]*\$95/);
  assert(!/Auction|Garage shelf/.test(await printed.locator('main').innerText()));
  ok('codes on the attached sample sheet open a fixed sample item that never expires');

  await page.fill('#start', '25');
  assert.equal(await page.locator('.page.sheet').count(), 2);
  await page.emulateMedia({ media: 'print' });
  const slots = await page.locator('.page.sheet').evaluateAll((pages) => pages.map((p) => [...p.querySelectorAll('.slot')].map((s) => {
    const a = p.getBoundingClientRect(), b = s.getBoundingClientRect();
    return { x: (b.x - a.x) / 96, y: (b.y - a.y) / 96, w: b.width / 96, h: b.height / 96, full: !!s.firstChild };
  })));
  assert.deepEqual(slots.map((s) => s.length), [30, 8]);
  assert.equal(slots[0].filter((s) => s.full).length, 6);
  slots.forEach((list) => list.forEach((s, k) => {
    const want = [0.1875 + (k % 3) * 2.75, 0.5 + Math.floor(k / 3), 2.625, 1];
    [s.x, s.y, s.w, s.h].forEach((v, j) => assert(Math.abs(v - want[j]) < 0.012, `slot ${k + 1}: ${v} should be ${want[j]}`));
  }));
  const pdf = await readPdf(await page.pdf({ preferCSSPageSize: true, printBackground: true }), join(out, 'labels-from-25.pdf'));
  assert.equal(pdf.length, 2);
  assert.deepEqual(pdf[0].size, [612, 792]);
  const found = pdf.flatMap((p, sheet) => p.text.filter((t) => /^V-\d{4}$/.test(t.str)).map((t) => ({ ...t, sheet })));
  assert.equal(found.length, 14);
  found.forEach((t, k) => {
    const cell = 24 + k, pos = cell % 30;
    assert.equal(t.sheet, Math.floor(cell / 30), t.str);
    assert(Math.abs(t.x - (0.1875 + (pos % 3) * 2.75 + 0.11) * 72) < 1.5, `${t.str} is ${t.x}pt from the left`);
    const top = (0.5 + Math.floor(pos / 3)) * 72;
    assert(t.y > top && t.y < top + 72, `${t.str} is ${t.y}pt from the top, row starts at ${top}`);
  });
  ok('sheet PDF: 2 letter pages from label 25, every label in its 5160 position');

  await page.emulateMedia({ media: null });
  await page.click('[data-all=""]');
  assert(await page.locator('[data-print]').isDisabled());
  await page.check('.picklist [data-pick="1"]');
  await page.check('.picklist [data-pick="8"]');
  await page.check('input[value=single]');
  await page.screenshot({ path: join(out, 'labels-single.png'), fullPage: true });
  const single = await readPdf(await page.pdf({ preferCSSPageSize: true }), join(out, 'labels-single.pdf'));
  assert.deepEqual(single.map((p) => p.size), [[144, 72], [144, 72]]);
  assert(single[1].text.some((t) => t.str === 'V-0008'));
  ok('small-printer PDF: one 2 x 1 in page per label');
}

async function readPdf(buffer, saveAs) {
  writeFileSync(saveAs, buffer);
  const doc = await getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const [, , w, h] = page.view;
    const text = (await page.getTextContent()).items.map((t) => ({ str: t.str, x: t.transform[4], y: h - t.transform[5] }));
    pages.push({ size: [Math.round(w), Math.round(h)], text });
  }
  return pages;
}

async function failedSave() {
  const page = await open({ width: 390, height: 844, allow: /ERR_FAILED|ERR_INTERNET|status of 500/ });
  await page.click('#bar a:has-text("+ Add item")');
  await page.click('.savebar button');
  assert.match(await page.locator('.formerror').innerText(), /name/i);
  await page.click('[data-sample]');
  await page.fill('#form [name=name]', 'Kept after a failure');
  await page.route('**/api/items/add', (route) => route.abort());
  await page.click('.savebar button');
  await page.locator('.formerror:has-text("Not saved. No connection")').waitFor();
  await page.screenshot({ path: join(out, 'mobile-failed-save.png') });
  assert.equal(await page.inputValue('#form [name=name]'), 'Kept after a failure');
  assert.equal(await page.inputValue('#form [name=source]'), 'Church rummage sale');
  await page.unroute('**/api/items/add');
  await page.route('**/api/items/add', (route) => route.fulfill({ status: 500, body: 'oops' }));
  await page.click('.savebar button');
  await page.locator('.formerror:has-text("Not saved")').waitFor();
  assert.equal(await page.inputValue('#form [name=price]'), '22');
  assert.equal((await state(page)).items.length, 14);
  await page.unroute('**/api/items/add');
  await page.click('.savebar button');
  await toast(page, 'Added as V-0015');
  assert.equal((await item(page, 15)).name, 'Kept after a failure');
  ok('a failed save says so and keeps the typed form; saving again works');
}

async function phoneScreens() {
  const page = await open({ width: 390, height: 844, hasTouch: true, isMobile: true });
  await noSideScroll(page, 'list');
  await page.screenshot({ path: join(shots, 'mobile.png') });
  await page.tap('li[data-n="4"] [data-move]');
  await page.screenshot({ path: join(out, 'mobile-move.png') });
  await page.tap('dialog [data-set="Listed"]');
  await page.screenshot({ path: join(out, 'mobile-move-channel.png') });
  await page.tap('dialog [data-channel="eBay"]');
  await toast(page, 'Listed on eBay');
  await page.tap('[data-select]');
  await page.check('li[data-n="1"] [data-pick]');
  await page.check('li[data-n="2"] [data-pick]');
  await noSideScroll(page, 'select');
  await page.screenshot({ path: join(out, 'mobile-select.png') });
  await page.tap('#bar a:has-text("Print labels")');
  await page.waitForSelector('.page');
  await noSideScroll(page, 'labels');
  await page.screenshot({ path: join(out, 'mobile-labels.png'), fullPage: true });
  for (const [hash, ready] of [['item/4', '.mover'], ['edit/4', '#form'], ['add', '#form'], ['how', '.prose']]) {
    await go(page, hash, ready);
    await noSideScroll(page, hash);
    await page.screenshot({ path: join(out, `mobile-${hash.replace('/', '-')}.png`), fullPage: true });
  }
  assert.match(await page.locator('.prose').innerText(), /erased after a day[\s\S]*private login and[\s\S]*not connected[\s\S]*online store/);
  await page.tap('#panelBtn');
  await noSideScroll(page, 'panel');
  await page.screenshot({ path: join(out, 'mobile-panel.png') });
  await page.tap('[data-close-panel]');
  await go(page, 'items', '#results');
  const small = await page.locator('button:visible, a.btn:visible, nav a, select, input[type=search]').evaluateAll((els) => els.map((e) => [e.textContent.trim() || e.tagName, Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 38));
  assert.deepEqual(small, [], 'tap targets');
  ok('390px: two-tap listing, every screen fits without sideways scrolling, big tap targets');
}

try {
  for (let i = 0; ; i++) { try { await fetch(BASE); break; } catch { assert(i < 300, 'server did not start'); await new Promise((r) => setTimeout(r, 100)); } }
  browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }));
  const started = Date.now();
  const results = await Promise.allSettled([addEditMoveSellRemove(), searchFiltersAndSpreadsheet(), sharingAndPrivacy(), labels(), failedSave(), phoneScreens()]);
  for (const r of results) if (r.status === 'rejected') { console.error(r.reason); process.exitCode = 1; }
  if (errors.length) { console.error('Console errors:', errors); process.exitCode = 1; }
  console.log(`${passed} checks passed, ${results.filter((r) => r.status === 'rejected').length} groups failed, ${errors.length} console errors, ${Math.round((Date.now() - started) / 1000)}s.`);
} finally {
  await browser?.close();
  server?.kill();
}
