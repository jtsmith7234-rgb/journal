// insights.js — general insights (mood trend, calendar, mood by tag, streak) + anxiety sub-tab.
import { h, clear, dateKey, fromKey, addDays, avg, round1, moodColor, MOODS, monthLabel } from './util.js';
import * as db from './db.js';
import { renderAnxiety } from './anxinsights.js';
import { openDay } from './day.js';
import { renderNotes } from './anxiety.js';
import { openMonthlyPicker, exportConnectionsReport } from './report.js';
import { analyze, coverageLine, rangeFor, sleepSummaryLines, noticeLines, strengthWord, fmtVal } from './connections.js';

let connRange = '90', sub = 'general', trendMode = 'weekly', calMonth = new Date();

export async function renderInsights(root) {
  clear(root);
  root.append(h('div', { class: 'row between center-y' }, h('h1', { class: 'view-title' }, 'Insights'), h('button', { class: 'btn small', onclick: openMonthlyPicker }, '📄 Reports')));
  const subs = [['general', 'General'], ['connections', 'Connections']].concat(db.anxietyOn() ? [['anxiety', 'Anxiety'], ['notes', 'Notes']] : []);
  if (!subs.find(s => s[0] === sub)) sub = 'general';
  root.append(h('div', { class: 'seg', role: 'tablist' }, subs.map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(sub === k), onclick: () => { sub = k; renderInsights(root); } }, l))));
  const body = h('div'); root.append(body);
  if (sub === 'connections') return renderConnectionsTab(body);
  if (sub === 'anxiety') return renderAnxiety(body);
  if (sub === 'notes') return renderNotes(body);
  const entries = await db.all('entries');
  const quick = (await db.all('factors')).filter(x => x.mood != null), tapped = new Set(quick.map(x => x.dateKey));
  const moods = entries.filter(e => e.mood != null && !tapped.has(e.dateKey)).concat(quick.map(x => ({ dateKey: x.dateKey, createdAt: fromKey(x.dateKey).setHours(12), mood: x.mood })));
  if (!moods.length) { body.append(h('div', { class: 'card center empty' }, h('p', {}, 'Insights appear once you have entries. Try “Load demo data” in Settings.'))); return; }
  body.append(stats(entries), trend(moods, body, root), calendar(moods, root), moodByTag(entries));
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
    grid.append(h('button', { class: 'cal-d', role: 'gridcell', disabled: v ? null : true, 'aria-label': v ? `${k}, average mood ${round1(a)} of 5, ${v.length} logged` : k,
      style: v ? { background: `color-mix(in srgb, ${moodColor(a)} 45%, var(--card))`, borderColor: moodColor(a) } : {}, onclick: () => openDay(k) }, d));
  }
  const nav = delta => () => { calMonth = new Date(y, m + delta, 1); renderInsights(root); };
  return h('section', { class: 'card' }, h('div', { class: 'row between' }, h('button', { class: 'btn', 'aria-label': 'Previous month', onclick: nav(-1) }, '‹'), h('h3', {}, monthLabel(`${y}-${m + 1}`)), h('button', { class: 'btn', 'aria-label': 'Next month', onclick: nav(1) }, '›')),
    grid, h('p', { class: 'muted small' }, 'Tint = average mood that day. Tap a day to open it.'));
}

function moodByTag(entries) {
  const g = new Map(); entries.filter(e => e.mood != null).forEach(e => (e.tags || []).forEach(t => (g.get(t) || g.set(t, []).get(t)).push(e.mood)));
  const rows = [...g.entries()].map(([t, v]) => ({ t, a: avg(v), n: v.length })).sort((a, b) => b.a - a.a);
  return h('section', { class: 'card' }, h('h3', {}, 'Mood by tag'), rows.length ? rows.slice(0, 15).map(r => h('div', { class: 'bar-row' }, h('span', { class: 'bar-name wide' }, '#' + r.t),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill mood', style: { width: (r.a / 5) * 100 + '%', background: moodColor(r.a) } })), h('span', { class: 'bar-val' }, round1(r.a) + ' (' + r.n + ')'))) : h('p', { class: 'muted' }, 'Add tags to entries to see this.'));
}

async function renderConnectionsTab(body) {
  const draw = async () => {
    clear(body);
    const opts = [['30', '30 days'], ['90', '90 days'], ['180', '6 months'], ['all', 'All time']];
    body.append(h('div', { class: 'chips', role: 'group', 'aria-label': 'Period' }, opts.map(([k, l]) => h('button', { type: 'button', class: 'chip' + (connRange === k ? ' on' : ''), 'aria-pressed': String(connRange === k), onclick: () => { connRange = k; draw(); } }, l))));
    const { from, to } = rangeFor(connRange), res = await analyze(from, to);
    if (!res.list.length) { body.append(h('div', { class: 'card center empty' }, h('p', {}, 'No data in this period yet. Log entries, daily factors, sleep and dreams and patterns will appear here.'))); return; }
    const cl = coverageLine(res);
    body.append(h('p', { class: 'muted small' }, `Comparing everything across ${res.list.length} days: ${cl.have.join(', ') || 'not enough yet'}. Patterns to explore, not proven causes.`));
    const card = (title, kids) => kids.length ? h('section', { class: 'card' }, h('h3', {}, title), h('ul', { class: 'conn-list' }, kids)) : null;
    const li = (t, sub) => h('li', {}, h('span', {}, t), sub ? h('small', { class: 'muted' }, sub) : null);
    const sl = sleepSummaryLines(res), nl = noticeLines(res);
    if (!res.found.length) body.append(h('div', { class: 'card' }, h('h3', {}, 'Connections'), h('p', {}, 'No clear connections yet. Log factors, sleep and dreams on the same days for 2 to 3 weeks and patterns will start to show.')));
    else {
      const top = res.found.slice(0, 8);
      body.append(card('Standouts', top.map(f => li(f.text, `${strengthWord(f.r)} ${f.r > 0 ? 'positive' : 'negative'} link, r = ${f.r.toFixed(2)}, ${f.n} days, ${f.lag ? 'next day' : 'same day'}`))));
      Object.entries(res.themes).forEach(([name, fs]) => { const rest = fs.filter(f => !top.includes(f)).slice(0, 5); if (rest.length) body.append(h('details', { class: 'card' }, h('summary', {}, name + ` (${rest.length} more)`), h('ul', { class: 'conn-list' }, rest.map(f => li(f.text, `r = ${f.r.toFixed(2)}, ${f.n} days`))))); });
    }
    body.append(card('Sleep and dreams at a glance', sl.map(s => li(s))), card('Trends and rhythms', nl.map(s => li(s))));
    if (res.goodHard) { const g = res.goodHard; body.append(h('section', { class: 'card' }, h('h3', {}, `Good days vs hard days`), h('p', { class: 'muted small' }, `${g.good} good days (mood 4+) vs ${g.hard} hard days (mood 2.5 or less)`),
      h('table', { class: 'gh' }, h('thead', {}, h('tr', {}, h('th', {}, 'Logged'), h('th', {}, 'Good'), h('th', {}, 'Hard'))), h('tbody', {}, g.rows.map(r => h('tr', {}, h('td', {}, r.v.label), h('td', {}, fmtVal(r.v, r.g)), h('td', {}, fmtVal(r.v, r.h)))))))); }
    body.append(h('button', { class: 'btn primary block', onclick: () => exportConnectionsReport(connRange) }, '📄 Create PDF for this period'));
  };
  await draw();
}
