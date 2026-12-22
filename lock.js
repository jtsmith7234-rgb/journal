// lock.js — optional PIN lock. Only a salted PBKDF2-SHA256 hash is stored (never the PIN).
// Note: this gates the UI; it does not encrypt the data in IndexedDB.
import { h, toast, clear } from './util.js';
import * as db from './db.js';

let overlay = null, hiddenAt = 0, cfg = null;
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function hash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' }, key, 256));
}
export const getLock = () => db.get('lock', 'pin');
export async function setPin(pin, timing) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  cfg = { len: pin.length };
  await db.put('lock', { id: 'pin', len: pin.length, salt: b64(salt), hash: await hash(pin, salt), timing });
}
export async function verifyPin(pin) { const l = await getLock(); return !!l && (await hash(pin, unb64(l.salt))) === l.hash; }
export async function setTiming(t) { const l = await getLock(); if (l) { l.timing = t; await db.put('lock', l); } }
export const removePin = () => { cfg = null; return db.del('lock', 'pin'); };

export const isLocked = () => !!overlay;
const waiting = [];
/** Resolves at once when unlocked, otherwise after the right PIN. */
export const whenUnlocked = () => new Promise(r => overlay ? waiting.push(r) : r());

/** Show the lock screen. onReset wipes everything (forgotten PIN). */
export function showLock(onReset) {
  if (overlay) return;
  const app = document.getElementById('app'); app.setAttribute('inert', ''); document.querySelectorAll('.overlay').forEach(o => o.setAttribute('inert', ''));
  let val = '', fails = 0, busy = false;
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' }), msg = h('p', { class: 'pin-msg', role: 'alert' }, '');
  const input = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 6, autocomplete: 'off', id: 'pin-in', 'aria-label': 'PIN', class: 'pin-input' });
  const draw = () => { clear(dots); for (let i = 0; i < Math.max(4, val.length); i++) dots.append(h('span', { class: i < val.length ? 'on' : '' })); };
  const tryPin = async () => {
    if (busy || val.length < 4) return; busy = true;
    if (await verifyPin(val)) { overlay.remove(); overlay = null; app.removeAttribute('inert'); document.querySelectorAll('.overlay').forEach(o => o.removeAttribute('inert')); waiting.splice(0).forEach(fn => fn()); return; }
    fails++; val = ''; input.value = ''; draw(); msg.textContent = 'Incorrect PIN'; busy = false;
    if (fails >= 5) { busy = true; msg.textContent = 'Too many tries. Wait 10 seconds.'; setTimeout(() => { busy = false; fails = 0; msg.textContent = ''; }, 10000); }
  };
  input.addEventListener('input', () => { val = input.value.replace(/\D/g, '').slice(0, 6); input.value = val; draw(); msg.textContent = ''; if (val.length >= 4 && val.length === (cfg?.len || 0)) tryPin(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') tryPin(); });
  overlay = h('div', { class: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'App locked' },
    h('div', { class: 'lock-box' }, h('div', { class: 'lock-icon', 'aria-hidden': 'true' }, '🔒'), h('h1', {}, 'Journal is locked'), h('label', { for: 'pin-in', class: 'sr' }, 'Enter PIN'), dots, input, msg,
      h('button', { class: 'btn primary big', onclick: tryPin }, 'Unlock'),
      h('button', { class: 'btn ghost', onclick: () => onReset() }, 'Forgot PIN? Reset app data')));
  document.body.append(overlay); draw(); setTimeout(() => input.focus(), 50);
}

/** Initialise: lock on open, and lock after returning from background per user timing. */
export async function initLock(onReset) {
  const l = await getLock(); cfg = l ? { len: l.len } : null;
  if (l) showLock(onReset);
  document.addEventListener('visibilitychange', async () => {
    const lock = await getLock(); if (!lock) return;
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); if (lock.timing === 0) showLock(onReset); }
    else if (Date.now() - hiddenAt >= lock.timing * 60000) showLock(onReset);
  });
}
