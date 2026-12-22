// Standard fetch handler (Request in, Response out). No Node-only APIs.
import { config } from './config.js';
import { memoryStore } from './store.js';
import * as inv from './inventory.js';
import { sampleItems } from './sample.js';

export const MAX_BODY = 200_000;
const memory = memoryStore();
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...HEADERS, ...headers } });

export function session(request) {
  const m = /(?:^|;\s*)inv=([0-9a-f]{16})\.([0-9a-f]{32})(?:;|$)/.exec(request.headers.get('Cookie') || '');
  return m ? { id: m[1], key: m[2] } : null;
}
const cookie = (url, value, age = 86_400) => `inv=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;

// Which visitor's storage a request belongs to. null means "a brand new visitor".
export function boxId(request) {
  const url = new URL(request.url);
  const asked = url.pathname === '/api/tag' ? url.searchParams.get('box') : url.pathname === '/api/join' ? request.headers.get('X-Inventory') : null;
  if (asked !== null) return /^[0-9a-f]{16}$/.test(asked) ? asked : '0'.repeat(16);
  return session(request)?.id || null;
}

export const isDynamic = (request) => new URL(request.url).pathname.startsWith('/api/');

function view(box, env, origin) {
  const publicUrl = (env.PUBLIC_URL || origin).replace(/\/$/, '');
  const { home, upwork } = config(env);
  return {
    rev: box.rev, items: box.items, activity: box.activity, locations: inv.locations(box),
    boxId: box.id, publicUrl, link: `${publicUrl}/#join=${box.id}.${box.key}`, links: { home, upwork },
  };
}

const publicFields = ({ n, name, description, size, color, material, era, price, status }) => ({ n, name, description, size, color, material, era, price, status });

// What a price tag's QR code shows to a phone that has not joined: nothing private
// (no cost, source, storage place or history) and no way to change anything.
async function tag(request, env, store, url) {
  const [id, n, token] = ['box', 'item', 't'].map((k) => url.searchParams.get(k) || '');
  if (id === 'sample') { // the labels in the printed sample sheet
    const item = sampleItems(Date.now()).find((i) => i.n === Number(n));
    return item ? json({ item: publicFields(item), mine: false, sample: true }) : json({ error: 'That tag was not found.' }, 404);
  }
  const box = /^[0-9a-f]{16}$/.test(id) ? await store.load(id) : null;
  const item = box?.items.find((i) => i.n === Number(n) && i.tag === token);
  if (!item) return json({ error: 'That item is not there any more. Demo inventories are erased after a day.' }, 404);
  const me = session(request);
  const mine = !!me && me.id === box.id && me.key === box.key;
  let photo = null;
  if (item.photo && !mine) {
    const bytes = await store.photo(id, item.n);
    if (bytes) photo = `data:image/jpeg;base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}`;
  }
  return json({ item: publicFields(item), photo, mine });
}

// `newId` is the id to give a first-time visitor; cloud.js picks it so it matches their storage.
export async function handle(request, env, store, newId) {
  const url = new URL(request.url);
  const path = url.pathname;
  const me = session(request);

  if (request.method === 'POST') {
    // Changes must come from this site's own pages.
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return json({ error: 'Not allowed' }, 403);
    if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'Not allowed' }, 415);
  }
  if (path === '/api/tag' && request.method === 'GET') return tag(request, env, store, url);

  if (path === '/api/join' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) || {};
    const box = await store.load(boxId(request));
    if (!box || box.key !== body.key) return json({ error: 'That link no longer works. Demo inventories are erased after a day.' }, 410);
    if (me?.id !== box.id) {
      box.activity.unshift({ at: Date.now(), n: null, name: '', text: 'Another device joined with your link', auto: [] });
      box.activity.length = Math.min(box.activity.length, 60);
      box.rev += 1;
      await store.save(box.id, box);
    }
    return json({ joined: true }, 200, { 'Set-Cookie': cookie(url, `${box.id}.${box.key}`) });
  }

  let box = me ? await store.load(me.id) : null;
  if (box && box.key !== me.key) return json({ error: 'Reload the page.' }, 401, { 'Set-Cookie': cookie(url, '', 0) });
  let setCookie;
  if (!box) {
    if (!(request.method === 'GET' && path === '/api/state' && !url.searchParams.has('rev'))) return json({ error: 'This demo inventory has been erased. Reload the page for a fresh one.' }, 401);
    box = inv.newBox(newId || me?.id || inv.hex(8));
    await store.save(box.id, box);
    setCookie = cookie(url, `${box.id}.${box.key}`);
  }
  const answer = (extra = {}) => json({ ...view(box, env, url.origin), ...extra }, 200, setCookie ? { 'Set-Cookie': setCookie } : {});

  if (request.method === 'GET') {
    if (path === '/api/state') return Number(url.searchParams.get('rev')) === box.rev ? json({ same: true, rev: box.rev }) : answer();
    if (path === '/api/export.csv') {
      return new Response(inv.csv(box), { headers: { ...HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="tansy-and-tin-inventory.csv"' } });
    }
    const pic = /^\/api\/photo\/(\d{1,6})$/.exec(path);
    if (pic) {
      const bytes = box.items.some((i) => i.n === Number(pic[1]) && i.photo) && await store.photo(box.id, Number(pic[1]));
      if (!bytes) return new Response('Not found', { status: 404, headers: HEADERS });
      return new Response(bytes, { headers: { ...HEADERS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
    }
    return json({ error: 'Not found' }, 404);
  }
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404);

  if (path === '/api/reset') {
    const rev = box.rev;
    box = inv.newBox(box.id, box.key); // same link, so a joined phone stays joined
    box.rev = rev + 1;
    await store.clearPhotos(box.id);
    await store.save(box.id, box);
    return answer({ result: {} });
  }
  const action = /^\/api\/items\/(add|update|remove|restore)$/.exec(path)?.[1];
  if (!action) return json({ error: 'Not found' }, 404);
  const body = (await request.json().catch(() => null)) || {};
  try {
    const { result, photos } = inv.act(box, action, body);
    await store.save(box.id, box, photos);
    return answer({ result });
  } catch (err) {
    if (err instanceof inv.Refused) return json({ error: err.message }, err.status);
    throw err;
  }
}

export default {
  async fetch(request, env) {
    if (!isDynamic(request)) return env.ASSETS.fetch(request);
    try {
      return await handle(request, env, memory);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong in the demo. Try again.' }, 500);
    }
  },
};
