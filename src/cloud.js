// Entry point on Cloudflare. Each inventory gets its own SQLite-backed Durable Object, so its
// requests run one at a time and nothing is shared between visitors. It erases itself after a day.
import { tourVideo } from './tour-video.js';
import { DurableObject } from 'cloudflare:workers';
import worker, { MAX_BODY, boxId, handle, isDynamic } from './worker.js';

const DAY = 86_400_000;

export class VisitorBox extends DurableObject {
  queue = Promise.resolve();

  fetch(request) {
    const run = this.queue.then(() => this.answer(request));
    this.queue = run.catch(() => {});
    return run;
  }

  async answer(request) {
    const { storage } = this.ctx;
    const store = {
      load: async () => (await storage.get('box')) || null,
      save: async (id, box, photos = { put: [], del: [] }) => {
        if ((await storage.getAlarm()) === null) await storage.setAlarm(Date.now() + DAY);
        for (const n of photos.del) await storage.delete(`photo:${n}`);
        for (const [n, bytes] of photos.put) await storage.put(`photo:${n}`, bytes);
        await storage.put('box', box);
      },
      photo: async (id, n) => (await storage.get(`photo:${n}`)) || null,
      clearPhotos: async () => {
        const keys = [...(await storage.list({ prefix: 'photo:' })).keys()];
        for (const k of keys) await storage.delete(k);
      },
    };
    return handle(request, this.env, store, request.headers.get('X-New-Visitor'));
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

const tooBig = () => Response.json({ error: 'That is too much to save at once.' }, { status: 413 });

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/tour.mp4') return tourVideo(request, env.ASSETS);
    if (!isDynamic(request)) return worker.fetch(request, env);
    let body;
    if (!['GET', 'HEAD'].includes(request.method)) {
      if (Number(request.headers.get('Content-Length')) > MAX_BODY) return tooBig();
      body = await request.arrayBuffer();
      if (body.byteLength > MAX_BODY) return tooBig();
    }
    // The visitor may arrive with no cookie, or with one whose data has already been erased.
    const id = boxId(request) || Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    const headers = new Headers(request.headers);
    headers.set('X-New-Visitor', id);
    try {
      const box = env.VISITORS.get(env.VISITORS.idFromName(id));
      return await box.fetch(new Request(request.url, { method: request.method, headers, body }));
    } catch (err) {
      console.error(err);
      return Response.json({ error: 'Something went wrong in the demo. Try again.' }, { status: 500 });
    }
  },
};
