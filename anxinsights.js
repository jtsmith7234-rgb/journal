// anxinsights.js — Insights > Anxiety. All analysis is computed locally, in plain language.
// Results are "patterns to explore, not proven causes".
import { h, dateKey, fromKey, addDays, fmtDay, fmtTime, avg, round1, clear, toast, saveFile, openOverlay, moodEl, fmtLong } from './util.js';
import * as db from './db.js';
import { openFactors, openCheckin } from './anxiety.js';
import { openEntryDetail, titleOf } from './entry.js';

const MIN_DAYS = 14;
const num = v => (v == null || v === '' || Number.isNaN(+v)) ? undefined : +v;
const bool = v => v == null ? undefined : (v ? 1 : 0);

/** Factor definitions: get(f) -> number | undefined (undefined = not logged). */
export function factorDefs() {
  const d = [
    { key: 'sleepHrs', label: 'sleep', unit: 'hrs', kind: 'num', get: f => num(f.sleepHrs) },
    { key: 'caffeineCups', label: 'caffeine', unit: 'cups', kind: 'num', get: f => num(f.caffeineCups) },
    { key: 'caffeineAfter2pm', label: 'caffeine after 2pm', kind: 'bool', get: f => bool(f.caffeineAfter2pm) },
    { key: 'alcohol', label: 'alcohol', unit: 'drinks', kind: 'num', get: f => num(f.alcohol) },
    { key: 'exercise', label: 'any exercise', kind: 'bool', get: f => f.exercise == null ? undefined : bool(f.exercise !== 'none') },
    { key: 'workStress', label: 'work/family stress', unit: '/3', kind: 'num', get: f => num(f.workStress) },
    { key: 'launchStress', label: 'app-launch/work-project stress', unit: '/3', kind: 'num', get: f => num(f.launchStress) },
    { key: 'screenTime', label: 'screen/news time', unit: 'hrs', kind: 'num', get: f => num(f.screenTime) },
    { key: 'lateNightScreens', label: 'late-night gaming/streaming', kind: 'bool', get: f => bool(f.lateNightScreens) },
    { key: 'aquariumTime', label: 'aquarium/hobby time', unit: 'min', kind: 'num', get: f => num(f.aquariumTime) },
    { key: 'skippedMeals', label: 'skipped meals', unit: '', kind: 'num', get: f => num(f.skippedMeals) },
    { key: 'socialPlans', label: 'social plans', kind: 'bool', get: f => f.social == null ? undefined : bool(f.social === 'plans' || f.social === 'both') },
    { key: 'socialConflict', label: 'social conflict', kind: 'bool', get: f => f.social == null ? undefined : bool(f.social === 'conflict' || f.social === 'both') }
  ];
  db.setting('customFactors', []).forEach(c => d.push({ key: 'c:' + c.id, label: c.name, unit: c.type === 'yesno' ? '' : '', kind: c.type === 'yesno' ? 'bool' : 'num',
    get: f => { const v = (f.custom || {})[c.id]; return c.type === 'yesno' ? bool(v) : num(v); } }));
  return d;
}

/** Build day-level model from raw records. */
export function buildModel({ entries, checkins, factors }, threshold) {
  const days = new Map();
  const D = k => { if (!days.has(k)) days.set(k, { key: k, peak: 0, checkins: [], entries: [], factors: null, tracked: false }); return days.get(k); };
  checkins.forEach(c => { const d = D(c.dateKey); d.checkins.push(c); d.peak = Math.max(d.peak, c.level); d.tracked = true; });
  factors.forEach(f => { const d = D(f.dateKey); d.factors = f; d.tracked = true; });
  entries.forEach(e => D(e.dateKey).entries.push(e));
  const list = [...days.values()].sort((a, b) => a.key.localeCompare(b.key));
  list.forEach(d => { d.anxious = d.checkins.length > 0 && d.peak >= threshold; });
  const tracked = list.filter(d => d.tracked);
  return { days, list, tracked, anxious: tracked.filter(d => d.anxious), calm: tracked.filter(d => !d.anxious), threshold };
}

const STOP = new Set('about after again also because been before being could did does doing done dont down each even feel felt from have having just like more much really some than that their them then there these they this today very want were what when with would your into over only other still going made make well back been were know think thing things time work'.split(' '));
const words = t => new Set((t || '').toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w)));

/** Anxiety days vs calm days across factors, tags and words. */
export function compare(m) {
  const out = { factors: [], tags: [], words: [] };
  for (const def of factorDefs()) {
    const a = m.anxious.map(d => d.factors && def.get(d.factors)).filter(v => v !== undefined && v !== null);
    const c = m.calm.map(d => d.factors && def.get(d.factors)).filter(v => v !== undefined && v !== null);
    if (a.length < 2 || c.length < 2) continue;
    const va = avg(a), vc = avg(c);
    const diff = def.kind === 'bool' ? Math.abs(va - vc) : Math.abs(va - vc) / Math.max(Math.abs(va), Math.abs(vc), 0.5);
    out.factors.push({ def, a: va, c: vc, diff, na: a.length, nc: c.length });
  }
  out.factors.sort((x, y) => y.diff - x.diff);
  const share = (set, f) => set.length ? set.filter(f).length / set.length : 0;
  const aE = m.anxious.filter(d => d.entries.length), cE = m.calm.filter(d => d.entries.length);
  if (aE.length >= 2 && cE.length >= 2) {
    const tags = new Set(); m.list.forEach(d => d.entries.forEach(e => (e.tags || []).forEach(t => tags.add(t))));
    tags.forEach(t => { const has = d => d.entries.some(e => (e.tags || []).includes(t)); const n = [...aE, ...cE].filter(has).length;
      if (n >= 2) out.tags.push({ label: '#' + t, a: share(aE, has), c: share(cE, has), diff: Math.abs(share(aE, has) - share(cE, has)) }); });
    const wsets = new Map(); [...aE, ...cE].forEach(d => wsets.set(d.key, words(d.entries.map(e => e.title + ' ' + e.text).join(' '))));
    const vocab = new Set(); wsets.forEach(s => s.forEach(w => vocab.add(w)));
    vocab.forEach(w => { const has = d => wsets.get(d.key).has(w); const n = [...aE, ...cE].filter(has).length;
      if (n >= 3) out.words.push({ label: '“' + w + '”', a: share(aE, has), c: share(cE, has), diff: Math.abs(share(aE, has) - share(cE, has)) }); });
    out.tags.sort((x, y) => y.diff - x.diff); out.words.sort((x, y) => y.diff - x.diff);
  }
  return out;
}

/** Previous-day factors vs next-day anxiety peak. */
export function lag(m) {
  const res = [];
  for (const def of factorDefs()) {
    const pairs = [];
    m.list.forEach(d => { if (!d.factors) return; const v = def.get(d.factors); if (v == null) return;
      const nxt = m.days.get(dateKey(addDays(fromKey(d.key), 1))); if (nxt && nxt.tracked) pairs.push([v, nxt.peak]); });
    if (pairs.length < 6) continue;
    let hi, lo, desc;
    if (def.kind === 'bool') { hi = pairs.filter(p => p[0] === 1); lo = pairs.filter(p => p[0] === 0); desc = ['after days with ' + def.label, 'after days without']; }
    else { const s = pairs.map(p => p[0]).sort((a, b) => a - b), med = s[Math.floor(s.length / 2)]; hi = pairs.filter(p => p[0] > med); lo = pairs.filter(p => p[0] <= med);
      desc = [`after days with more ${def.label} (above ${round1(med)}${def.unit ? ' ' + def.unit : ''})`, 'after days with less']; }
    if (hi.length < 3 || lo.length < 3) continue;
    const a = avg(hi.map(p => p[1])), b = avg(lo.map(p => p[1]));
    res.push({ label: def.label, a, b, desc, diff: Math.abs(a - b), na: hi.length, nb: lo.length });
  }
  return res.sort((x, y) => y.diff - x.diff);
}

/** Average drop in rating by coping action. */
export function coping(checkins) {
  const g = new Map();
  checkins.forEach(c => { if (!c.action || c.levelAfter == null) return; const k = c.action.trim().toLowerCase(); (g.get(k) || g.set(k, []).get(k)).push(c.level - c.levelAfter); });
  return [...g.entries()].map(([k, v]) => ({ action: k, drop: avg(v), n: v.length })).sort((a, b) => b.drop - a.drop);
}

/* ---------- small renderers ---------- */
const pct = v => Math.round(v * 100) + '%';
function barPair(label, sentence, a, c, max, fmt) {
  const bar = (v, cls, name) => h('div', { class: 'bar-row' }, h('span', { class: 'bar-name' }, name),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill ' + cls, style: { width: Math.max(2, (v / max) * 100) + '%' } })), h('span', { class: 'bar-val' }, fmt(v)));
  return h('div', { class: 'cmp' }, h('p', {}, sentence), bar(a, 'a', 'Anxiety days'), bar(c, 'c', 'Calm days'));
}
const note = () => h('p', { class: 'muted small' }, 'Patterns to explore, not proven causes.');

export async function renderAnxiety(container) {
  clear(container);
  const threshold = db.setting('anxThreshold', 6);
  const data = await db.loadAll();
  const m = buildModel(data, threshold);
  const checkins = data.checkins;

  container.append(h('div', { class: 'card disclaimer', role: 'note' }, h('strong', {}, 'Personal tracking tool, not medical advice. '), 'Patterns to explore, not proven causes. All calculations happen on this device.'));
  container.append(h('div', { class: 'row gap wrap' },
    h('button', { class: 'btn', onclick: () => openCheckin({ onSaved: () => renderAnxiety(container) }) }, '+ Check-in'),
    h('button', { class: 'btn', onclick: () => openFactors(dateKey(), () => renderAnxiety(container)) }, 'Today’s factors'),
    h('button', { class: 'btn', onclick: () => openDoctorSummary(data, m) }, 'Doctor summary')));

  // threshold + list
  const thr = h('input', { id: 'thr', type: 'number', min: 0, max: 10, value: threshold, class: 'narrow', onchange: async e => { await db.setSetting('anxThreshold', Math.max(0, Math.min(10, +e.target.value || 0))); renderAnxiety(container); } });
  const high = m.list.filter(d => d.checkins.length && d.peak >= threshold).reverse();
  container.append(h('section', { class: 'card' }, h('h3', {}, 'Days with anxiety ≥ threshold'),
    h('div', { class: 'row gap center-y' }, h('label', { for: 'thr' }, 'Threshold (0–10)'), thr),
    high.length ? high.slice(0, 40).map(d => h('button', { class: 'row-btn', onclick: () => openDay(d.key) }, h('span', {}, fmtDay(fromKey(d.key))), h('span', { class: 'badge' }, 'Peak ' + d.peak), h('span', { class: 'muted' }, d.checkins.length + ' check-in' + (d.checkins.length > 1 ? 's' : ''))))
      : h('p', { class: 'muted' }, 'No days at or above this level yet.')));

  const gate = m.tracked.length < MIN_DAYS || m.anxious.length < 2 || m.calm.length < 2;
  // what's different
  const sec = h('section', { class: 'card' }, h('h3', {}, 'What’s different on anxiety days'));
  if (gate) sec.append(h('p', { class: 'muted' }, `Comparisons unlock after ${MIN_DAYS} days of tracking (check-ins or daily factors), with at least 2 anxiety days and 2 calm days. You have ${m.tracked.length} tracked day${m.tracked.length === 1 ? '' : 's'}, ${m.anxious.length} anxiety day${m.anxious.length === 1 ? '' : 's'}.`));
  else {
    const c = compare(m);
    const fmtNum = (def, v) => def.kind === 'bool' ? pct(v) : round1(v) + (def.unit ? ' ' + def.unit : '');
    c.factors.slice(0, 8).forEach(f => {
      const s = f.def.kind === 'bool' ? `${f.def.label[0].toUpperCase() + f.def.label.slice(1)} on ${pct(f.a)} of anxiety days vs ${pct(f.c)} of calm days.`
        : `Anxiety days averaged ${fmtNum(f.def, f.a)} of ${f.def.label} vs ${fmtNum(f.def, f.c)} on calm days.`;
      sec.append(barPair(f.def.label, s, f.a, f.c, Math.max(f.a, f.c, 0.01), v => fmtNum(f.def, v)));
    });
    if (c.tags.length) { sec.append(h('h4', {}, 'Tags')); c.tags.slice(0, 5).forEach(t => sec.append(barPair(t.label, `${t.label} appeared in ${pct(t.a)} of anxiety-day entries vs ${pct(t.c)} on calm days.`, t.a, t.c, 1, pct))); }
    if (c.words.length) { sec.append(h('h4', {}, 'Common words')); c.words.slice(0, 6).forEach(t => sec.append(barPair(t.label, `${t.label} appeared in ${pct(t.a)} of anxiety-day entries vs ${pct(t.c)} on calm days.`, t.a, t.c, 1, pct))); }
    if (!c.factors.length) sec.append(h('p', { class: 'muted' }, 'Log daily factors to see factor comparisons.'));
    sec.append(note());
  }
  container.append(sec);

  container.append(heatmap(checkins));

  const lsec = h('section', { class: 'card' }, h('h3', {}, 'Lag view: yesterday → today'));
  if (gate) lsec.append(h('p', { class: 'muted' }, `Unlocks with ${MIN_DAYS} tracked days.`));
  else { const L = lag(m).slice(0, 6); if (!L.length) lsec.append(h('p', { class: 'muted' }, 'Not enough consecutive days with factors yet.'));
    L.forEach(r => lsec.append(barPair(r.label, `Next-day peak anxiety averaged ${round1(r.a)} ${r.desc[0]} vs ${round1(r.b)} ${r.desc[1]}.`, r.a, r.b, 10, v => round1(v)))); lsec.append(note()); }
  container.append(lsec);

  const cp = coping(checkins);
  container.append(h('section', { class: 'card' }, h('h3', {}, 'Coping effectiveness'), h('p', { class: 'muted small' }, 'Average drop in rating (before − after) for each thing you did.'),
    cp.length ? cp.map(r => h('div', { class: 'bar-row' }, h('span', { class: 'bar-name wide' }, r.action), h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill ' + (r.drop >= 0 ? 'c' : 'a'), style: { width: Math.max(2, Math.min(100, Math.abs(r.drop) * 10)) + '%' } })), h('span', { class: 'bar-val' }, (r.drop > 0 ? '−' : r.drop < 0 ? '+' : '') + round1(Math.abs(r.drop)) + ' (n=' + r.n + ')')))
      : h('p', { class: 'muted' }, 'Record a “rating after” on check-ins to see what brings your level down.')));
  container.append(weekly(checkins));
}

function heatmap(checkins) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0)); let max = 0;
  checkins.forEach(c => { const t = new Date(c.timestamp); const v = ++grid[(t.getDay() + 6) % 7][t.getHours()]; max = Math.max(max, v); });
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const g = h('div', { class: 'heat', role: 'img', 'aria-label': 'Heatmap of check-ins by weekday and hour' });
  g.append(h('span'), ...Array.from({ length: 24 }, (_, i) => h('span', { class: 'hh' }, i % 6 === 0 ? i : '')));
  grid.forEach((row, r) => { g.append(h('span', { class: 'hd' }, days[r])); row.forEach((v, i) => g.append(h('span', { class: 'hc', title: `${days[r]} ${i}:00 — ${v}`, style: { background: v ? `color-mix(in srgb, var(--accent) ${25 + 75 * v / max}%, transparent)` : 'var(--border)' } }))); });
  const bands = Array(8).fill(0); checkins.forEach(c => bands[Math.floor(new Date(c.timestamp).getHours() / 3)]++);
  const top = bands.indexOf(Math.max(...bands));
  const hr = x => { const hh = x % 12 || 12; return hh + (x % 24 < 12 ? 'am' : 'pm'); };
  return h('section', { class: 'card' }, h('h3', {}, 'Time of day'), h('div', { class: 'heat-wrap' }, g),
    checkins.length ? h('p', {}, `Most check-ins fall between ${hr(top * 3)} and ${hr(top * 3 + 3)}. `, h('span', { class: 'muted small' }, 'Patterns to explore, not proven causes.')) : h('p', { class: 'muted' }, 'No check-ins yet.'));
}

function weekly(checkins) {
  const mon = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const start = mon(addDays(new Date(), -7 * 11)), weeks = Array.from({ length: 12 }, () => []);
  checkins.forEach(c => { const i = Math.floor((mon(c.timestamp) - start) / (7 * 864e5)); if (i >= 0 && i < 12) weeks[i].push(c.level); });
  const impact = a => { if (!a.length) return 0; const v = avg(a); return v >= 8 ? 3 : v >= 6 ? 2 : v >= 3 ? 1 : 0; };
  const maxC = Math.max(4, ...weeks.map(w => w.length)), W = 320, H = 150, bw = W / 12;
  let svg = `<svg viewBox="0 0 ${W} ${H + 22}" role="img" aria-label="Weekly check-in frequency bars and impact line" class="chart">`;
  weeks.forEach((w, i) => { const bh = (w.length / maxC) * H; svg += `<rect x="${i * bw + 4}" y="${H - bh}" width="${bw - 8}" height="${bh}" rx="4" fill="var(--accent)" opacity=".35"/>`; });
  const pts = weeks.map((w, i) => `${i * bw + bw / 2},${H - (impact(w) / 3) * H}`);
  svg += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--accent-text)" stroke-width="2.5"/>` + weeks.map((w, i) => `<circle cx="${i * bw + bw / 2}" cy="${H - (impact(w) / 3) * H}" r="3.5" fill="var(--accent-text)"/>`).join('');
  weeks.forEach((w, i) => { if (i % 3 === 0) { const d = addDays(start, i * 7); svg += `<text x="${i * bw + bw / 2}" y="${H + 16}" font-size="10" text-anchor="middle" fill="var(--muted)">${d.getMonth() + 1}/${d.getDate()}</text>`; } });
  svg += '</svg>';
  return h('section', { class: 'card' }, h('h3', {}, 'Weekly frequency & impact'),
    h('div', { html: svg }), h('p', { class: 'muted small' }, 'Bars: number of check-ins per week (up to ' + maxC + '). Line: impact 0–3 from the week’s average level (0: under 3, 1: 3–5, 2: 6–7, 3: 8+).'));
}

export async function openDay(key) {
  openOverlay(fmtLong(fromKey(key)), async (body, api) => {
    async function draw() {
      clear(body);
      const [es, cs] = await Promise.all([db.byIndex('entries', 'dateKey', key), db.byIndex('checkins', 'dateKey', key)]);
      if (!es.length && !cs.length) body.append(h('p', { class: 'muted' }, 'Nothing recorded this day.'));
      es.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).forEach(e => body.append(h('button', { class: 'card row-card', onclick: () => openEntryDetail(e.id, draw) }, moodEl(e.mood, false), h('div', {}, h('strong', {}, titleOf(e)), h('div', { class: 'muted small' }, fmtTime(e.createdAt))))));
      if (db.anxietyOn()) cs.sort((a, b) => a.timestamp.localeCompare(b.timestamp)).forEach(c => body.append(h('button', { class: 'card row-card', onclick: () => openCheckin({ existing: c, onSaved: draw }) }, h('span', { class: 'badge' }, 'Anxiety ' + c.level), h('div', {}, h('strong', {}, fmtTime(c.timestamp)), h('div', { class: 'muted small' }, c.situation || '')))));
    }
    draw();
  });
}

/* ---------- Doctor summary (Markdown) ---------- */
function openDoctorSummary(data, m) {
  openOverlay('Doctor summary', (body) => {
    const to = h('input', { id: 'ds-to', type: 'date', value: dateKey() }), from = h('input', { id: 'ds-from', type: 'date', value: dateKey(addDays(new Date(), -30)) });
    const out = h('textarea', { rows: 14, readonly: true, 'aria-label': 'Summary preview' });
    const gen = async () => { out.value = await doctorMarkdown(from.value, to.value); };
    body.append(h('p', { class: 'muted' }, 'Pick a range, preview it, then save or share the Markdown file.'),
      h('div', { class: 'field' }, h('label', { for: 'ds-from' }, 'From'), from), h('div', { class: 'field' }, h('label', { for: 'ds-to' }, 'To'), to),
      h('button', { class: 'btn', onclick: gen }, 'Preview'), out,
      h('button', { class: 'btn primary block big', onclick: async () => { await gen(); saveFile(`anxiety-summary-${from.value}_to_${to.value}.md`, out.value, 'text/markdown'); } }, 'Export Markdown'));
    gen();
  });
}
export async function doctorMarkdown(from, to) {
  const thr = db.setting('anxThreshold', 6);
  const [cs0, fs0, notes] = await Promise.all([db.all('checkins'), db.all('factors'), db.get('anxietyNotes', 'main')]);
  const cs = cs0.filter(c => c.dateKey >= from && c.dateKey <= to), fs = fs0.filter(f => f.dateKey >= from && f.dateKey <= to);
  const nDays = Math.round((fromKey(to) - fromKey(from)) / 864e5) + 1;
  const L = [`# Anxiety summary`, `${from} to ${to} (${nDays} days)`, '', '> Personal tracking summary, not medical advice. Patterns are for discussion, not proven causes.', '', '## Frequency & levels'];
  if (!cs.length) L.push('No check-ins in this range.');
  else {
    const days = new Set(cs.map(c => c.dateKey));
    L.push(`- Check-ins: ${cs.length} on ${days.size} of ${nDays} days (about ${round1(cs.length / (nDays / 7))} per week)`, `- Average level: ${round1(avg(cs.map(c => c.level)))}/10; peak: ${Math.max(...cs.map(c => c.level))}/10`, `- Check-ins at or above ${thr}: ${cs.filter(c => c.level >= thr).length}`);
    const dur = cs.map(c => c.durationMin).filter(v => v != null); if (dur.length) L.push(`- Typical peak duration: ${round1(avg(dur))} min (average)`);
    const bands = Array(8).fill(0); cs.forEach(c => bands[Math.floor(new Date(c.timestamp).getHours() / 3)]++);
    const lab = i => `${String(i * 3).padStart(2, '0')}:00–${String(i * 3 + 3).padStart(2, '0')}:00`;
    L.push('', '## Time-of-day pattern'); bands.map((n, i) => [n, i]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([n, i]) => L.push(`- ${lab(i)}: ${n} check-in${n > 1 ? 's' : ''}`));
    const sc = new Map(); cs.forEach(c => (c.sensations || []).forEach(s => sc.set(s, (sc.get(s) || 0) + 1)));
    if (sc.size) { L.push('', '## Common body sensations'); [...sc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([s, n]) => L.push(`- ${s} (${n}×)`)); }
    const sit = new Map(); cs.forEach(c => c.situation && sit.set(c.situation.toLowerCase(), (sit.get(c.situation.toLowerCase()) || 0) + 1));
    const rep = [...sit.entries()].filter(x => x[1] > 1).sort((a, b) => b[1] - a[1]).slice(0, 5); if (rep.length) { L.push('', '## Repeated situations'); rep.forEach(([s, n]) => L.push(`- ${s} (${n}×)`)); }
  }
  // repeat factors on anxiety days
  const model = buildModel({ entries: [], checkins: cs, factors: fs }, thr);
  if (model.anxious.length && model.calm.length) {
    L.push('', '## Factors that differed on higher-anxiety days');
    compare(model).factors.slice(0, 5).forEach(f => L.push(f.def.kind === 'bool' ? `- ${f.def.label}: ${pct(f.a)} of higher-anxiety days vs ${pct(f.c)} of calmer days` : `- ${f.def.label}: avg ${round1(f.a)}${f.def.unit ? ' ' + f.def.unit : ''} vs ${round1(f.c)}${f.def.unit ? ' ' + f.def.unit : ''}`));
  }
  const cp = coping(cs).filter(r => r.drop > 0);
  L.push('', '## Coping that helped'); if (cp.length) cp.slice(0, 5).forEach(r => L.push(`- ${r.action}: average drop of ${round1(r.drop)} points (n=${r.n})`)); else L.push('- Not enough “rating after” data.');
  if (notes) {
    const sec = (t, a) => { if (a && a.length) { L.push('', '## ' + t); a.forEach(x => L.push('- ' + x)); } };
    if (notes.startDate || notes.context) L.push('', '## Background', notes.startDate ? `Started: ${notes.startDate}` : '', notes.context || '');
    sec('Symptoms', notes.symptoms); sec('Medications / supplements', notes.meds); sec('What helps', notes.helps); sec('What doesn’t help', notes.doesnt); sec('Questions for my doctor', notes.questions);
  }
  return L.join('\n') + '\n';
}
