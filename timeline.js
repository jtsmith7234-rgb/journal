// timeline.js — entries grouped by month, then by the day they are about, "On this day" card, backup banner.
import { h, clear, dateKey, fromKey, monthLabel, fmtLong, fmtDay } from './util.js';
import { hasDay, hasNight } from './about.js';
import { openDay } from './day.js';
import * as db from './db.js';
import { entryCard, anxietyByDay, openEntryDetail, titleOf } from './entry.js';
import { backupBanner } from './backup.js';

const PAGE = 60;
export async function renderTimeline(root) {
  clear(root);
  root.append(h('h1', { class: 'view-title' }, 'Timeline'));
  const banner = await backupBanner(); if (banner) root.append(banner);
  const entries = (await db.all('entries')).sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.createdAt.localeCompare(a.createdAt));
  const F = new Map((await db.all('factors')).filter(f => hasDay(f) || hasNight(f)).map(f => [f.dateKey, f]));
  const anx = await anxietyByDay();
  const refresh = () => renderTimeline(root);
  if (!entries.length && !F.size && !anx.size) { root.append(h('div', { class: 'card center empty' }, h('h2', {}, 'No entries yet'), h('p', { class: 'muted' }, 'Tap New to write your first one.'))); return; }

  // On this day: same day-of-month, earlier month/year
  const today = new Date(), tk = dateKey(today), dom = today.getDate();
  const otd = entries.filter(e => e.dateKey < tk && fromKey(e.dateKey).getDate() === dom);
  if (otd.length) {
    root.append(h('section', { class: 'card otd', 'aria-label': 'On this day' }, h('h3', {}, '🕰 On this day'),
      otd.slice(0, 5).map(e => h('button', { class: 'row-btn', onclick: () => openEntryDetail(e.id, refresh) }, h('span', {}, fmtDay(fromKey(e.dateKey)) + ' ' + e.dateKey.slice(0, 4)), h('strong', {}, titleOf(e))))));
  }
  // every day with anything on it, newest first; the header opens the whole day
  const by = new Map(); entries.forEach(e => (by.get(e.dateKey) || by.set(e.dateKey, []).get(e.dateKey)).push(e));
  const days = [...new Set([...by.keys(), ...F.keys(), ...anx.keys()])].sort().reverse();
  let i = 0, month = ''; const list = h('div'); root.append(list);
  const more = h('button', { class: 'btn block', onclick: () => draw() }, 'Show more');
  function draw() {
    for (let n = 0; i < days.length && n < PAGE; i++) {
      const k = days[i], es = by.get(k) || [], f = F.get(k), mk = k.slice(0, 7);
      if (month !== mk) { month = mk; list.append(h('h2', { class: 'month-h' }, monthLabel(mk))); }
      const bits = [hasNight(f) || es.some(e => e.dream) ? 'sleep' : null, hasDay(f) ? 'factors' : null, anx.has(k) && !es.length ? 'anxiety' : null].filter(Boolean).join(', ');
      list.append(h('button', { class: 'day-h', onclick: () => openDay(k, refresh) }, h('span', {}, fmtLong(fromKey(k))), h('span', { class: 'day-bits' }, bits ? '✓ ' + bits : '', ' ›')));
      es.forEach(e => list.append(entryCard(e, { anx, onOpen: x => openEntryDetail(x.id, refresh) })));
      n += es.length + 1;
    }
    more.remove(); if (i < days.length) root.append(more);
  }
  draw();
}
