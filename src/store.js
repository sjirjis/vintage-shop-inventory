// Per-visitor storage in memory, for the local server. On Cloudflare, src/cloud.js
// provides the same calls on top of a Durable Object.
export function memoryStore(max = 500) {
  const map = new Map();
  return {
    async load(id) {
      const hit = map.get(id);
      if (!hit) return null;
      map.delete(id); map.set(id, hit); // most recently used goes last
      return structuredClone(hit.box);
    },
    async save(id, box, photos = { put: [], del: [] }) {
      const hit = map.get(id) || { photos: new Map() };
      hit.box = structuredClone(box);
      for (const n of photos.del) hit.photos.delete(n);
      for (const [n, bytes] of photos.put) hit.photos.set(n, bytes);
      map.delete(id); map.set(id, hit);
      if (map.size > max) map.delete(map.keys().next().value);
    },
    async photo(id, n) { return map.get(id)?.photos.get(n) || null; },
    async clearPhotos(id) { map.get(id)?.photos.clear(); },
  };
}
