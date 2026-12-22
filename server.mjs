// Local stand-in for Cloudflare: turns Node requests into standard Request objects,
// and serves public/ the way the Workers assets binding would.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { MAX_BODY } from './src/worker.js';

const PORT = Number(process.env.PORT) || 4420;
const root = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// The same headers public/_headers sets on Cloudflare.
const SAFE = { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' };

const ASSETS = {
  async fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname);
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root + sep) || path === '/_headers') return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(file), { headers: { ...SAFE, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  },
};
const env = { ASSETS, HOMEPAGE_URL: process.env.HOMEPAGE_URL, UPWORK_URL: process.env.UPWORK_URL, PUBLIC_URL: process.env.PUBLIC_URL };

createServer(async (req, res) => {
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) { res.writeHead(413, { 'Content-Type': 'application/json' }).end('{"error":"That is too much to save at once."}'); return; }
      chunks.push(chunk);
    }
    const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
    });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    console.error(err);
    res.writeHead(500).end('Server error');
  }
}).listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Vintage inventory demo: http://localhost:${PORT}`));
