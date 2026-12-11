// Custom cover photos live in IndexedDB (localStorage is too small for hundreds of images).
const DB = 'moviebox-covers';
const ST = 'covers';
const urls = new Map();

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = (db, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(ST, mode);
  const out = fn(t.objectStore(ST));
  t.oncomplete = () => res(out);
  t.onerror = () => rej(t.error);
});

export async function preload() {
  try {
    const db = await open();
    await new Promise((res) => {
      const req = db.transaction(ST).objectStore(ST).openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (c) { urls.set(c.key, URL.createObjectURL(c.value)); c.continue(); } else res();
      };
      req.onerror = () => res();
    });
  } catch {}
}
export async function set(id, blob) {
  const db = await open();
  await tx(db, 'readwrite', (s) => s.put(blob, id));
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.set(id, URL.createObjectURL(blob));
}
export async function del(id) {
  try { const db = await open(); await tx(db, 'readwrite', (s) => s.delete(id)); } catch {}
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
}
export const url = (id) => urls.get(id) || '';

// Shrinks a photo to a small JPEG so 600+ covers stay light.
export function shrink(file, maxH = 480) {
  return new Promise((res, rej) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxH / img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(src);
      c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read image'))), 'image/jpeg', 0.8);
    };
    img.onerror = () => rej(new Error('Could not read image'));
    img.src = src;
  });
}
