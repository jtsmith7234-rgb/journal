// db.js — IndexedDB wrapper. All app data lives here; there is no backend.
const NAME = 'journal-db', VERSION_NUM = 1;
const STORES = {
  entries: { keyPath: 'id', indexes: ['dateKey'] },
  photos: { keyPath: 'id' },            // {id, blob, thumb}
  checkins: { keyPath: 'id', indexes: ['dateKey'] },
  factors: { keyPath: 'dateKey' },
  templates: { keyPath: 'id' },
  savedSearches: { keyPath: 'id' },
  anxietyNotes: { keyPath: 'id' },
  settings: { keyPath: 'key' },
  draft: { keyPath: 'id' },
  lock: { keyPath: 'id' }               // salted PIN hash lives here only
};
let dbp;
export function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION_NUM);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const [n, c] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(n)) continue;
        const s = db.createObjectStore(n, { keyPath: c.keyPath });
        (c.indexes || []).forEach(i => s.createIndex(i, i));
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function store(n, mode = 'readonly') { const db = await open(); return db.transaction(n, mode).objectStore(n); }
export const get = async (n, k) => wrap((await store(n)).get(k));
export const all = async n => wrap((await store(n)).getAll());
export const byIndex = async (n, idx, k) => wrap((await store(n)).index(idx).getAll(k));
// Dated records always carry both dates. dateKey is the index; aboutDate mirrors it.
export function dated(n, v) {
  if (n !== 'entries' && n !== 'checkins' && n !== 'factors') return v;
  v.aboutDate = v.dateKey;
  if (n === 'factors') v.writtenAt = v.dayWrittenAt || v.sleepWrittenAt || v.writtenAt || v.updatedAt || null;
  else v.writtenAt = v.writtenAt || v.createdAt || v.timestamp;
  return v;
}
export async function put(n, v) {
  dated(n, v);
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(n, 'readwrite'); t.objectStore(n).put(v); t.oncomplete = () => res(v); t.onerror = () => rej(t.error); });
}
export async function putMany(n, list) {
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(n, 'readwrite'); const s = t.objectStore(n); list.forEach(v => s.put(dated(n, v))); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
export async function del(n, k) {
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(n, 'readwrite'); t.objectStore(n).delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
export async function clearStore(n) {
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(n, 'readwrite'); t.objectStore(n).clear(); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
/** Delete the whole database (used by "reset app data"). */
export async function destroy() {
  try { (await open()).close(); } catch (e) {}
  dbp = null;
  return new Promise(res => { const r = indexedDB.deleteDatabase(NAME); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}

/* ---- settings: simple key/value rows, cached in memory ---- */
const cache = {};
export async function loadSettings() { (await all('settings')).forEach(r => { cache[r.key] = r.value; }); return cache; }
export const setting = (k, d) => (k in cache ? cache[k] : d);
export async function setSetting(k, v) { cache[k] = v; await put('settings', { key: k, value: v }); }
export function resetSettingsCache() { Object.keys(cache).forEach(k => delete cache[k]); }

/* ---- convenience loaders used by insights/search ---- */
export async function loadAll() {
  const [entries, checkins, factors] = await Promise.all([all('entries'), all('checkins'), all('factors')]);
  return { entries, checkins, factors };
}
export const anxietyOn = () => setting('anxietyEnabled', true);
