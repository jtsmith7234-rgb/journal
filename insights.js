// insights.js — general insights (mood trend, calendar, mood by tag, streak) + anxiety sub-tab.
import { h, clear, dateKey, fromKey, addDays, avg, round1, moodColor, MOODS, monthLabel } from './util.js';
import * as db from './db.js';
import { renderAnxiety, openDay } from './anxinsights.js';
import { renderNotes } from './anxiety.js';
import { openMonthlyPicker } from './report.js';

let sub = 'general', trendMode = 'weekly', calMonth = new Date();

export async function renderInsights(root) {
  clear(root);
  root.append(h('div', { class: 'row between center-y' }, h('h1', { class: 'view-title' }, 'Insights'), h('button', { class: 'btn small', onclick: openMonthlyPicker }, '📄 Monthly PDF')));
  const subs = [['general', 'General']].concat(db.anxietyOn() ? [['anxiety', 'Anxiety'], ['notes', 'Notes']] : []);
  if (!subs.find(s => s[0] === sub)) sub = 'general';
  root.append(h('div', { class: 'seg', role: 'tablist' }, subs.map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(sub === k), onclick: () => { sub = k; renderInsights(root); } }, l))));
  const body = h('div'); root.append(body);
  if (sub === 'anxiety') return renderAnxiety(body);
  if (sub === 'notes') return renderNotes(body);
  const entries = await db.all('entries');
  if (!entries.length) { body.append(h('div', { class: 'card center empty' }, h('p', {}, 'Insights appear once you have entries. Try “Load demo data” in Settings.'))); return; }
  body.append(stats(entries), trend(entries, body, root), calendar(entries, root), moodByTag(entries));
}

function stats(entries) {
  const days = new Set(entries.map(e => e.dateKey));
  let streak = 0, d = new Date(); if (!days.has(dateKey(d))) d = addDays(d, -1);
  while (days.has(dateKey(d))) { streak++; d = addDays(d, -1); }
  return h('div', { class: 'stats' }, h('div', { class: 'card stat' }, h('strong', {}, entries.length), h('span', {}, 'entries')),
    h('div', { class: 'card stat' }, h('strong', {}, streak), h('span', {}, streak === 1 ? 'day streak' : 'day streak')), h('div', { class: 'card stat' }, h('strong', {}, days.size), h('span', {}, 'days written')));
}

function trend(entries, body, root) {
  const weekly = trendMode === 'weekly', n = 12, buckets = [];
  const mon = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  for (let i = n - 1; i >= 0; i--) {
    if (weekly) { const s = addDays(mon(new Date()), -7 * i); buckets.push({ start: s, end: addDays(s, 7), label: `${s.getMonth() + 1}/${s.getDate()}`, v: [] }); }
    else { const s = new Date(new Date().getFullYear(), new Date().getMonth() - i, 1); buckets.push({ start: s, end: new Date(s.getFullYear(), s.getMonth() + 1, 1), label: s.toLocaleDateString(undefined, { month: 'short' }), v: [] }); }
  }
  entries.forEach(e => { const t = new Date(e.createdAt); const b = buckets.find(b => t >= b.start && t < b.end); if (b) b.v.push(e.mood); });
  const W = 320, Hh = 130, step = W / (n - 1), y = v => 8 + (Hh - 16) * (1 - (v - 1) / 4);
  const pts = buckets.map((b, i) => b.v.length ? [i * step, y(avg(b.v)), avg(b.v)] : null);
  let svg = `<svg class="chart" viewBox="0 0 ${W + 20} ${Hh + 26}" role="img" aria-label="Mood trend, ${weekly ? 'weekly' : 'monthly'} averages"><g transform="translate(10,0)">`;
  [1, 3, 5].forEach(v => svg += `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/><text x="-2" y="${y(v) + 3}" font-size="9" text-anchor="end" fill="var(--muted)">${v}</text>`);
  const line = pts.filter(Boolean); if (line.length > 1) svg += `<polyline fill="none" stroke="var(--accent-text)" stroke-width="2.5" stroke-linejoin="round" points="${line.map(p => p[0] + ',' + p[1]).join(' ')}"/>`;
  pts.forEach(p => { if (p) svg += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${moodColor(p[2])}" stroke="var(--card)" stroke-width="1.5"/>`; });
  buckets.forEach((b, i) => { if (i % 2 === (n - 1) % 2) svg += `<text x="${i * step}" y="${Hh + 18}" font-size="10" text-anchor="middle" fill="var(--muted)">${b.label}</text>`; });
  svg += '</g></svg>';
  return h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', {}, 'Mood trend'),
    h('div', { class: 'seg small', role: 'tablist' }, ['weekly', 'monthly'].map(m => h('button', { role: 'tab', 'aria-selected': String(trendMode === m), onclick: () => { trendMode = m; renderInsights(root); } }, m[0].toUpperCase() + m.slice(1))))),
    h('div', { html: svg }), h('p', { class: 'muted small' }, 'Average mood (1 rough – 5 great) per ' + (weekly ? 'week, last 12 weeks.' : 'month, last 12 months.')));
}

function calendar(entries, root) {
  const y = calMonth.getFullYear(), m = calMonth.getMonth(), first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, dim = new Date(y, m + 1, 0).getDate();
  const byDay = new Map(); entries.forEach(e => (byDay.get(e.dateKey) || byDay.set(e.dateKey, []).get(e.dateKey)).push(e.mood));
  const grid = h('div', { class: 'cal', role: 'grid' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => h('span', { class: 'cal-h', 'aria-hidden': 'true' }, d)));
  for (let i = 0; i < lead; i++) grid.append(h('span'));
  for (let d = 1; d <= dim; d++) {
    const k = dateKey(new Date(y, m, d)), v = byDay.get(k), a = v && avg(v);
    grid.append(h('button', { class: 'cal-d', role: 'gridcell', disabled: v ? null : true, 'aria-label': v ? `${k}, average mood ${round1(a)} of 5, ${v.length} entries` : k,
      style: v ? { background: `color-mix(in srgb, ${moodColor(a)} 45%, var(--card))`, borderColor: moodColor(a) } : {}, onclick: () => openDay(k) }, d));
  }
  const nav = delta => () => { calMonth = new Date(y, m + delta, 1); renderInsights(root); };
  return h('section', { class: 'card' }, h('div', { class: 'row between' }, h('button', { class: 'btn', 'aria-label': 'Previous month', onclick: nav(-1) }, '‹'), h('h3', {}, monthLabel(`${y}-${m + 1}`)), h('button', { class: 'btn', 'aria-label': 'Next month', onclick: nav(1) }, '›')),
    grid, h('p', { class: 'muted small' }, 'Tint = average mood that day. Tap a day to open it.'));
}

function moodByTag(entries) {
  const g = new Map(); entries.forEach(e => (e.tags || []).forEach(t => (g.get(t) || g.set(t, []).get(t)).push(e.mood)));
  const rows = [...g.entries()].map(([t, v]) => ({ t, a: avg(v), n: v.length })).sort((a, b) => b.a - a.a);
  return h('section', { class: 'card' }, h('h3', {}, 'Mood by tag'), rows.length ? rows.slice(0, 15).map(r => h('div', { class: 'bar-row' }, h('span', { class: 'bar-name wide' }, '#' + r.t),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill mood', style: { width: (r.a / 5) * 100 + '%', background: moodColor(r.a) } })), h('span', { class: 'bar-val' }, round1(r.a) + ' (' + r.n + ')'))) : h('p', { class: 'muted' }, 'Add tags to entries to see this.'));
}
