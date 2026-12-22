// connections.js — finds patterns across EVERYTHING that is logged: mood, anxiety, sleep, dreams,
// caffeine, alcohol, exercise, stress, meals, tags, custom factors, writing volume and weekday.
// All math runs on the device. Results are patterns to explore, not proven causes.
import { dateKey, fromKey, addDays, avg, round1 } from './util.js';
import * as db from './db.js';
import { MEALS, mealsOf, migrateFactor } from './anxiety.js';
import { hasDay, nightOf } from './about.js';

const num = v => (v == null || v === '' || Number.isNaN(+v)) ? null : +v;
const WAKE = { none: 0, once: 1, several: 2 };
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sd = a => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
export function pearson(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = avg(xs), my = avg(ys); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
export const strengthWord = r => { const a = Math.abs(r); return a >= .6 ? 'strong' : a >= .4 ? 'moderate' : 'small'; };

/** Variable catalogue. group: 'sleep' | 'behavior' | 'outcome' | 'context'. */
function catalogue(tagList, custom) {
  const V = [
    { key: 'weekend', label: 'weekend', kind: 'bin', group: 'context', on: 'it was a weekend', off: 'it was a weekday', get: d => d.weekend },
    { key: 'caffeine', label: 'caffeine', kind: 'num', group: 'behavior', unit: ' cups', get: d => d.caffeine },
    { key: 'after2', label: 'late caffeine', kind: 'bin', group: 'behavior', on: 'you had caffeine after 2pm', off: 'you had no caffeine after 2pm', get: d => d.after2 },
    { key: 'alcohol', label: 'alcohol', kind: 'num', group: 'behavior', unit: ' drinks', get: d => d.alcohol },
    { key: 'exercise', label: 'exercise', kind: 'bin', group: 'behavior', on: 'you exercised', off: 'you did not exercise', get: d => d.exercise },
    { key: 'work', label: 'work stress', kind: 'num', group: 'behavior', unit: '/3', get: d => d.work },
    { key: 'home', label: 'stress at home', kind: 'num', group: 'behavior', unit: '/3', get: d => d.home },
    { key: 'screens', label: 'late screens', kind: 'bin', group: 'behavior', on: 'you had late screens', off: 'you had no late screens', get: d => d.screens },
    ...MEALS.map(m => ({ key: 'skip-' + m, label: 'skipped ' + m, kind: 'bin', group: 'behavior', fam: 'meals', on: `you skipped ${m}`, off: `you ate ${m}`, get: d => d['skip-' + m] })),
    ...custom.map(c => ({ key: 'c:' + c.id, label: c.name, kind: c.type === 'yesno' ? 'bin' : 'num', group: 'behavior', on: `“${c.name}” was yes`, off: `“${c.name}” was no`, unit: '', get: d => d['c:' + c.id] })),
    ...tagList.map(t => ({ key: 't:' + t, label: '#' + t, kind: 'bin', group: 'behavior', fam: 'tags', on: `you wrote about #${t}`, off: `you did not tag #${t}`, get: d => d['t:' + t] })),
    { key: 'words', label: 'amount written', kind: 'num', group: 'behavior', unit: ' words', get: d => d.words },
    { key: 'sleepHrs', label: 'sleep', kind: 'num', group: 'sleep', unit: ' hrs', get: d => d.sleepHrs },
    { key: 'sleepQ', label: 'sleep quality', kind: 'num', group: 'sleep', unit: '/5', get: d => d.sleepQ },
    { key: 'wakings', label: 'waking in the night', kind: 'num', group: 'sleep', unit: '', get: d => d.wakings },
    { key: 'nightmare', label: 'nightmares', kind: 'bin', group: 'sleep', on: 'you had a nightmare', off: 'no nightmare', get: d => d.nightmare },
    { key: 'badDream', label: 'upsetting dreams', kind: 'bin', group: 'sleep', on: 'your dream was upsetting', off: 'your dream was not upsetting', get: d => d.badDream },
    { key: 'recall', label: 'remembering a dream', kind: 'bin', group: 'sleep', on: 'you remembered a dream', off: 'you did not recall a dream', get: d => d.recall },
    { key: 'wakeEnergy', label: 'morning energy', kind: 'num', group: 'sleep', unit: '/5', get: d => d.wakeEnergy },
    { key: 'energy', label: 'energy', kind: 'num', group: 'outcome', unit: '/5', get: d => d.energy },
    { key: 'mood', label: 'mood', kind: 'num', group: 'outcome', unit: '/5', get: d => d.mood },
    { key: 'anx', label: 'anxiety (daily peak)', kind: 'num', group: 'outcome', unit: '/10', get: d => d.anx },
  ];
  return V;
}

/** Day-level matrix between from..to (YYYY-MM-DD, inclusive). */
export async function buildDays(from, to, all) {
  all = all || await db.loadAll();
  const anxOn = db.anxietyOn(), custom = db.setting('customFactors', []);
  const entries = all.entries.filter(e => e.dateKey >= from && e.dateKey <= to);
  const checkins = all.checkins.filter(c => c.dateKey >= from && c.dateKey <= to);
  const factors = all.factors.filter(f => f.dateKey >= from && f.dateKey <= to).map(migrateFactor);
  const map = new Map();
  const D = k => { if (!map.has(k)) map.set(k, { key: k, has: false }); return map.get(k); };
  entries.forEach(e => {
    const d = D(e.dateKey); d.has = true; (d.es = d.es || []).push(e);
  });
  checkins.forEach(c => { const d = D(c.dateKey); d.has = true; d.anxPeak = Math.max(d.anxPeak ?? 0, c.level); });
  factors.forEach(f => { const d = D(f.dateKey); d.has = true; d.f = f; });
  const ratedFrom = all.factors.filter(f => f.anxiety != null).map(f => f.dateKey).sort()[0] || '9999';
  const tagDays = new Map();
  for (const d of map.values()) {
    const dow = fromKey(d.key).getDay(); d.dow = dow; d.weekend = (dow === 0 || dow === 6) ? 1 : 0;
    if (d.es) {
      d.mood = avg(d.es.map(e => e.mood).filter(x => x != null));
      d.words = d.es.reduce((n, e) => n + ((e.text || '').trim() ? (e.text || '').trim().split(/\s+/).length : 0), 0);
      d.es.forEach(e => (e.tags || []).forEach(t => { if (!tagDays.has(t)) tagDays.set(t, new Set()); tagDays.get(t).add(d.key); }));
    }
    const f = d.f;
    if (f) {
      d.sleepHrs = num(f.sleepHrs) ?? undefined; d.caffeine = num(f.caffeineCups) ?? undefined; d.after2 = f.caffeineAfter2pm == null ? undefined : (f.caffeineAfter2pm ? 1 : 0);
      d.alcohol = num(f.alcohol) ?? undefined; d.exercise = f.exercise == null ? undefined : (f.exercise !== 'none' ? 1 : 0);
      d.work = num(f.workStress) ?? undefined; d.home = num(f.homeStress) ?? undefined;
      const ml = mealsOf(f); if (ml) MEALS.forEach(m => { d['skip-' + m] = ml.includes(m) ? 1 : 0; });
      if (f.mood != null) d.mood = f.mood;
      d.energy = num(f.energy) ?? undefined; d.screens = f.lateScreens == null ? undefined : (f.lateScreens ? 1 : 0);
      custom.forEach(c => { const v = (f.custom || {})[c.id]; if (v != null) d['c:' + c.id] = c.type === 'yesno' ? (v ? 1 : 0) : num(v) ?? undefined; });
    }
    // last night's sleep, filed under the morning you woke up
    const n = nightOf(f, d.es);
    if (n) {
      if (num(n.quality) != null) d.sleepQ = num(n.quality);
      if (WAKE[n.wakings] != null) d.wakings = WAKE[n.wakings];
      if (num(n.energy) != null) d.wakeEnergy = num(n.energy);
      if (n.type || n.text) { d.nightmare = n.type === 'nightmare' ? 1 : 0; d.badDream = (n.type === 'nightmare' || n.type === 'bad') ? 1 : 0; d.recall = (n.text || n.type !== 'none') ? 1 : 0; }
    }
    if (num(f?.anxiety) != null) d.anxPeak = Math.max(d.anxPeak ?? 0, num(f.anxiety));
    // Before the daily anxiety rating existed, a logged day without a check-in counted as calm.
    // Once you use the rating, a day without one stays "not logged".
    d.anx = d.anxPeak != null ? d.anxPeak : (anxOn && (d.es || hasDay(f)) && d.key < ratedFrom ? 0 : undefined);
  }
  // tags: only those used on >= 4 days (and absent on >= 4 days among days with entries)
  const withEntries = [...map.values()].filter(d => d.es);
  const tagList = [...tagDays.entries()].filter(([, s]) => s.size >= 4 && withEntries.length - s.size >= 4).map(([t]) => t).sort();
  for (const d of withEntries) tagList.forEach(t => { d['t:' + t] = tagDays.get(t).has(d.key) ? 1 : 0; });
  const list = [...map.values()].filter(d => d.has).sort((a, b) => a.key.localeCompare(b.key));
  const byKey = new Map(list.map(d => [d.key, d]));
  return { list, byKey, vars: catalogue(tagList, custom), entries, checkins, factors, from, to };
}

const fmtVal = (v, val) => {
  if (v.kind === 'bin') return Math.round(val * 100) + '%';
  let u = v.unit || ''; const x = round1(val);
  if (x === 1 && /s$/.test(u) && u !== ' hrs') u = u.slice(0, -1); else if (x === 1 && u === ' hrs') u = ' hr';
  return x + u;
};
const yDesc = { mood: 'mood', anx: 'peak anxiety' };
const lbl = v => yDesc[v.key] || v.label;

function sentence(X, Y, rows, lag) {
  // rows: [{x,y}] ; returns { text, a, b } using a split on X
  let hi, lo, hiTxt, loTxt;
  if (X.kind === 'bin') { hi = rows.filter(r => r.x === 1); lo = rows.filter(r => r.x === 0); hiTxt = X.on; loTxt = X.off; }
  else {
    const xs = rows.map(r => r.x), m = median(xs), mn = Math.min(...xs);
    const cut = m === mn ? m + 1e-9 : m;
    hi = rows.filter(r => r.x >= cut); lo = rows.filter(r => r.x < cut);
    hiTxt = m === mn ? `your ${X.label} was more than ${fmtVal(X, round1(m))}` : `your ${X.label} was ${fmtVal(X, round1(cut))} or more`; loTxt = `it was lower`;
  }
  if (hi.length < 2 || lo.length < 2) return null;
  const a = avg(hi.map(r => r.y)), b = avg(lo.map(r => r.y));
  const tail = Y.kind === 'bin'
    ? `${Y.on} ${Math.round(a * 100)}% of the time vs ${Math.round(b * 100)}% otherwise`
    : `${lbl(Y)} averaged ${fmtVal(Y, a)} vs ${fmtVal(Y, b)} ${X.kind === 'bin' ? '(' + loTxt + ')' : 'on the other days'}`;
  const when = lag ? (Y.group === 'sleep' ? 'The night after ' : 'The day after ') : X.group === 'sleep' ? 'After nights when ' : 'On days when ';
  return { text: when + hiTxt + ', ' + tail + '.', a, b, hi: hi.length, lo: lo.length };
}

const tCrit = df => 1.96 + 5 / df;
const rank = v => v.group === 'sleep' ? 0 : v.group === 'behavior' || v.group === 'context' ? 1 : 2;

/** Core analysis. Returns structured findings used by the Insights tab and PDFs. */
export async function analyze(from, to, all) {
  const M = await buildDays(from, to, all);
  const { list, byKey, vars } = M;
  const anxOn = db.anxietyOn();
  const usable = vars.filter(v => anxOn || v.key !== 'anx');
  const coverage = usable.map(v => ({ v, n: list.filter(d => v.get(d) != null).length }));
  const cov = new Map(coverage.map(c => [c.v.key, c.n]));
  const found = [];
  const consider = (X, Y, pairs, lag) => {
    const n = pairs.length; if (n < 8) return;
    if (X.kind === 'bin') { const k = pairs.filter(p => p.x === 1).length; if (k < 3 || n - k < 3) return; }
    if (Y.kind === 'bin') { const k = pairs.filter(p => p.y === 1).length; if (k < 2 || n - k < 2) return; }
    const r = pearson(pairs.map(p => p.x), pairs.map(p => p.y)); if (r === null) return;
    const t = Math.abs(r) * Math.sqrt((n - 2) / Math.max(1e-9, 1 - r * r));
    if (Math.abs(r) < .3 || t < tCrit(n - 2)) return;
    const s = sentence(X, Y, pairs, lag); if (!s) return;
    found.push({ X, Y, r, n, t, lag, text: s.text, a: s.a, b: s.b });
  };
  for (let i = 0; i < usable.length; i++) for (let j = i + 1; j < usable.length; j++) {
    let X = usable[i], Y = usable[j]; if (X.fam && X.fam === Y.fam) continue;
    if ((X.key === 'nightmare' && Y.key === 'badDream') || (X.key === 'badDream' && Y.key === 'nightmare')) continue;
    if (rank(X) > rank(Y) || (rank(X) === rank(Y) && false)) [X, Y] = [Y, X];
    // daytime behaviours cannot explain the same day's "last night" sleep: that is covered by the lag below
    const pairs = []; list.forEach(d => { const x = X.get(d), y = Y.get(d); if (x != null && y != null) pairs.push({ x, y }); });
    consider(X, Y, pairs, false);
  }
  // previous day (and evening) -> that night's sleep, and the next day
  const A = usable.filter(v => (v.group === 'behavior' || v.group === 'outcome'));
  const B = usable.filter(v => v.group === 'sleep' || v.group === 'outcome');
  for (const X of A) for (const Y of B) {
    if (X.key === Y.key || (X.key === 'mood' && Y.key === 'anx') || (X.key === 'anx' && Y.key === 'mood')) { if (X.key === Y.key) continue; }
    const pairs = []; list.forEach(d => { const nx = byKey.get(dateKey(addDays(fromKey(d.key), 1))); if (!nx) return; const x = X.get(d), y = Y.get(nx); if (x != null && y != null) pairs.push({ x, y }); });
    consider(X, Y, pairs, true);
  }
  found.sort((p, q) => q.t - p.t);
  // de-duplicate: keep the strongest of near-identical (same X,Y family & direction)
  const seen = new Set(), top = [];
  for (const f of found) { const k = f.X.key + '>' + f.Y.key + (f.lag ? 'L' : ''); if (seen.has(k)) continue; seen.add(k); top.push(f); }
  const theme = f => (f.X.group === 'sleep' || f.Y.group === 'sleep') ? 'Sleep and dreams' : (f.X.key === 'anx' || f.Y.key === 'anx') ? 'Anxiety' : (f.X.key === 'mood' || f.Y.key === 'mood') ? 'Mood' : 'Other';
  const themes = {}; top.forEach(f => (themes[theme(f)] = themes[theme(f)] || []).push(f));

  // good vs hard days
  const moodDays = list.filter(d => d.mood != null);
  let goodHard = null;
  if (moodDays.length >= 9) {
    const good = moodDays.filter(d => d.mood >= 4), hard = moodDays.filter(d => d.mood <= 2.5);
    if (good.length >= 3 && hard.length >= 3) {
      const rows = [];
      usable.filter(v => v.key !== 'mood').forEach(v => {
        const g = good.map(d => v.get(d)).filter(x => x != null), h = hard.map(d => v.get(d)).filter(x => x != null);
        if (g.length < 3 || h.length < 3) return;
        const all2 = g.concat(h), s = sd(all2); if (!s) return;
        const d = Math.abs(avg(g) - avg(h)) / s; if (d < .5) return;
        rows.push({ v, g: avg(g), h: avg(h), d });
      });
      rows.sort((p, q) => q.d - p.d);
      goodHard = { good: good.length, hard: hard.length, rows: rows.slice(0, 8) };
    }
  }
  // weekday patterns
  const weekdays = [];
  if (list.length >= 21) {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    [['mood', .4], ['anx', 1.2], ['sleepHrs', .6], ['sleepQ', .6]].forEach(([k, th]) => {
      const v = usable.find(x => x.key === k); if (!v) return;
      const g = names.map((nm, i) => { const vals = list.filter(d => d.dow === i).map(d => v.get(d)).filter(x => x != null); return { nm, n: vals.length, m: vals.length >= 3 ? avg(vals) : null }; }).filter(x => x.m != null);
      if (g.length < 5) return;
      g.sort((a, b) => b.m - a.m); const hi = g[0], lo = g[g.length - 1];
      if (hi.m - lo.m >= th) weekdays.push({ v, hi, lo });
    });
  }
  // trends: first half vs second half
  const trends = [];
  [['mood', .3], ['anx', 1], ['sleepHrs', .5], ['sleepQ', .5], ['caffeine', .75], ['alcohol', .5], ['work', .4], ['home', .4]].forEach(([k, th]) => {
    const v = usable.find(x => x.key === k); if (!v || list.length < 14) return;
    const mid = Math.floor(list.length / 2), a = list.slice(0, mid).map(d => v.get(d)).filter(x => x != null), b = list.slice(mid).map(d => v.get(d)).filter(x => x != null);
    if (a.length < 5 || b.length < 5) return;
    const da = avg(a), db2 = avg(b); if (Math.abs(db2 - da) >= th) trends.push({ v, a: da, b: db2, up: db2 > da });
  });
  // sleep summary
  const sv = k => list.map(d => usable.find(x => x.key === k).get(d)).filter(x => x != null);
  const sleep = { hrs: sv('sleepHrs'), q: sv('sleepQ'), wk: sv('wakings'), nm: sv('nightmare'), rc: sv('recall'), bad: sv('badDream') };
  return { M, list, usable, coverage, cov, found: top, themes, goodHard, weekdays, trends, sleep, anxOn };
}

/** Plain-language sentences for the "what I analyzed" line. */
export function coverageLine(res) {
  const have = res.coverage.filter(c => c.n >= 8).map(c => c.v.label);
  const few = res.coverage.filter(c => c.n > 0 && c.n < 8 && c.v.group !== 'context' && !c.v.key.startsWith('t:') && !c.v.key.startsWith('skip-')).map(c => c.v.label);
  return { have, few };
}
export const rangeFor = (kind, month) => {
  const today = dateKey();
  if (kind === 'month') { const [y, m] = month.split('-').map(Number); const last = new Date(y, m, 0).getDate(); const to = `${month}-${String(last).padStart(2, '0')}`; return { from: `${month}-01`, to: to > today ? today : to }; }
  if (kind === '30') return { from: dateKey(addDays(new Date(), -29)), to: today };
  if (kind === '90') return { from: dateKey(addDays(new Date(), -89)), to: today };
  if (kind === '180') return { from: dateKey(addDays(new Date(), -179)), to: today };
  return { from: '0000-01-01', to: today };
};

/** Writes the full "connections" story into a Pdf doc. */
export function sleepSummaryLines(res) {
  const s = res.sleep, out = [], pct = (a, b) => Math.round(a / b * 100) + '%';
  if (s.hrs.length >= 3) out.push(`Sleep: averaged ${round1(avg(s.hrs))} hrs over ${s.hrs.length} logged nights (range ${round1(Math.min(...s.hrs))} to ${round1(Math.max(...s.hrs))}).`);
  if (s.q.length >= 3) out.push(`Sleep quality averaged ${round1(avg(s.q))}/5 over ${s.q.length} nights.`);
  if (s.wk.length >= 3) out.push(`You woke during the night on ${s.wk.filter(x => x > 0).length} of ${s.wk.length} nights (${pct(s.wk.filter(x => x > 0).length, s.wk.length)}).`);
  if (s.rc.length >= 3) out.push(`You remembered a dream on ${s.rc.filter(x => x).length} of ${s.rc.length} logged mornings.`);
  if (s.nm.length >= 3 && s.nm.some(x => x)) out.push(`Nightmares: ${s.nm.filter(x => x).length} of ${s.nm.length} logged nights.`);
  return out;
}
export function noticeLines(res) {
  const out = [];
  res.trends.forEach(t => out.push(`${t.v.label[0].toUpperCase() + t.v.label.slice(1)} has been trending ${t.up ? 'up' : 'down'}: ${fmtVal(t.v, t.a)} in the first half of this period, ${fmtVal(t.v, t.b)} in the second half.`));
  res.weekdays.forEach(w => out.push(`${lbl(w.v)[0].toUpperCase() + lbl(w.v).slice(1)} runs highest on ${w.hi.nm}s (${fmtVal(w.v, w.hi.m)}) and lowest on ${w.lo.nm}s (${fmtVal(w.v, w.lo.m)}).`));
  return out;
}
export { fmtVal };
