// The inventory rules: validating, changing and exporting. No platform APIs.
import { sampleItems, day } from './sample.js';

export const STATUSES = ['In storage', 'Listed', 'Sold'];
export const CHANNELS = ['Etsy', 'eBay', 'Instagram', 'Shop booth'];
export const LIMITS = { name: 80, description: 600, size: 30, color: 30, material: 40, era: 30, source: 80, location: 40 };
export const MAX_ITEMS = 200;
export const MAX_PHOTOS = 40;
export const MAX_PHOTO_BYTES = 90_000;
const MAX_HISTORY = 20;
const MAX_ACTIVITY = 60;
const MAX_REMOVED = 5;

export class Refused extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export const itemNo = (n) => `V-${String(n).padStart(4, '0')}`;
export const hex = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

export function newBox(id, key = hex(16), now = Date.now()) {
  const items = sampleItems(now).map((item) => ({ ...item, tag: hex(4) }));
  const activity = items.flatMap((i) => i.history.map((h) => ({ at: h.at, n: i.n, name: i.name, text: h.text, auto: [] })))
    .sort((a, b) => b.at - a.at).slice(0, MAX_ACTIVITY);
  return { id, key, rev: 1, createdAt: now, nextN: items.length + 1, items, removed: [], activity };
}

const clean = (value, max, multiline) => String(value ?? '')
  .replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]+/g, multiline ? '' : ' ')
  .trim().slice(0, max);

function money(value, label) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(String(value).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 999_999) throw new Refused(`${label} should be a number from 0 to 999999.`);
  return Math.round(n * 100) / 100;
}

const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && day(Date.parse(s)) === s;

// Copies the fields that were sent onto a draft of the item, then applies the status rules.
function apply(item, input, today) {
  const next = { ...item };
  for (const [field, max] of Object.entries(LIMITS)) {
    if (field in input) next[field] = clean(input[field], max, field === 'description');
  }
  if (!next.name) throw new Refused('Give the item a name.');
  if ('cost' in input) next.cost = money(input.cost, 'Cost');
  if ('price' in input) next.price = money(input.price, 'Price');
  if ('status' in input) {
    if (!STATUSES.includes(input.status)) throw new Refused('Pick a status from the list.');
    next.status = input.status;
  }
  if (next.status === 'In storage') { next.channel = ''; next.date = ''; return next; }
  if ('channel' in input) {
    if (input.channel && !CHANNELS.includes(input.channel)) throw new Refused('Pick a selling channel from the list.');
    next.channel = input.channel || '';
  }
  if (input.date) {
    if (!validDate(input.date)) throw new Refused('That date is not valid.');
    next.date = input.date;
  } else if (next.status !== item.status || !next.date) {
    next.date = validDate(today) ? today : day(Date.now());
  }
  return next;
}

const on = (status, channel) => {
  const verb = status === 'Sold' ? 'Sold' : 'Listed';
  if (!channel) return verb;
  return channel === 'Shop booth' ? `${verb} at the shop booth` : `${verb} on ${channel}`;
};
const usd = (n) => (n === null ? 'no price' : `$${n.toFixed(2)}`);

function changes(before, after) {
  const lines = [];
  if (before.location !== after.location) {
    lines.push(!before.location ? `Put in ${after.location}` : !after.location ? `Taken out of ${before.location}` : `Moved from ${before.location} to ${after.location}`);
  }
  if (before.status !== after.status || before.channel !== after.channel) {
    lines.push(after.status === 'In storage' ? 'Back in storage' : on(after.status, after.channel));
  }
  if (before.price !== after.price) lines.push(`Price changed from ${usd(before.price)} to ${usd(after.price)}`);
  if (['name', 'description', 'size', 'color', 'material', 'era', 'source', 'cost'].some((f) => before[f] !== after[f])
    || (before.date !== after.date && before.status === after.status)) lines.push('Details edited');
  return lines;
}

function record(box, item, texts, auto = []) {
  const at = Date.now();
  for (const text of texts) item.history.push({ at, text });
  item.history = item.history.slice(-MAX_HISTORY);
  box.activity.unshift({ at, n: item.n, name: item.name, text: texts.join('. '), auto });
  box.activity.length = Math.min(box.activity.length, MAX_ACTIVITY);
}

export const find = (box, n) => {
  const item = box.items.find((i) => i.n === Number(n));
  if (!item) throw new Refused('That item is no longer in the inventory.', 404);
  return item;
};

// Accepts only a small JPEG with no camera or location data in it.
export function photoBytes(data) {
  if (typeof data !== 'string' || data.length > MAX_PHOTO_BYTES * 1.4) throw new Refused('That photo is too large.', 413);
  let binary;
  try { binary = atob(data.replace(/^data:image\/jpeg;base64,/, '')); } catch { throw new Refused('That photo could not be read.'); }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  if (bytes.length > MAX_PHOTO_BYTES) throw new Refused('That photo is too large.', 413);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Refused('Photos must be JPEG pictures.');
  // Walk the header segments; APP1 is where location and camera details live.
  for (let i = 2; i + 3 < bytes.length && bytes[i] === 0xff && bytes[i + 1] !== 0xda;) {
    if (bytes[i + 1] === 0xe1) throw new Refused('That photo still carries camera or location details.');
    i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
  }
  return bytes;
}

function setPhoto(box, item, input, photos) {
  if (input.photo) {
    const bytes = photoBytes(input.photo);
    const used = [...box.items, ...box.removed].filter((i) => i.photo && i.n !== item.n).length;
    if (used >= MAX_PHOTOS) throw new Refused(`This demo holds ${MAX_PHOTOS} photos. Remove one first.`, 409);
    item.photo = box.rev + 1;
    photos.put.push([item.n, bytes]);
    return [`Photo saved (${Math.max(1, Math.round(bytes.length / 1024))} KB, no location data)`];
  }
  if (input.removePhoto && item.photo) { item.photo = 0; photos.del.push(item.n); return ['Photo removed']; }
  return [];
}

// Each action returns { result, photos } and only touches the box once everything has passed.
export function act(box, action, body) {
  const photos = { put: [], del: [] };
  const input = body.fields && typeof body.fields === 'object' ? body.fields : {};
  let result;
  if (action === 'add') {
    if (box.items.length >= MAX_ITEMS) throw new Refused(`This demo holds ${MAX_ITEMS} items. Remove one first.`, 409);
    const blank = { n: box.nextN, name: '', description: '', size: '', color: '', material: '', era: '', source: '', cost: null, price: null, location: '', status: 'In storage', channel: '', date: '', history: [], photo: 0, tag: hex(4) };
    const item = apply(blank, input, body.today);
    const photoLines = setPhoto(box, item, body, photos);
    box.items.push(item);
    box.nextN += 1;
    const texts = ['Added', ...(item.status === 'In storage' ? [] : [on(item.status, item.channel)]), ...photoLines.map(() => 'Photo added')];
    record(box, item, texts, [`Item number ${itemNo(item.n)} assigned`, ...photoLines, ...(item.date ? [`Date noted: ${item.date}`] : [])]);
    result = { n: item.n };
  } else if (action === 'update') {
    const before = find(box, body.n);
    const item = apply(before, input, body.today);
    const lines = changes(before, item);
    const photoLines = setPhoto(box, item, body, photos);
    if (photoLines.length) lines.push(body.photo ? 'Photo added' : 'Photo removed');
    if (lines.length) {
      box.items[box.items.indexOf(before)] = item;
      const auto = [...photoLines];
      if (item.date && item.date !== before.date) auto.push(`Date noted: ${item.date}`);
      record(box, item, lines, auto);
    }
    result = { n: item.n, changed: lines.length > 0 };
  } else if (action === 'remove') {
    const item = find(box, body.n);
    box.items.splice(box.items.indexOf(item), 1);
    box.removed.push(item);
    while (box.removed.length > MAX_REMOVED) { const old = box.removed.shift(); if (old.photo) photos.del.push(old.n); }
    record(box, item, ['Removed']);
    result = { n: item.n };
  } else if (action === 'restore') {
    const item = box.removed.find((i) => i.n === Number(body.n));
    if (!item) throw new Refused('That item can no longer be brought back.', 404);
    if (box.items.length >= MAX_ITEMS) throw new Refused('The inventory is full.', 409);
    box.removed.splice(box.removed.indexOf(item), 1);
    box.items.push(item);
    box.items.sort((a, b) => a.n - b.n);
    record(box, item, ['Brought back']);
    result = { n: item.n };
  } else throw new Refused('Not found', 404);
  if (result.changed !== false) box.rev += 1;
  return { result, photos };
}

export const locations = (box) => [...new Set(box.items.map((i) => i.location).filter(Boolean))].sort((a, b) => a.localeCompare(b));

// Text a spreadsheet would treat as a formula gets a leading apostrophe.
const cell = (value) => {
  let s = String(value ?? '');
  if (/^\s*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const CSV_HEADER = ['Item number', 'Name', 'Description', 'Size', 'Color', 'Material', 'Era', 'Source', 'Cost', 'Price', 'Storage location', 'Status', 'Selling channel', 'Listed or sold date'];

export function csv(box) {
  const rows = box.items.map((i) => [itemNo(i.n), i.name, i.description, i.size, i.color, i.material, i.era, i.source,
    i.cost === null ? '' : i.cost.toFixed(2), i.price === null ? '' : i.price.toFixed(2), i.location, i.status, i.channel, i.date]);
  return `\ufeff${[CSV_HEADER, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
