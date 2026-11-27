// timeline.js — entries grouped by month then day, "On this day" card, backup banner.
import { h, clear, dateKey, fromKey, monthLabel, fmtLong, fmtDay } from './util.js';
import * as db from './db.js';
import { entryCard, anxietyByDay, openEntryDetail } from './entry.js';
import { backupBanner } from './backup.js';

const PAGE = 60;
export async function renderTimeline(root) {
  clear(root);
  root.append(h('h1', { class: 'view-title' }, 'Timeline'));
  const banner = await backupBanner(); if (banner) root.append(banner);
  const entries = (await db.all('entries')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const anx = await anxietyByDay();
  const refresh = () => renderTimeline(root);
  if (!entries.length) { root.append(h('div', { class: 'card center empty' }, h('h2', {}, 'No entries yet'), h('p', { class: 'muted' }, 'Tap New to write your first one.'))); return; }

  // On this day: same day-of-month, earlier month/year
  const today = new Date(), tk = dateKey(today), dom = today.getDate();
  const otd = entries.filter(e => e.dateKey < tk && fromKey(e.dateKey).getDate() === dom);
  if (otd.length) {
    root.append(h('section', { class: 'card otd', 'aria-label': 'On this day' }, h('h3', {}, '🕰 On this day'),
      otd.slice(0, 5).map(e => h('button', { class: 'row-btn', onclick: () => openEntryDetail(e.id, refresh) }, h('span', {}, fmtDay(e.createdAt) + ' ' + new Date(e.createdAt).getFullYear()), h('strong', {}, e.title || 'Untitled')))));
  }
  let shown = 0; const list = h('div'); root.append(list);
  const more = h('button', { class: 'btn block', onclick: () => draw() }, 'Show more');
  function draw() {
    const slice = entries.slice(shown, shown + PAGE);
    slice.forEach(e => {
      const mk = e.dateKey.slice(0, 7);
      if (list.dataset.m !== mk) { list.dataset.m = mk; list.dataset.d = ''; list.append(h('h2', { class: 'month-h' }, monthLabel(mk))); }
      if (list.dataset.d !== e.dateKey) { list.dataset.d = e.dateKey; list.append(h('h3', { class: 'day-h' }, fmtLong(fromKey(e.dateKey)))); }
      list.append(entryCard(e, { anx, onOpen: x => openEntryDetail(x.id, refresh) }));
    });
    shown += slice.length; more.remove(); if (shown < entries.length) root.append(more);
  }
  draw();
}
