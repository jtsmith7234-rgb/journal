// about.js — the date rules. Every record has two dates:
//   writtenAt  the real moment it was written
//   aboutDate  the day it describes (mirrored in dateKey, which the database indexes)
// Sleep is filed under the wake-up date. Day factors and recaps are filed under the day they describe.
import { h, dateKey, fromKey, addDays, toast } from './util.js';
import * as db from './db.js';

export const has = v => v !== null && v !== undefined;
export const DAY_KEYS = ['mood', 'energy', 'workStress', 'homeStress', 'alcohol', 'alcoholDetail', 'caffeineCups', 'caffeineAfter2pm', 'exercise', 'skippedMeals', 'lateScreens', 'anxiety'];
const NIGHT_KEYS = ['bed', 'wake', 'quality', 'wakings', 'type', 'energy', 'text'];
export const hasDay = f => !!f && (DAY_KEYS.some(k => has(f[k])) || Object.values(f.custom || {}).some(has));
export const hasNight = f => !!f && (has(f.sleepHrs) || NIGHT_KEYS.some(k => has(f.night?.[k])));
export const isEmptyLog = f => !hasDay(f) && !hasNight(f) && !f.alcoholNote;
export const isNote = e => e.kind === 'note';
export const writtenOf = r => r.writtenAt || r.createdAt || r.timestamp || r.updatedAt || null;

export const yesterdayKey = () => dateKey(addDays(new Date(), -1));
export const dayBefore = k => dateKey(addDays(fromKey(k), -1));
/** "Monday, Dec 21" (with the year when it is not this year) */
export const aboutText = k => { const d = fromKey(k); return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };
export const shortDay = k => fromKey(k).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
/** "Yesterday" | "Today" | "Sat, Dec 19" */
export const dayWord = k => k === dateKey() ? 'Today' : k === yesterdayKey() ? 'Yesterday' : shortDay(k);
/** "Yesterday’s factors (Mon, Dec 21)" */
export const possessive = (k, what) => k === dateKey() || k === yesterdayKey() ? `${dayWord(k)}’s ${what} (${shortDay(k)})` : `${what[0].toUpperCase() + what.slice(1)} for ${shortDay(k)}`;
export const writtenText = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "written Dec 22, 8:38 AM", or null when written on the day it is about */
export const writtenLine = r => { const w = writtenOf(r); return w && dateKey(w) !== r.dateKey ? 'written ' + writtenText(w) : null; };

export const dateDiffers = (iso, k) => dateKey(iso) !== k;

export const clock = d => { d = new Date(d); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
export const at = (k, hhmm) => { const d = fromKey(k), [H, M] = hhmm.split(':').map(Number); d.setHours(H, M, 0, 0); return d; };
export const RECAP_TIME = '21:00';

/* ---------- which day needs logging ---------- */
export const isLogged = (all, k) => all.factors.some(f => f.dateKey === k && hasDay(f)) || all.entries.some(e => e.dateKey === k && !isNote(e));
/** The day a recap is about right now: yesterday until it is logged, then today. */
export async function targetDay(all) {
  const today = dateKey(), y = yesterdayKey();
  if (db.setting('logTodayInstead') === today) return today;
  all = all || await db.loadAll();
  const started = [...all.entries, ...all.checkins, ...all.factors].some(r => r.dateKey <= y);
  return started && !isLogged(all, y) ? y : today;
}

/* ---------- sleep, including dreams saved inside entries by older versions ---------- */
export function nightOf(f, entries = []) {
  if (f?.night?.own) return f.night;
  const old = entries.map(e => e.dream).filter(Boolean);
  const n = Object.assign({}, ...old, f?.night || {});
  const texts = [...new Set([...old.map(d => d.text), f?.night?.text].filter(Boolean))];
  if (texts.length) n.text = texts.join('\n\n');
  return Object.keys(n).length ? n : null;
}

/* ---------- moving things to another day ---------- */
export function timeFor(e, to) {
  const w = writtenOf(e);
  if (isNote(e)) return clock(e.createdAt);
  if (w && dateKey(w) === to) return clock(w);
  return to < dateKey() ? RECAP_TIME : clock(e.createdAt);
}
/** A dream saved inside an entry belongs to that morning, so it stays when the entry moves. */
export async function detachDream(e) {
  if (!e.dream) return;
  const f = (await db.get('factors', e.dateKey)) || { dateKey: e.dateKey, custom: {} };
  f.night = { ...nightOf(f, [e]), own: true };
  f.updatedAt = new Date().toISOString();
  await db.put('factors', f);
}
export async function moveEntry(e, to, hhmm) {
  if (e.dateKey === to) return e;
  const rec = { ...e, writtenAt: writtenOf(e), dateKey: to, createdAt: at(to, hhmm || timeFor(e, to)).toISOString(), updatedAt: new Date().toISOString() };
  if (e.dream) { await detachDream(e); delete rec.dream; }
  await db.put('entries', rec);
  if (e.checkinId) {
    const c = await db.get('checkins', e.checkinId);
    if (c) await db.put('checkins', { ...c, writtenAt: writtenOf(c), dateKey: to, timestamp: at(to, clock(c.timestamp)).toISOString(), updatedAt: rec.updatedAt });
  }
  return rec;
}
/** Move only the sleep half or only the day half of a daily record. Never overwrites. */
export async function moveLog(from, to, half) {
  const night = half === 'night', test = night ? hasNight : hasDay;
  const a = await db.get('factors', from), b = (await db.get('factors', to)) || { dateKey: to, custom: {} };
  if (!a || test(b) || from === to) return false;
  const keys = night ? ['sleepHrs', 'night', 'sleepWrittenAt'] : [...DAY_KEYS, 'alcoholNote', 'dayWrittenAt', 'custom'];
  if (!night && !a.dayWrittenAt) a.dayWrittenAt = writtenOf(a);
  if (night && !a.sleepWrittenAt) a.sleepWrittenAt = writtenOf(a);
  keys.forEach(k => { if (has(a[k])) b[k] = a[k]; delete a[k]; });
  a.custom = a.custom || {}; b.custom = b.custom || {};
  a.updatedAt = b.updatedAt = new Date().toISOString();
  await db.put('factors', b);
  if (isEmptyLog(a)) await db.del('factors', from); else await db.put('factors', a);
  return true;
}

/* ---------- shared controls ---------- */
export const aboutButton = (k, onclick) => h('button', { type: 'button', class: 'about-btn', onclick, 'aria-label': `About ${aboutText(k)}. Change date` }, 'About: ', h('strong', {}, aboutText(k)), h('span', { class: 'about-ch' }, 'Change'));
/** Small date picker. Resolves to a YYYY-MM-DD key, or null. */
export function pickDay(current, title = 'Which day is this about?') {
  return new Promise(res => {
    const today = dateKey(), done = v => { m.remove(); res(v); };
    const keys = [...new Set([dayBefore(current), yesterdayKey(), today])].filter(k => k !== current && k <= today).sort().reverse();
    const input = h('input', { type: 'date', max: today, value: current, 'aria-label': 'Other date' });
    const m = h('div', { class: 'modal-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: ev => { if (ev.target === m) done(null); } },
      h('div', { class: 'modal card' }, h('h3', {}, title), h('p', { class: 'muted small' }, 'Now: ' + aboutText(current)),
        keys.map(k => h('button', { type: 'button', class: 'btn block', onclick: () => done(k) }, k === today || k === yesterdayKey() ? `${dayWord(k)} (${shortDay(k)})` : shortDay(k))),
        h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Other date'), input),
        h('div', { class: 'row end gap' }, h('button', { type: 'button', class: 'btn', onclick: () => done(null) }, 'Cancel'),
          h('button', { type: 'button', class: 'btn primary', onclick: () => { if (!input.value) return; if (input.value > today) return toast('Pick today or earlier'); done(input.value === current ? null : input.value); } }, 'Use this date'))));
    document.body.append(m);
  });
}

/** One-time, additive: gives older records both dates. Nothing is moved and no existing value changes. */
export async function addDates() {
  if (db.setting('aboutV1')) return;
  for (const s of ['entries', 'checkins', 'factors']) await db.putMany(s, (await db.all(s)).filter(r => !r.aboutDate || !r.writtenAt));
  await db.setSetting('aboutV1', true);
}
