// 访客上传的照片:缩小后存进浏览器的 IndexedDB,只留在本机,不上传到任何地方。

const DB = 'xmas-tree';
const STORE = 'photos';
let dbp = null;
const mem = []; // IndexedDB 不可用时(如隐私模式)退化为仅本次会话有效
let memId = 1;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no idb'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}
const tx = async (mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
  });
};

async function shrink(file, max = 1280) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.86));
}

export async function listPhotos() {
  try {
    const rows = await tx('readonly', (s) => s.getAll());
    return rows.map((r) => ({ id: r.id, blob: r.blob }));
  } catch {
    return mem.slice();
  }
}

export async function addPhotos(files) {
  let added = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    let blob;
    try { blob = await shrink(f); } catch { continue; }
    try {
      await tx('readwrite', (s) => s.add({ blob, added: Date.now() }));
    } catch {
      mem.push({ id: memId++, blob });
    }
    added++;
  }
  return added;
}

export async function removePhoto(id) {
  try { await tx('readwrite', (s) => s.delete(id)); } catch {}
  const i = mem.findIndex((m) => m.id === id);
  if (i >= 0) mem.splice(i, 1);
}
