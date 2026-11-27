// photos.js — resize/compress photos before storing; cached object URLs for display.
import * as db from './db.js';
import { uid } from './util.js';

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 5000); };
      img.onerror = rej; img.src = url;
    });
  }
}
function render(src, w, h, max, q) {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(b => res(b), 'image/jpeg', q));
}
/** Returns {id, blob (<=1600px JPEG), thumb (~320px JPEG)} */
export async function processPhoto(file) {
  const img = await decode(file);
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  const blob = await render(img, w, h, 1600, 0.82);
  const thumb = await render(img, w, h, 320, 0.7);
  if (img.close) img.close();
  return { id: uid(), blob, thumb };
}
const urls = new Map();
/** Object URL for a stored photo (thumb or full). */
export async function photoUrl(id, thumb = false) {
  const key = id + (thumb ? ':t' : '');
  if (urls.has(key)) return urls.get(key);
  const rec = await db.get('photos', id);
  if (!rec) return null;
  const u = URL.createObjectURL(thumb ? rec.thumb || rec.blob : rec.blob);
  urls.set(key, u); return u;
}
export function blobUrl(b) { return URL.createObjectURL(b); }
