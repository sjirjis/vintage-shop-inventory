import { art } from './art.js';
import qrcode from './vendor/qrcode.mjs';

const STATUSES = ['In storage', 'Listed', 'Sold'];
const CHANNELS = ['Etsy', 'eBay', 'Instagram', 'Shop booth'];
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const main = $('#main');
const dialog = $('#dialog');
const wide = matchMedia('(min-width: 900px)');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const itemNo = (n) => `V-${String(n).padStart(4, '0')}`;
const usd = (n) => (n === null || n === undefined ? '—' : `$${Number.isInteger(n) ? n : n.toFixed(2)}`);
const localDay = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const shortDate = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const when = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const slug = (s) => s.toLowerCase().replace(/\s+/g, '-');

let data = null;
const filters = { q: '', status: '', location: '' };
const selected = new Set();
let selecting = false;
const labelOpts = { layout: 'sheet', start: 1 };
let seenAt = 0;
let form = null; // the add or edit form that is open
let drawn = '';

// ---------- talking to the server ----------
async function call(path, body, headers = {}) {
  let res;
  try {
    res = await fetch(path, body === undefined ? { headers } : { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  } catch {
    throw new Error('No connection. Check your signal and try again.');
  }
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) throw Object.assign(new Error(out?.error || 'That did not work. Try again.'), { status: res.status });
  return out;
}

function take(next) {
  data = next;
  for (const n of selected) if (!data.items.some((i) => i.n === n)) selected.delete(n);
  $('#homeLink').href = data.links.home;
  $('#upworkLink').href = data.links.upwork;
  badge();
}

async function change(action, body) {
  const out = await call(`/api/items/${action}`, { today: localDay(), ...body });
  take(out);
  return out.result;
}

async function move(n, fields) {
  try {
    const r = await change('update', { n, fields });
    const item = find(n);
    if (dialog.open) dialog.close();
    render();
    toast(r.changed ? `${itemNo(n)}: ${item.history.at(-1).text}` : 'Already set that way.');
  } catch (err) {
    if (dialog.open) dialog.close();
    toast(err.message, { bad: true });
  }
}

async function poll() {
  if (!data || document.visibilityState !== 'visible') return;
  try {
    const out = await call(`/api/state?rev=${data.rev}`);
    if (out.same || (out.boxId === data.boxId && out.rev <= data.rev)) return;
    take(out);
    if (form) return; // never redraw over something being typed
    render();
    toast('Updated from your other device.');
  } catch (err) {
    if (err.status === 401) toast(err.message, { bad: true });
  }
}
setInterval(poll, 3000);
document.addEventListener('visibilitychange', poll);

// ---------- small pieces ----------
const find = (n) => data.items.find((i) => i.n === Number(n));
const picture = (item) => (item.photo ? `<img class="art photo" src="/api/photo/${item.n}?v=${data.boxId}-${item.photo}" alt="">` : art(item));
const pill = (item) => `<span class="pill ${slug(item.status)}">${esc(item.status)}</span>`;
const where = (item) => (item.status === 'In storage' ? '' : [item.channel, shortDate(item.date)].filter(Boolean).join(' · '));

let toastTimer;
function toast(message, { undo, bad } = {}) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(message)}</span>${undo ? '<button type="button" class="btn small">Undo</button>' : ''}`;
  el.className = bad ? 'bad' : '';
  el.hidden = false;
  if (undo) $('button', el).onclick = () => { el.hidden = true; undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 10_000 : 4000);
}

function qrSvg(text, label) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg class="qr" style="--squares:${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
}

// ---------- list ----------
function matches() {
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  return data.items.filter((i) => {
    if (filters.status && i.status !== filters.status) return false;
    if (filters.location && i.location !== filters.location) return false;
    const all = [itemNo(i.n), i.name, i.description, i.size, i.color, i.material, i.era, i.source, i.cost, i.price, i.location, i.status, i.channel, i.date].join(' ').toLowerCase();
    return words.every((w) => all.includes(w));
  });
}

const tick = (i) => `<input type="checkbox" data-pick="${i.n}" aria-label="Select ${esc(i.name)}"${selected.has(i.n) ? ' checked' : ''}>`;

function results() {
  const items = matches();
  if (!items.length) return `<p class="empty">Nothing matches. <button type="button" class="linkbtn" data-clear>Clear search and filters</button></p>`;
  if (wide.matches) {
    return `<table class="items"><thead><tr><th><input type="checkbox" data-pick-all aria-label="Select all shown"${items.every((i) => selected.has(i.n)) ? ' checked' : ''}></th><th colspan="2">Item</th><th>Stored at</th><th>Status</th><th class="num">Price</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${items.map((i) => `
      <tr data-n="${i.n}"><td>${tick(i)}</td>
      <td class="thumb">${picture(i)}</td>
      <td><a class="name" href="#item/${i.n}">${esc(i.name)}</a><div class="meta"><span class="no">${itemNo(i.n)}</span>${[i.size, i.color, i.era].filter(Boolean).map((v) => ` · ${esc(v)}`).join('')}</div></td>
      <td>${esc(i.location) || '<span class="soft">Not set</span>'}</td>
      <td>${pill(i)}<div class="meta">${esc(where(i))}</div></td>
      <td class="num">${usd(i.price)}</td>
      <td class="num"><button type="button" class="btn small" data-move="${i.n}">Move</button></td></tr>`).join('')}</tbody></table>`;
  }
  return `<ul class="cards">${items.map((i) => `
    <li data-n="${i.n}" class="${selecting ? 'selecting' : ''}">${selecting ? `<label class="pick">${tick(i)}</label>` : ''}
      <a class="card" href="#item/${i.n}"><span class="thumb">${picture(i)}</span>
        <span class="body"><span class="name">${esc(i.name)}</span>
        <span class="meta"><span class="no">${itemNo(i.n)}</span>${i.size ? ` · ${esc(i.size)}` : ''} · <b>${usd(i.price)}</b></span>
        <span class="meta">${pill(i)} ${esc([i.location, i.channel].filter(Boolean).join(' · '))}</span></span></a>
      <button type="button" class="btn small" data-move="${i.n}">Move</button></li>`).join('')}</ul>`;
}

function chips() {
  const count = (s) => data.items.filter((i) => !s || i.status === s).length;
  return ['', ...STATUSES].map((s) => `<button type="button" class="chip" data-status="${s}" aria-pressed="${filters.status === s}">${s || 'All'} <span>${count(s)}</span></button>`).join('');
}

function listBar() {
  const bar = $('#bar');
  if (!data || route().view !== 'items') { bar.innerHTML = ''; return; }
  if (selected.size) {
    bar.innerHTML = `<div class="actionbar"><span><b>${selected.size}</b> selected</span><button type="button" class="btn" data-unselect>Clear</button><a class="btn solid" href="#labels">Print labels</a></div>`;
  } else if (!wide.matches) {
    bar.innerHTML = `<div class="actionbar"><button type="button" class="btn" data-select aria-pressed="${selecting}">${selecting ? 'Done' : 'Select'}</button><a class="btn solid grow" href="#add">+ Add item</a></div>`;
  } else bar.innerHTML = '';
}

function refreshList() {
  $('#results').innerHTML = results();
  $('#chips').innerHTML = chips();
  listBar();
}

function listView() {
  if (filters.location && !data.locations.includes(filters.location)) filters.location = '';
  main.innerHTML = `
    <div class="toolbar">
      <h1>Items</h1>
      <input id="q" type="search" placeholder="Search name, color, source, shelf…" aria-label="Search all fields" value="${esc(filters.q)}">
      <select id="loc" aria-label="Storage location"><option value="">All locations</option>${data.locations.map((l) => `<option${l === filters.location ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <a class="btn" href="/api/export.csv" download>Download spreadsheet</a>
      <a class="btn solid addtop" href="#add">+ Add item</a>
    </div>
    <div class="chips" id="chips" role="group" aria-label="Filter by status"></div>
    <div id="results"></div>`;
  refreshList();
}

// ---------- quick move (dialog and item page) ----------
function mover(item, asking) {
  return `<div class="mover" data-n="${item.n}">
    <h3>Status</h3>
    <div class="seg">${STATUSES.map((s) => `<button type="button" class="chip" data-set="${s}" aria-pressed="${item.status === s}">${s}</button>`).join('')}</div>
    <div class="channels"${asking ? '' : ' hidden'}><p class="soft">Where? <span data-asking></span></p>
      <div class="seg">${CHANNELS.map((c) => `<button type="button" class="chip" data-channel="${c}">${c}</button>`).join('')}</div></div>
    <h3>Stored at</h3>
    <div class="seg">${data.locations.map((l) => `<button type="button" class="chip" data-place="${esc(l)}" aria-pressed="${item.location === l}">${esc(l)}</button>`).join('')}</div>
    <form class="newplace"><input name="place" maxlength="40" placeholder="Somewhere new" aria-label="New storage location"><button class="btn">Move there</button></form>
  </div>`;
}

function openDialog(html) {
  dialog.innerHTML = `<button type="button" class="close" data-close aria-label="Close">×</button>${html}`;
  dialog.showModal();
}

function moveDialog(n) {
  const item = find(n);
  openDialog(`<h2>${esc(item.name)}</h2><p class="meta"><span class="no">${itemNo(item.n)}</span> · ${esc(item.location || 'No location')} · ${esc(item.status)}</p>${mover(item)}`);
}

// ---------- item ----------
function itemView(n) {
  const item = find(n);
  if (!item) { main.innerHTML = '<p class="empty">That item is not in the inventory. <a href="#items">Back to all items</a></p>'; return; }
  const rows = [['Price', usd(item.price)], ['Cost', usd(item.cost)], ['Size', item.size], ['Color', item.color], ['Material', item.material], ['Era', item.era], ['Source', item.source], ['Storage location', item.location], ['Status', [item.status, where(item)].filter(Boolean).join(' · ')]];
  main.innerHTML = `
    <p><a class="back" href="#items">← All items</a></p>
    <div class="itemhead"><div class="big">${picture(item)}</div><div><p class="meta"><span class="no">${itemNo(item.n)}</span> ${pill(item)}</p><h1>${esc(item.name)}</h1><p class="price">${usd(item.price)}</p>
      <div class="actions"><a class="btn" href="#edit/${item.n}">Edit</a><button type="button" class="btn" data-label="${item.n}">Print label</button><button type="button" class="btn danger" data-remove="${item.n}">Remove</button></div></div></div>
    <div class="columns">
      <section class="box"><h2>Quick move</h2>${mover(item)}</section>
      <section class="box"><h2>Details</h2><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v) || '<span class="soft">—</span>'}</dd>`).join('')}</dl>${item.description ? `<p class="desc">${esc(item.description)}</p>` : ''}</section>
      <section class="box"><h2>History</h2><ol class="history">${[...item.history].reverse().map((h) => `<li><span>${esc(h.text)}</span><time>${when(h.at)}</time></li>`).join('')}</ol></section>
    </div>`;
}

async function remove(n) {
  try {
    await change('remove', { n });
    location.hash = '#items';
    toast(`${itemNo(n)} removed.`, { undo: async () => {
      try { await change('restore', { n }); render(); toast(`${itemNo(n)} is back.`); } catch (err) { toast(err.message, { bad: true }); }
    } });
  } catch (err) { toast(err.message, { bad: true }); }
}

// ---------- add and edit ----------
const SAMPLE = { name: 'Teal ceramic planter', description: 'Speckled glaze, drainage hole, no cracks.', size: '6 in', color: 'Teal', material: 'Ceramic', era: '1970s', source: 'Church rummage sale', cost: '3', price: '22', location: 'Shelf B1' };

function formView(n) {
  const item = n ? find(n) : null;
  if (n && !item) { location.hash = '#items'; return; }
  const v = (f) => esc(item?.[f] ?? '');
  const field = (name, label, extra = '') => `<label class="f f-${name}">${label}<input name="${name}" value="${v(name)}" autocomplete="off" ${extra}></label>`;
  main.innerHTML = `
    <p><a class="back" href="${item ? `#item/${item.n}` : '#items'}">← Back</a></p>
    <div class="formhead"><h1>${item ? `Edit ${itemNo(item.n)}` : 'Add an item'}</h1>${item ? '' : '<button type="button" class="btn small" data-sample>Fill with a sample item</button>'}</div>
    <p class="soft">${item ? '' : 'Only the name is required. The item number is given for you.'}</p>
    <form id="form" class="box" novalidate>
      <div class="grid">
        ${field('name', 'Name (required)', 'maxlength="80" required')}
        <div class="f f-photo"><span>Photo (optional)</span><div class="photorow"><div class="preview">${item?.photo ? picture(item) : '<span class="soft">None</span>'}</div>
          <label class="btn small file">Take photo<input type="file" accept="image/*" capture="environment" data-photo></label>
          <label class="btn small file">Choose file<input type="file" accept="image/*" data-photo></label>
          <button type="button" class="linkbtn" data-nophoto${item?.photo ? '' : ' hidden'}>Remove photo</button></div></div>
        ${field('price', 'Price ($)', 'inputmode="decimal" maxlength="12"')}
        ${field('cost', 'Cost ($)', 'inputmode="decimal" maxlength="12"')}
        ${field('size', 'Size', 'maxlength="30"')}
        ${field('color', 'Color', 'maxlength="30"')}
        ${field('material', 'Material', 'maxlength="40"')}
        ${field('era', 'Era', 'maxlength="30" placeholder="e.g. 1960s"')}
        ${field('source', 'Source (where you got it)', 'maxlength="80"')}
        <div class="f f-location"><label for="location">Storage location</label><input id="location" name="location" value="${v('location')}" maxlength="40" list="places" autocomplete="off"><datalist id="places">${data.locations.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
          <div class="seg tight">${data.locations.map((l) => `<button type="button" class="chip" data-fill="${esc(l)}">${esc(l)}</button>`).join('')}</div></div>
        <label class="f">Status<select name="status">${STATUSES.map((s) => `<option${(item?.status || 'In storage') === s ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="f out">Selling channel<select name="channel"><option value="">Not recorded</option>${CHANNELS.map((c) => `<option${item?.channel === c ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
        <label class="f out">Date<input type="date" name="date" value="${v('date') || localDay()}"></label>
        <label class="f f-description">Description<textarea name="description" rows="3" maxlength="600">${v('description')}</textarea></label>
      </div>
      <p class="formerror" role="alert" hidden></p>
      <div class="savebar"><a class="btn" href="${item ? `#item/${item.n}` : '#items'}">Cancel</a><button class="btn solid">${item ? 'Save changes' : 'Add item'}</button></div>
    </form>`;
  const el = $('#form');
  const read = () => Object.fromEntries(new FormData(el));
  form = { el, n: item?.n, photo: null, removePhoto: false, before: read(), read };
  const showOut = () => $$('.out', el).forEach((x) => { x.hidden = el.status.value === 'In storage'; });
  el.status.onchange = showOut;
  showOut();
  $$('[data-photo]', el).forEach((input) => { input.onchange = () => pickPhoto(input); });
  el.onsubmit = save;
}

// Redrawing on a canvas shrinks the picture and leaves camera and location data behind.
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (let side = 720; side >= 240; side = Math.round(side * 0.75)) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.width * scale)), height: Math.max(1, Math.round(img.height * scale)) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.68, 0.55]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length < 105_000) return url;
    }
  }
  throw new Error('too big');
}

async function pickPhoto(input) {
  const file = input.files[0];
  if (!file || !form) return;
  const error = $('.formerror', form.el);
  try {
    form.photo = await shrink(file);
    form.removePhoto = false;
    $('.preview', form.el).innerHTML = `<img class="art photo" src="${form.photo}" alt="Chosen photo">`;
    $('[data-nophoto]', form.el).hidden = false;
    error.hidden = true;
  } catch {
    error.textContent = 'That file could not be read as a picture.';
    error.hidden = false;
  }
  input.value = '';
}

async function save(event) {
  event.preventDefault();
  const current = form;
  const fields = current.read();
  const error = $('.formerror', current.el);
  const button = $('.savebar button', current.el);
  if (!fields.name.trim()) { error.textContent = 'Give the item a name.'; error.hidden = false; current.el.name.focus(); return; }
  if (fields.status === 'In storage') { delete fields.channel; delete fields.date; }
  // When editing, send only what was changed here, so a move made on the other device is not undone.
  const sent = current.n ? Object.fromEntries(Object.entries(fields).filter(([k, val]) => val !== current.before[k])) : fields;
  button.disabled = true;
  error.hidden = true;
  try {
    const r = await change(current.n ? 'update' : 'add', { n: current.n, fields: sent, photo: current.photo, removePhoto: current.removePhoto });
    form = null;
    location.hash = `#item/${r.n}`;
    toast(current.n ? `${itemNo(r.n)} saved.` : `Added as ${itemNo(r.n)}.`);
  } catch (err) {
    error.textContent = `Not saved. ${err.message} What you typed is still here.`;
    error.hidden = false;
    button.disabled = false;
    error.scrollIntoView({ block: 'center' });
  }
}

// ---------- price labels ----------
const PAGE = new CSSStyleSheet();
document.adoptedStyleSheets = [PAGE];

const tagLink = (i) => `${data.publicUrl}/#t=${new URLSearchParams(location.search).has('sampletags') ? `sample.${i.n}.0` : `${data.boxId}.${i.n}.${i.tag}`}`;

const label = (i) => `<div class="label" data-n="${i.n}"><div class="ltext"><span class="lprice">${usd(i.price)}</span><span class="lname">${esc(i.name)}</span><span class="lmeta">${i.size ? `Size ${esc(i.size)}` : '&nbsp;'}</span><span class="lno">${itemNo(i.n)}</span></div>${qrSvg(tagLink(i), `QR code for ${itemNo(i.n)}`)}</div>`;

function pages() {
  const items = data.items.filter((i) => selected.has(i.n));
  const single = labelOpts.layout === 'single';
  PAGE.replaceSync(`@page { size: ${single ? '2in 1in' : '8.5in 11in'}; margin: 0; }`);
  if (!items.length) return '<p class="empty">Tick at least one item to see its label.</p>';
  if (single) return items.map((i) => `<div class="page single">${label(i)}</div>`).join('');
  const cells = [...Array(labelOpts.start - 1).fill(null), ...items];
  let out = '';
  for (let p = 0; p < cells.length; p += 30) {
    out += `<div class="page sheet">${cells.slice(p, p + 30).map((i, k) => `<div class="slot" style="left:${(0.1875 + (k % 3) * 2.75).toFixed(4)}in;top:${(0.5 + Math.floor(k / 3)).toFixed(4)}in">${i ? label(i) : ''}</div>`).join('')}</div>`;
  }
  return out;
}

function preview() {
  const holder = $('#pages');
  if (!holder) return;
  holder.innerHTML = pages();
  holder.style.zoom = 1;
  const page = $('.page', holder);
  if (page) holder.style.zoom = Math.min(labelOpts.layout === 'single' ? 1.6 : 1, holder.parentElement.clientWidth / (page.offsetWidth + 2));
  $('[data-print]').disabled = !page;
  $('#count').textContent = `${selected.size} selected`;
}

function labelsView() {
  main.innerHTML = `
    <div class="noprint"><h1>Price labels</h1>
    <div class="columns labelsetup">
      <section class="box"><h2>1. Items <span class="soft" id="count"></span></h2>
        <div class="actions"><button type="button" class="btn small" data-all="1">All</button><button type="button" class="btn small" data-all="">None</button></div>
        <ul class="picklist">${data.items.map((i) => `<li><label>${tick(i)} <span>${esc(i.name)}</span><b>${usd(i.price)}</b></label></li>`).join('')}</ul></section>
      <section class="box"><h2>2. Label type</h2>
        <label class="radio"><input type="radio" name="layout" value="sheet"${labelOpts.layout === 'sheet' ? ' checked' : ''}><span><b>Sheet of 30</b><small>Letter paper, Avery 5160 size (2⅝ × 1 in)</small></span></label>
        <label class="radio"><input type="radio" name="layout" value="single"${labelOpts.layout === 'single' ? ' checked' : ''}><span><b>One at a time</b><small>2 × 1 in, for a small label printer</small></span></label>
        <label class="f startat"${labelOpts.layout === 'single' ? ' hidden' : ''}>Start at label number (for a partly used sheet)<input type="number" id="start" min="1" max="30" value="${labelOpts.start}" inputmode="numeric"></label>
        <button type="button" class="btn solid" data-print>Print</button>
        <p class="soft small-print">In the print box, pick “Actual size” (100%) and no margins, so labels line up.</p></section>
    </div>
    <h2>Preview</h2></div>
    <div class="previewbox"><div id="pages"></div></div>`;
  preview();
}

// ---------- how it works, tag page, panel, phone ----------
function howView() {
  main.innerHTML = `<article class="box prose"><h1>How it works</h1>
    <ul>
      <li><b>Add things as you sort.</b> Only a name is needed. Each item gets its own number, like V-0007.</li>
      <li><b>Move them in two taps.</b> Change where something is stored, or mark it listed or sold. Every change is kept in the item's history.</li>
      <li><b>Laptop and phone share one list.</b> Press “Open on your phone” and scan the code. A change on one shows on the other within a few seconds.</li>
      <li><b>Print price labels.</b> Each has a QR code. Scanned from a phone that already has the inventory, it opens the item. Anyone else sees only the tag details, not your cost, source or shelf.</li>
      <li><b>Take it anywhere.</b> “Download spreadsheet” gives a file that opens in Google Sheets or Excel.</li>
      <li><b>Put it on the home screen.</b> In Chrome on Android, open the menu and choose “Add to Home screen”. It needs a connection to save.</li>
    </ul>
    <h2>About this demo</h2>
    <ul>
      <li>Each visitor gets a separate inventory, and it is erased after a day.</li>
      <li>A real one would have a private login and regular backups.</li>
      <li>It is <b>not connected</b> to Etsy, eBay or Instagram. The selling channel is recorded by hand.</li>
      <li>There is no online store yet. The same item list could feed one later.</li>
    </ul></article>`;
}

async function tagView(code) {
  const [box, item, t] = code.split('.');
  main.innerHTML = '<p class="soft">Looking up that tag…</p>';
  try {
    const out = await call(`/api/tag?${new URLSearchParams({ box, item, t })}`);
    if (out.mine) { history.replaceState(null, '', `#item/${Number(out.item.n)}`); return start(); }
    const i = out.item;
    main.innerHTML = `<article class="box tagcard">${out.photo ? `<img class="art photo" src="${esc(out.photo)}" alt="">` : art(i)}
      <p class="meta"><span class="no">${itemNo(i.n)}</span>${i.status === 'Sold' ? ' <span class="pill sold">Sold</span>' : ''}</p><h1>${esc(i.name)}</h1><p class="price">${usd(i.price)}</p>
      <dl>${[['Size', i.size], ['Color', i.color], ['Material', i.material], ['Era', i.era]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <p>${esc(i.description)}</p>
      <p class="soft">This is what a price tag shows to someone who scans it. To change items, open the inventory on this phone with “Open on your phone”.</p>
      <a class="btn" href="/">Try the demo inventory</a></article>`;
  } catch (err) {
    main.innerHTML = `<article class="box tagcard"><h1>Tag not found</h1><p>${esc(err.message)}</p><a class="btn" href="/">Try the demo inventory</a></article>`;
  }
}

const newCount = () => data.activity.filter((a) => a.at > seenAt).length;
function badge() {
  const el = $('#badge');
  el.textContent = newCount();
  el.hidden = !newCount() || !$('#panel').hidden;
  if (!$('#panel').hidden) drawPanel();
}
function drawPanel() {
  $('#panel').innerHTML = `<div class="panelhead"><h2>Behind the scenes</h2><button type="button" class="close" data-close-panel aria-label="Close">×</button></div>
    <p class="soft">What the app records on its own, newest first.</p>
    <ol class="history">${data.activity.map((a) => `<li><span>${a.n ? `<a href="#item/${Number(a.n)}">${itemNo(a.n)}</a> ${esc(a.name)}<br>` : ''}<b>${esc(a.text)}</b>${a.auto.map((x) => `<small>Automatic: ${esc(x)}</small>`).join('')}</span><time>${when(a.at)}</time></li>`).join('')}</ol>`;
}
function showPanel(open) {
  $('#panel').hidden = !open;
  $('#panelBtn').setAttribute('aria-expanded', open);
  if (open) { drawPanel(); $('#panel [data-close-panel]').focus(); }
  seenAt = Date.now();
  if (data) badge();
}

function phoneDialog() {
  const local = /\/\/(localhost|127\.0\.0\.1)/.test(data.publicUrl);
  openDialog(`<h2>Open on your phone</h2><p>Point the phone camera at this code. Both devices then show the same inventory.</p>
    <div class="bigqr">${qrSvg(data.link, 'QR code that opens this inventory')}</div>
    <p><input id="link" readonly aria-label="Link to this inventory" value="${esc(data.link)}"></p>
    <p><button type="button" class="btn" data-copy>Copy link</button></p>
    <p class="soft">Keep it private: anyone with this link can see and change this inventory.</p>
    ${local ? '<p class="soft">This copy runs only on this computer, so a phone cannot reach it. The published demo can.</p>' : ''}`);
}

// ---------- routing and events ----------
function route() {
  const [view, n] = location.hash.slice(1).split('/');
  return { view: ['item', 'add', 'edit', 'labels', 'how'].includes(view) ? view : 'items', n: Number(n) || 0 };
}

function render() {
  if (!data) return;
  const { view, n } = route();
  form = null;
  const key = `${view}/${n}`;
  const y = key === drawn ? scrollY : 0;
  drawn = key;
  if (view === 'item') itemView(n);
  else if (view === 'add') formView();
  else if (view === 'edit') formView(n);
  else if (view === 'labels') labelsView();
  else if (view === 'how') howView();
  else listView();
  listBar();
  document.body.dataset.view = view;
  $$('nav a').forEach((a) => (a.dataset.tab === (view === 'labels' || view === 'how' ? view : 'items') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  scrollTo(0, y);
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, a');
  if (!t || !data) return;
  const d = t.dataset;
  const mv = t.closest('.mover');
  if (t.id === 'phoneBtn') phoneDialog();
  else if (t.id === 'panelBtn') showPanel($('#panel').hidden);
  else if (t.id === 'resetBtn') openDialog('<h2>Reset this demo?</h2><p>Your changes are thrown away and the sample items come back.</p><div class="actions"><button type="button" class="btn" data-close>Keep my changes</button><button type="button" class="btn solid" data-reset>Reset</button></div>');
  else if ('reset' in d) call('/api/reset', {}).then((out) => { take(out); dialog.close(); selected.clear(); Object.assign(filters, { q: '', status: '', location: '' }); location.hash = '#items'; render(); toast('Sample items are back.'); }).catch((err) => toast(err.message, { bad: true }));
  else if ('closePanel' in d) { showPanel(false); $('#panelBtn').focus(); }
  else if (t.closest('#panel') && t.tagName === 'A') showPanel(false);
  else if ('close' in d) dialog.close();
  else if ('move' in d) moveDialog(Number(d.move));
  else if (mv && 'set' in d) {
    const item = find(mv.dataset.n);
    if (d.set === 'In storage') move(item.n, { status: d.set });
    else {
      $('.channels', mv).hidden = false;
      $('[data-asking]', mv).textContent = `Marking as ${d.set.toLowerCase()}.`;
      mv.dataset.next = d.set;
      $$('[data-set]', mv).forEach((b) => b.setAttribute('aria-pressed', b === t));
      const skip = $('.channels [data-channel=""]', mv) || $('.channels .seg', mv).appendChild(Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: 'Skip' }));
      skip.dataset.channel = '';
      $('.channels', mv).scrollIntoView({ block: 'nearest' });
    }
  } else if (mv && 'channel' in d) move(Number(mv.dataset.n), { status: mv.dataset.next, ...(d.channel ? { channel: d.channel } : {}) });
  else if (mv && 'place' in d) move(Number(mv.dataset.n), { location: d.place });
  else if ('status' in d) { filters.status = d.status; refreshList(); }
  else if ('clear' in d) { Object.assign(filters, { q: '', status: '', location: '' }); listView(); }
  else if ('select' in d) { selecting = !selecting; refreshList(); }
  else if ('unselect' in d) { selected.clear(); selecting = false; refreshList(); }
  else if ('label' in d) { selected.clear(); selected.add(Number(d.label)); location.hash = '#labels'; }
  else if ('remove' in d) remove(Number(d.remove));
  else if ('sample' in d) { for (const [k, v] of Object.entries(SAMPLE)) form.el.elements[k].value = v; }
  else if ('fill' in d) form.el.elements.location.value = d.fill;
  else if ('nophoto' in d) { form.photo = null; form.removePhoto = true; $('.preview', form.el).innerHTML = '<span class="soft">None</span>'; t.hidden = true; }
  else if ('all' in d) { selected.clear(); if (d.all) data.items.forEach((i) => selected.add(i.n)); $$('[data-pick]').forEach((c) => { c.checked = !!d.all; }); preview(); }
  else if ('print' in d) print();
  else if ('copy' in d) navigator.clipboard.writeText(data.link).then(() => { t.textContent = 'Copied'; }).catch(() => $('#link').select());
});

document.addEventListener('submit', (e) => {
  const mv = e.target.closest('.mover');
  if (!mv) return;
  e.preventDefault();
  const place = e.target.elements.place.value.trim();
  if (place) move(Number(mv.dataset.n), { location: place });
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') { filters.q = t.value; $('#results').innerHTML = results(); }
  else if (t.id === 'start') { labelOpts.start = Math.min(30, Math.max(1, Math.trunc(Number(t.value)) || 1)); preview(); }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'loc') { filters.location = t.value; $('#results').innerHTML = results(); }
  else if (t.name === 'layout') { labelOpts.layout = t.value; $('.startat').hidden = t.value === 'single'; preview(); }
  else if ('pick' in t.dataset || 'pickAll' in t.dataset) {
    const ns = 'pickAll' in t.dataset ? matches().map((i) => i.n) : [Number(t.dataset.pick)];
    for (const n of ns) t.checked ? selected.add(n) : selected.delete(n);
    if (route().view === 'labels') preview(); else refreshList();
  }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#panel').hidden && !dialog.open) { showPanel(false); $('#panelBtn').focus(); } });
wide.addEventListener('change', () => { if (route().view === 'items') render(); });
addEventListener('resize', () => { if (route().view === 'labels') preview(); });

async function start() {
  const hash = location.hash.slice(1);
  if (hash.startsWith('t=')) return tagView(hash.slice(2));
  let joined = false;
  if (hash.startsWith('join=')) {
    // Take the code out of the address bar before doing anything else.
    history.replaceState(null, '', '#items');
    const [box, key] = hash.slice(5).split('.');
    try { await call('/api/join', { key }, { 'X-Inventory': box || '' }); joined = true; } catch (err) { toast(err.message, { bad: true }); }
    data = null;
  }
  try {
    take(await call('/api/state').catch((err) => (err.status === 401 ? call('/api/state') : Promise.reject(err))));
  } catch (err) {
    main.innerHTML = `<p class="empty">${esc(err.message)} <a href="">Reload</a></p>`;
    return;
  }
  if (!seenAt) seenAt = Date.now();
  badge();
  render();
  if (joined) toast('This device now shows the same inventory.');
}

addEventListener('hashchange', () => {
  if (dialog.open) dialog.close();
  if (/^#(t|join)=/.test(location.hash) || !data) start();
  else render();
});
start();
