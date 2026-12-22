// report.js — readable PDF backup (with a hidden restorable copy of all data) and the Monthly Insight Report.
import { Pdf, PW, M, clean } from './pdf.js';
import * as db from './db.js';
import { h, openOverlay, MOODS, dateKey, fromKey, addDays, fmtLong, fmtTime, monthLabel, avg, round1, VERSION, toast, deliverFile } from './util.js';
import { buildModel, compare, lag, coping, factorDefs } from './anxinsights.js';
import { mealsOf, migrateFactor } from './anxiety.js';
import { collectData } from './backup.js';
import { dreamMeta, titleOf } from './entry.js';
import { isNote, nightOf, writtenLine, hasDay } from './about.js';
import { analyze, coverageLine, rangeFor, sleepSummaryLines, noticeLines, strengthWord, fmtVal } from './connections.js';

export const DATA_BEGIN = '%JOURNAL-DATA-BEGIN\n', DATA_END = '\n%JOURNAL-DATA-END';
const accent = () => { try { return JTheme.palette(JTheme.load(), 'light').accentText; } catch (e) { return '#0f766e'; } };
const pct = v => Math.round(v * 100) + '%';
const mname = v => v == null ? 'not logged' : MOODS[Math.max(0, Math.min(4, Math.round(v) - 1))].label;
const dlabel = k => fromKey(k).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const dlong = k => fromKey(k).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const tlabel = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function pearson(xs, ys) {
  const n = xs.length; if (n < 7) return null;
  const mx = avg(xs), my = avg(ys); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
const strength = r => { const a = Math.abs(r); return a < .2 ? 'little to no' : a < .4 ? 'a weak' : a < .6 ? 'a moderate' : 'a strong'; };

const v = x => x !== null && x !== undefined;
/** "Sleep 6.5 hrs  |  Bed 10:45 PM  | ..." */
export function nightLine(f) {
  if (!f) return '';
  const p = [], ct = t => new Date(`2000-01-01T${t}`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (v(f.sleepHrs)) p.push(`Sleep ${f.sleepHrs} hrs`);
  if (f.night?.bed) p.push(`Bed ${ct(f.night.bed)}`);
  if (f.night?.wake) p.push(`Up ${ct(f.night.wake)}`);
  if (f.night) { const m = dreamMeta(f.night); if (m) p.push(m.replaceAll(' | ', '  |  ')); }
  return p.join('  |  ');
}
/** One-line summary of a day's factors, e.g. "Mood 4/5  |  Caffeine 3 cups  |  Work stress 2/3 ..." */
export function dayLine(f) {
  if (!f) return '';
  const p = []; f = migrateFactor(f);
  if (v(f.mood)) p.push(`Mood ${f.mood}/5`);
  if (v(f.energy)) p.push(`Energy ${f.energy}/5`);
  if (v(f.workStress)) p.push(`Work stress ${f.workStress}/3`);
  if (v(f.homeStress)) p.push(`Home stress ${f.homeStress}/3`);
  if (v(f.alcohol)) { const nm = { beer: 'beer', wine: 'wine', shots: 'shot', mixed: 'mixed drink', other: 'other' }; const det = f.alcoholDetail ? Object.entries(f.alcoholDetail).filter(([, c]) => c > 0).map(([k, c]) => `${c} ${nm[k] || k}${c > 1 && k !== 'wine' && k !== 'other' ? 's' : ''}`).join(', ') : ''; p.push(`Alcohol ${f.alcohol}${det ? ' (' + det + ')' : ''}${f.alcoholNote ? ' - ' + f.alcoholNote : ''}`); }
  if (v(f.caffeineCups)) p.push(`Caffeine ${f.caffeineCups} cup${f.caffeineCups === 1 ? '' : 's'}`);
  if (v(f.caffeineAfter2pm)) p.push(f.caffeineAfter2pm ? 'Caffeine after 2pm' : 'No caffeine after 2pm');
  if (v(f.exercise)) p.push(`Exercise: ${f.exercise}`);
  const m = mealsOf(f); if (m) p.push(m.length ? `Skipped: ${m.join(', ')}` : 'Skipped no meals');
  if (v(f.lateScreens)) p.push(f.lateScreens ? 'Late screens' : 'No late screens');
  if (v(f.anxiety) && db.anxietyOn()) p.push(`Anxiety ${f.anxiety}/10`);
  db.setting('customFactors', []).forEach(c => { const x = (f.custom || {})[c.id]; if (v(x)) p.push(`${c.name}: ${x === true ? 'yes' : x === false ? 'no' : x}`); });
  return p.join('  |  ');
}

/* ---------- shared log rendering ---------- */
async function loadThumbs(doc, entries, cache) {
  for (const e of entries) for (const id of (e.photos || []).slice(0, 4)) {
    if (cache.has(id)) continue;
    try { const r = await db.get('photos', id); cache.set(id, r && (r.thumb || r.blob) ? await doc.loadImage(r.thumb || r.blob) : null); } catch (err) { cache.set(id, null); }
  }
}
function renderDay(doc, k, es, cs, f, cache) {
  doc.ensure(90); doc.y += 8;
  const moods = f && f.mood != null ? [f.mood] : es.map(e => e.mood).filter(v), peaks = [...cs.map(c => c.level), f?.anxiety].filter(v), peak = peaks.length ? Math.max(...peaks) : null;
  doc.rect(M, doc.y, PW - 2 * M, 22, '#eef3f2');
  doc.textAt(M + 8, doc.y + 15, dlong(k), { size: 11, font: 'b', color: '#111111' });
  const right = [moods.length ? `Mood ${round1(avg(moods))}/5` : '', peak !== null ? `Peak anxiety ${peak}/10` : ''].filter(Boolean).join('   ');
  doc.textAt(PW - M - 8, doc.y + 15, right, { size: 9, color: '#444444', align: 'r' });
  doc.y += 24;
  const o = { size: 8.5, color: '#555555', gap: 4, x: M + 4, width: PW - 2 * M - 8 }, nl = nightLine(f), fl = dayLine(f);
  if (nl) doc.para('Night before: ' + nl, o);
  if (f?.night?.text) doc.para('Dream: ' + f.night.text, { ...o, font: 'i', size: 9.5 });
  if (fl) doc.para('Day factors: ' + fl, o);
  es.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach(e => {
    doc.ensure(50);
    doc.para([(isNote(e) ? 'Note, ' : '') + tlabel(e.createdAt), e.mood ? `Mood: ${mname(e.mood)} (${e.mood}/5)` : '', writtenLine(e) || '', e.favorite ? '* Favorite' : ''].filter(Boolean).join('   '), { size: 8.5, color: '#666666', gap: 1, x: M + 4 });
    if (e.title) doc.para(e.title, { size: 11.5, font: 'b', gap: 2, x: M + 4, width: PW - 2 * M - 8 });
    if (e.text && e.text.trim() !== e.title) doc.para(e.text, { size: 10, gap: 3, x: M + 4, width: PW - 2 * M - 8 });
    if (e.dream && !f?.night?.own) { doc.para('Dreams & sleep' + (dreamMeta(e.dream) ? ' (' + dreamMeta(e.dream) + ')' : ''), { size: 9, font: 'b', color: '#555555', gap: 1, x: M + 4 }); if (e.dream.text) doc.para(e.dream.text, { size: 9.5, font: 'i', gap: 3, x: M + 4, width: PW - 2 * M - 8 }); }
    if ((e.tags || []).length) doc.para(e.tags.map(t => '#' + t).join('  '), { size: 8.5, color: doc.accent, gap: 3, x: M + 4 });
    doc.imageRow((e.photos || []).slice(0, 4).map(id => cache.get(id)).filter(Boolean));
    if ((e.photos || []).length > 4) doc.para(`(+${e.photos.length - 4} more photos, stored in the app)`, { size: 8, color: '#777777', x: M + 4 });
  });
  cs.sort((a, b) => a.timestamp.localeCompare(b.timestamp)).forEach(c => {
    const bits = [`Anxiety check-in ${tlabel(c.timestamp)}: level ${c.level}/10` + (c.levelAfter != null ? ` -> ${c.levelAfter} after` : '')];
    if (c.durationMin != null) bits.push(`peak ~${c.durationMin} min`); if (c.situation) bits.push(`situation: ${c.situation}`);
    if ((c.sensations || []).length) bits.push(`body: ${c.sensations.join(', ')}`); if (c.thought) bits.push(`first thought: "${c.thought}"`);
    if (c.action) bits.push(`did: ${c.action}${c.helped ? ` (helped: ${c.helped})` : ''}`);
    doc.bullet(bits.join(' | '), { size: 9 });
  });
}
async function renderLog(doc, days, cache) {
  for (const d of days) { await loadThumbs(doc, d.es, cache); renderDay(doc, d.k, d.es, d.cs, d.f, cache); }
}
/** One mood per day: the Quick Log tap if there is one, else the average of that day's entries. */
function dayMoods(entries, factors) {
  return groupByDay(entries, [], factors).map(d => d.f?.mood ?? avg(d.es.map(e => e.mood).filter(v))).filter(m => m != null);
}
function groupByDay(entries, checkins, factors) {
  const m = new Map(), get = k => m.get(k) || m.set(k, { k, es: [], cs: [], f: null }).get(k);
  entries.forEach(e => get(e.dateKey).es.push(e)); checkins.forEach(c => get(c.dateKey).cs.push(c)); factors.forEach(f => get(f.dateKey).f = f);
  return [...m.values()].sort((a, b) => a.k.localeCompare(b.k));
}
function notesSection(doc, n) {
  if (!n) return; const any = n.startDate || n.context || ['symptoms', 'questions', 'meds', 'helps', 'doesnt'].some(k => (n[k] || []).length); if (!any) return;
  doc.h2('Anxiety Notes');
  if (n.startDate) doc.para('Started: ' + n.startDate, { size: 10 }); if (n.context) doc.para(n.context, { size: 10 });
  [['symptoms', 'Symptoms'], ['meds', 'Medications / supplements'], ['helps', 'What helps'], ['doesnt', 'What does not help'], ['questions', 'Questions for my doctor']].forEach(([k, l]) => { if ((n[k] || []).length) { doc.h3(l); n[k].forEach(x => doc.bullet(x)); } });
}

/* ---------- Backup PDF (readable + restorable) ---------- */
export async function exportBackupPDF() {
  toast('Building PDF…');
  const data = await collectData();
  const entries = data.entries, checkins = data.checkins, factors = data.factors.map(migrateFactor);
  const doc = new Pdf('Journal backup - ' + dateKey(), accent());
  doc.h1('Journal Backup');
  doc.para(`Exported ${new Date().toLocaleString('en-US')}  |  App version ${VERSION}`, { size: 9, color: '#666666' });
  const days = new Set(entries.map(e => e.dateKey)), dates = entries.map(e => e.dateKey).sort();
  doc.tiles([{ v: entries.length, l: 'entries' }, { v: days.size, l: 'days written' }, { v: checkins.length, l: 'anxiety check-ins' }, { v: factors.length, l: 'days of factors' }, { v: data.photos.length, l: 'photos' }]);
  if (dates.length) doc.para(`Covers ${dlabel(dates[0])} ${dates[0].slice(0, 4)} to ${dlabel(dates[dates.length - 1])} ${dates[dates.length - 1].slice(0, 4)}. Entries are listed newest first.`, { size: 10 });
  doc.para('To restore: open the Journal app, go to Settings, tap Import, and choose this PDF. A complete copy of your data (including full-size photos) is stored inside this file. Photos below are small previews. This file is private, so store it somewhere safe.', { size: 9, color: '#555555' });
  notesSection(doc, data.anxietyNotes.find(n => n.id === 'main'));
  const byDay = groupByDay(entries, checkins, factors).reverse(), cache = new Map(); let month = '';
  for (const d of byDay) {
    if (d.k.slice(0, 7) !== month) { month = d.k.slice(0, 7); doc.newPage(); doc.h2(monthLabel(month)); }
    await loadThumbs(doc, d.es, cache); renderDay(doc, d.k, d.es, d.cs, d.f, cache);
  }
  const json = JSON.stringify(data).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const blob = await doc.build({ name: 'journal-data.json', text: DATA_BEGIN + json + DATA_END });
  await db.setSetting('lastExport', new Date().toISOString());
  deliverFile(`journal-backup-${dateKey()}.pdf`, blob, 'application/pdf', 'Readable log plus a restorable copy of everything. Save it to Files or iCloud Drive.');
}

/* ---------- Monthly Insight Report ---------- */
function dailyChart(doc, days) {
  const h = 170; doc.ensure(h + 36);
  const x0 = M + 24, x1 = PW - M - 24, top = doc.y + 8, bot = top + h - 34, n = days.length, step = (x1 - x0) / Math.max(1, n);
  const ym = v => bot - (v - 1) / 4 * (bot - top), ya = v => bot - v / 10 * (bot - top);
  for (let v = 1; v <= 5; v++) { doc.line(x0, ym(v), x1, ym(v), '#e5e7eb', .5); doc.textAt(x0 - 6, ym(v) + 3, String(v), { size: 7.5, color: '#666666', align: 'r' }); }
  [0, 5, 10].forEach(v => doc.textAt(x1 + 6, ya(v) + 3, String(v), { size: 7.5, color: '#b45309' }));
  days.forEach((d, i) => { const cx = x0 + step * (i + .5); if (d.anx !== null) doc.rect(cx - step * .3, ya(d.anx), step * .6, bot - ya(d.anx), '#f4b9a8'); });
  let seg = []; const segs = [seg];
  days.forEach((d, i) => { const cx = x0 + step * (i + .5); if (d.mood === null) { if (seg.length) segs.push(seg = []); } else seg.push([cx, ym(d.mood)]); });
  segs.forEach(s => doc.poly(s, doc.accent, 1.8)); segs.forEach(s => s.forEach(p => doc.dot(p[0], p[1], 2.2, doc.accent)));
  days.forEach((d, i) => { if (i % Math.ceil(n / 8) === 0) doc.textAt(x0 + step * (i + .5), bot + 12, d.k.slice(8).replace(/^0/, ''), { size: 7.5, color: '#666666', align: 'c' }); });
  doc.rect(x0, bot + 22, 10, 4, doc.accent); doc.textAt(x0 + 14, bot + 27, 'Mood (1 rough - 5 great, left axis)', { size: 8, color: '#444444' });
  doc.rect(x0 + 190, bot + 21, 8, 7, '#f4b9a8'); doc.textAt(x0 + 202, bot + 27, 'Peak anxiety that day (0-10, right axis)', { size: 8, color: '#444444' });
  doc.y = bot + 36;
}
function hbars(doc, rows, labelW = 110) {
  rows.forEach(r => { doc.ensure(16); const x = M + labelW, w = PW - 2 * M - labelW - 70, y = doc.y + 3;
    doc.textAt(M, y + 8, r.label, { size: 9 }); doc.rect(x, y, w, 9, '#e8eeed'); if (r.frac > 0) doc.rect(x, y, Math.max(2, w * Math.min(1, r.frac)), 9, r.color || doc.accent);
    doc.textAt(x + w + 6, y + 8, r.text, { size: 8.5, color: '#444444' }); doc.y += 15; });
  doc.y += 4;
}

export async function exportMonthlyReport(month) {
  toast('Building report…');
  const all = await db.loadAll(), notes = await db.get('anxietyNotes', 'main'), thr = db.setting('anxThreshold', 6);
  const inM = k => k.slice(0, 7) === month;
  const pm = (() => { const d = fromKey(month + '-01'); d.setMonth(d.getMonth() - 1); return dateKey(d).slice(0, 7); })();
  const entries = all.entries.filter(e => inM(e.dateKey)), checkins = all.checkins.filter(c => inM(c.dateKey)), factors = all.factors.filter(f => inM(f.dateKey)).map(migrateFactor);
  const prevEntries = all.entries.filter(e => e.dateKey.slice(0, 7) === pm);
  const [yy, mm] = month.split('-').map(Number), dim = new Date(yy, mm, 0).getDate(), todayK = dateKey();
  const doc = new Pdf('Journal - Monthly insight report - ' + monthLabel(month), accent());
  const byDay = groupByDay(entries, checkins, factors), dayMap = new Map(byDay.map(d => [d.k, d]));
  const days = []; for (let d = 1; d <= dim; d++) { const k = `${month}-${String(d).padStart(2, '0')}`; if (k > todayK) break;
    const x = dayMap.get(k) || { k, es: [], cs: [], f: null }; days.push({ ...x, mood: x.f?.mood ?? avg(x.es.map(e => e.mood).filter(v)), anx: x.cs.length || v(x.f?.anxiety) ? Math.max(...x.cs.map(c => c.level), x.f?.anxiety ?? 0) : null, tracked: !!(x.es.length || x.cs.length || x.f) }); }
  const model = buildModel({ entries, checkins, factors }, thr);

  doc.h1('Monthly Insight Report'); doc.para(monthLabel(month), { size: 15, font: 'b', color: '#222222', gap: 2 });
  doc.para(`Created ${new Date().toLocaleDateString('en-US')} on your device. Private: nothing was uploaded anywhere.`, { size: 8.5, color: '#666666' });
  if (!entries.length && !checkins.length && !factors.length) { doc.para('There is no data recorded for this month.', { size: 11 }); deliverFile(`journal-report-${month}.pdf`, await doc.build(), 'application/pdf'); return; }

  const moods = days.map(d => d.mood).filter(m => m != null), lvls = checkins.map(c => c.level), written = new Set(entries.map(e => e.dateKey)).size;
  doc.tiles([{ v: entries.length, l: 'entries' }, { v: `${written}/${days.length}`, l: 'days written' }, { v: moods.length ? round1(avg(moods)) : '-', l: 'avg mood (of 5)' }, { v: checkins.length, l: 'anxiety check-ins' }, { v: lvls.length ? round1(avg(lvls)) : '-', l: 'avg anxiety (of 10)' }, { v: model.anxious.length, l: `days >= ${thr} anxiety` }]);

  /* --- Summary --- */
  doc.h2('Summary');
  const S = [];
  S.push(`You wrote ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} on ${written} of ${days.length} days.`);
  if (moods.length) {
    const prevMoods = dayMoods(prevEntries, all.factors.filter(f => f.dateKey.slice(0, 7) === pm));
    const pmAvg = prevMoods.length ? avg(prevMoods) : null, a = avg(moods);
    S.push(`Average mood was ${round1(a)} of 5 (${mname(a)})` + (pmAvg !== null ? `, ${Math.abs(a - pmAvg) < .15 ? 'about the same as' : a > pmAvg ? 'up from' : 'down from'} ${round1(pmAvg)} last month.` : '.'));
    const dm = days.filter(d => d.mood !== null).sort((x, y) => y.mood - x.mood);
    if (dm.length > 1) S.push(`Best day: ${dlabel(dm[0].k)} (mood ${round1(dm[0].mood)}). Toughest day: ${dlabel(dm[dm.length - 1].k)} (mood ${round1(dm[dm.length - 1].mood)}).`);
    const tg = new Map(); entries.forEach(e => (e.tags || []).forEach(t => (tg.get(t) || tg.set(t, []).get(t)).push(e.mood)));
    const top = [...tg.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4); if (top.length) S.push('Most-used tags: ' + top.map(([t, v]) => `#${t} (${v.length}x${v.some(x => x != null) ? `, avg mood ${round1(avg(v.filter(x => x != null)))}` : ''})`).join(', ') + '.');
  }
  if (checkins.length) {
    const pk = checkins.reduce((a, c) => c.level > a.level ? c : a);
    S.push(`You logged ${checkins.length} anxiety check-in${checkins.length > 1 ? 's' : ''} on ${new Set(checkins.map(c => c.dateKey)).size} days. Average level ${round1(avg(lvls))}/10; highest was ${pk.level}/10 on ${dlabel(pk.dateKey)}.`);
    const bands = Array(8).fill(0); checkins.forEach(c => bands[Math.floor(new Date(c.timestamp).getHours() / 3)]++);
    const tb = bands.indexOf(Math.max(...bands)), hr = x => { const q = x % 24; return (q % 12 || 12) + (q < 12 ? 'am' : 'pm'); }; S.push(`Most check-ins happened between ${hr(tb * 3)} and ${hr(tb * 3 + 3)}.`);
    const sc = new Map(); checkins.forEach(c => (c.sensations || []).forEach(s => sc.set(s, (sc.get(s) || 0) + 1)));
    if (sc.size) S.push('Most common body sensations: ' + [...sc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => `${x[0]} (${x[1]}x)`).join(', ') + '.');
    const cp = coping(checkins).filter(r => r.drop > 0); if (cp.length) S.push(`What helped most: ${cp[0].action} (average drop of ${round1(cp[0].drop)} points over ${cp[0].n} use${cp[0].n > 1 ? 's' : ''}).`);
  } else if (db.anxietyOn()) S.push('No anxiety check-ins were logged this month.');
  // one night per day: Quick Log taps override the entry's dream section
  const nights = days.map(d => { const n = nightOf(d.f, d.es); return n ? { ...n, mood: d.mood } : null; }).filter(Boolean);
  if (nights.length) {
    const dq = nights.map(n => n.quality).filter(x => x != null), nm = nights.filter(n => n.type === 'nightmare').length, wk = nights.filter(n => n.text).length;
    S.push(`Dreams and sleep were noted on ${nights.length} ${nights.length === 1 ? 'day' : 'days'}${wk ? ` (${wk} with a dream written down)` : ''}${dq.length ? `; average sleep quality ${round1(avg(dq))}/5` : ''}${nm ? `; ${nm} nightmare${nm > 1 ? 's' : ''}` : ''}.`);
    const by = test => nights.filter(n => n.quality != null && test(n.quality) && n.mood != null).map(n => n.mood), lo = by(q => q <= 2), hi = by(q => q >= 4);
    if (lo.length >= 2 && hi.length >= 2) S.push(`Mood averaged ${round1(avg(lo))}/5 on days with poor sleep (1-2) vs ${round1(avg(hi))}/5 on days with good sleep (4-5).`);
  }
  const fAvg = (key) => { const v = factors.map(f => f[key]).filter(x => x != null); return v.length ? round1(avg(v)) : null; };
  const fb = [['sleepHrs', 'sleep', 'hrs'], ['caffeineCups', 'caffeine', 'cups'], ['workStress', 'work stress', '/3'], ['homeStress', 'home stress', '/3'], ['energy', 'energy', '/5']].map(([k, l, u]) => { const a = fAvg(k); return a === null ? null : `${l} ${a}${u[0] === '/' ? u : ' ' + u}`; }).filter(Boolean);
  if (factors.length) S.push(`Sleep or day factors were logged on ${factors.length} days (${factors.filter(hasDay).length} with day factors).${fb.length ? ` Averages: ${fb.join(', ')}.` : ''}`);
  S.forEach(s => doc.bullet(s));

  /* --- Charts --- */
  doc.h2('Mood and anxiety through the month');
  dailyChart(doc, days);
  const dist = [5, 4, 3, 2, 1].map(v => ({ label: MOODS[v - 1].label, n: moods.filter(m => Math.round(m) === v).length, color: MOODS[v - 1].color }));
  if (moods.length) { doc.h3('Mood distribution (days)'); hbars(doc, dist.map(r => ({ label: r.label, frac: r.n / Math.max(...dist.map(x => x.n), 1), text: `${r.n} (${pct(r.n / moods.length)})`, color: r.color }))); }
  if (checkins.length) { const names = ['12-3am', '3-6am', '6-9am', '9am-12', '12-3pm', '3-6pm', '6-9pm', '9pm-12'], b = Array(8).fill(0); checkins.forEach(c => b[Math.floor(new Date(c.timestamp).getHours() / 3)]++);
    doc.h3('When anxiety check-ins happen'); hbars(doc, names.map((l, i) => ({ label: l, frac: b[i] / Math.max(...b, 1), text: String(b[i]), color: '#e08a6a' }))); }

  renderConnections(doc, await analyze(days[0].k, days[days.length - 1].k, all));

  /* --- Anxiety days vs calm days --- */
  if (db.anxietyOn()) {
    doc.h2('Anxiety days vs calm days');
    if (model.tracked.length < 14 || model.anxious.length < 2 || model.calm.length < 2) doc.para(`Needs at least 14 tracked days with 2+ anxiety days and 2+ calm days. This month: ${model.tracked.length} tracked, ${model.anxious.length} anxiety (>= ${thr}), ${model.calm.length} calm.`, { size: 10 });
    else {
      const c = compare(model), fmt = (d, v) => d.kind === 'bool' ? pct(v) : round1(v) + (d.unit ? ' ' + d.unit : '');
      if (c.factors.length) doc.table(['Factor', 'Anxiety days', 'Calm days'], c.factors.slice(0, 10).map(f => [f.def.alt ? `${f.def.label} (vs ${f.def.alt})` : f.def.label, fmt(f.def, f.a), fmt(f.def, f.c)]), [{ w: .5 }, { w: .25, a: 'r' }, { w: .25, a: 'r' }]);
      if (c.tags.length) { doc.h3('Tags (share of entry-days)'); c.tags.slice(0, 5).forEach(t => doc.bullet(`${t.label}: ${pct(t.a)} of anxiety days vs ${pct(t.c)} of calm days`)); }
      if (c.words.length) { doc.h3('Common words'); c.words.slice(0, 6).forEach(t => doc.bullet(`${t.label}: ${pct(t.a)} of anxiety-day entries vs ${pct(t.c)} on calm days`)); }
      const L = lag(model).slice(0, 5); if (L.length) { doc.h3('Yesterday -> today'); L.forEach(r => doc.bullet(`Next-day peak anxiety averaged ${round1(r.a)} ${r.desc[0]} vs ${round1(r.b)} ${r.desc[1]}.`)); }
    }
    const cp = coping(checkins);
    if (cp.length) { doc.h3('Coping effectiveness'); doc.table(['What you did', 'Avg drop', 'Times'], cp.map(r => [r.action, (r.drop > 0 ? '-' : r.drop < 0 ? '+' : '') + round1(Math.abs(r.drop)) + ' pts', r.n]), [{ w: .6 }, { w: .22, a: 'r' }, { w: .18, a: 'r' }]); }
    notesSection(doc, notes);
    doc.para('This is a personal tracking summary, not medical advice. Patterns to explore, not proven causes.', { size: 9, font: 'i', color: '#555555' });
  }

  /* --- Full log --- */
  doc.newPage(); doc.h2('Full log: ' + monthLabel(month));
  await renderLog(doc, byDay, new Map());
  deliverFile(`journal-report-${month}.pdf`, await doc.build(), 'application/pdf', 'Summary, charts, correlations and every entry for the month.');
}


/** Shared "connections across everything" section. */
function renderConnections(doc, res) {
  doc.h2('Connections across everything');
  doc.para('Every logged item was compared with every other: mood, anxiety, sleep, sleep quality, dreams and nightmares, caffeine, alcohol, exercise, work and home stress, meals, tags, custom factors and how much you wrote. Same-day links and "yesterday to today" links are both checked. A link is only listed when there are at least 8 overlapping days and it is clearly stronger than chance (|r| of 0.3 or more). With so many comparisons, a few can still be coincidence. These are patterns to explore, not proven causes.', { size: 9, color: '#555555' });
  const cl = coverageLine(res);
  doc.para(`Analyzed ${res.list.length} days with data. Enough data to compare: ${cl.have.join(', ') || 'nothing yet'}.` + (cl.few.length ? ` Needs more days: ${cl.few.join(', ')}.` : ''), { size: 9, color: '#555555' });
  const sl = sleepSummaryLines(res); if (sl.length) { doc.h3('Sleep and dreams at a glance'); sl.forEach(s => doc.bullet(s)); }
  const nl = noticeLines(res); if (nl.length) { doc.h3('Trends and rhythms'); nl.forEach(s => doc.bullet(s)); }
  if (!res.found.length) { doc.h3('Connections'); doc.para('No clear connections yet. Keep logging factors, sleep and dreams on the same days. Patterns start to appear after about 2 to 3 weeks of consistent entries.', { size: 10 }); }
  else {
    doc.h3('Standouts');
    const top = res.found.slice(0, 8); top.forEach(f => doc.bullet(`${f.text} (${strengthWord(f.r)} ${f.r > 0 ? 'positive' : 'negative'} link, r = ${f.r.toFixed(2)}, ${f.n} days)`));
    Object.entries(res.themes).forEach(([name, fs]) => { const rest = fs.filter(f => !top.includes(f)).slice(0, 5); if (!rest.length) return; doc.h3(name); rest.forEach(f => doc.bullet(`${f.text} (r = ${f.r.toFixed(2)}, ${f.n} days)`, { size: 9.5 })); });
    doc.h3('Strongest links table');
    doc.table(['If / when', 'Then', 'r', 'Days', 'Timing'], res.found.slice(0, 20).map(f => [f.X.label[0].toUpperCase() + f.X.label.slice(1), f.Y.label, (f.r > 0 ? '+' : '') + f.r.toFixed(2), f.n, f.lag ? 'next day' : 'same day']),
      [{ w: .32 }, { w: .3 }, { w: .1, a: 'r' }, { w: .1, a: 'r' }, { w: .18 }], 8.5);
  }
  if (res.goodHard) {
    const g = res.goodHard; doc.h3(`Good days vs hard days (${g.good} good, ${g.hard} hard)`);
    doc.para('Good days: mood 4 or higher. Hard days: mood 2.5 or lower. Only the biggest differences are shown.', { size: 9, color: '#555555' });
    doc.table(['What was logged', 'Good days', 'Hard days'], g.rows.map(r => [r.v.label[0].toUpperCase() + r.v.label.slice(1), fmtVal(r.v, r.g), fmtVal(r.v, r.h)]), [{ w: .5 }, { w: .25, a: 'r' }, { w: .25, a: 'r' }], 9);
  }
}

/** Longer-range report: last 30/90/180 days or all time. No full log (use the backup PDF for that). */
export async function exportConnectionsReport(kind) {
  toast('Building report…');
  const { from, to } = rangeFor(kind), all = await db.loadAll(), res = await analyze(from, to, all);
  const title = { 30: 'Last 30 days', 90: 'Last 90 days', 180: 'Last 6 months', all: 'All time' }[kind];
  const doc = new Pdf('Journal - Connections report - ' + title, accent());
  doc.h1('Connections Report'); doc.para(title + (res.list.length ? ` (${dlong(res.list[0].key)} to ${dlong(res.list[res.list.length - 1].key)})` : ''), { size: 13, font: 'b', color: '#222222', gap: 2 });
  doc.para(`Created ${new Date().toLocaleDateString('en-US')} on your device. Private: nothing was uploaded anywhere.`, { size: 8.5, color: '#666666' });
  if (!res.list.length) { doc.para('There is no data recorded for this period.', { size: 11 }); deliverFile(`journal-connections-${kind}.pdf`, await doc.build(), 'application/pdf'); return; }
  const M = res.M, moods = res.list.map(d => d.mood).filter(m => m != null), lv = M.checkins.map(c => c.level);
  doc.tiles([{ v: res.list.length, l: 'days with data' }, { v: M.entries.length, l: 'entries' }, { v: moods.length ? round1(avg(moods)) : '-', l: 'avg mood (of 5)' }, { v: res.sleep.hrs.length ? round1(avg(res.sleep.hrs)) : '-', l: 'avg sleep (hrs)' }, { v: res.sleep.q.length ? round1(avg(res.sleep.q)) : '-', l: 'avg sleep quality' }, { v: lv.length ? round1(avg(lv)) : '-', l: 'avg anxiety level' }]);
  renderConnections(doc, res);
  if (db.anxietyOn()) {
    const thr = db.setting('anxThreshold', 6), model = buildModel({ entries: M.entries, checkins: M.checkins, factors: M.factors }, thr);
    if (model.tracked.length >= 14 && model.anxious.length >= 2 && model.calm.length >= 2) {
      doc.h2('Anxiety days vs calm days');
      const c = compare(model), fmt = (d, v) => d.kind === 'bool' ? pct(v) : round1(v) + (d.unit ? ' ' + d.unit : '');
      if (c.factors.length) doc.table(['Factor', 'Anxiety days', 'Calm days'], c.factors.slice(0, 10).map(f => [f.def.alt ? `${f.def.label} (vs ${f.def.alt})` : f.def.label, fmt(f.def, f.a), fmt(f.def, f.c)]), [{ w: .5 }, { w: .25, a: 'r' }, { w: .25, a: 'r' }], 9);
      if (c.words.length) { doc.h3('Common words'); c.words.slice(0, 6).forEach(t => doc.bullet(`${t.label}: ${pct(t.a)} of anxiety-day entries vs ${pct(t.c)} on calm days`)); }
    }
    const cp = coping(M.checkins);
    if (cp.length) { doc.h3('Coping effectiveness'); doc.table(['What you did', 'Avg drop', 'Times'], cp.map(r => [r.action, (r.drop > 0 ? '-' : r.drop < 0 ? '+' : '') + round1(Math.abs(r.drop)) + ' pts', r.n]), [{ w: .6 }, { w: .22, a: 'r' }, { w: .18, a: 'r' }], 9); }
  }
  doc.para('This is a personal tracking summary, not medical advice. Patterns to explore, not proven causes.', { size: 9, font: 'i', color: '#555555' });
  deliverFile(`journal-connections-${kind}.pdf`, await doc.build(), 'application/pdf', 'Connections between mood, sleep, dreams, anxiety and daily factors.');
}

/** Report picker -> builds the report. Used from Insights and Settings. */
export function openMonthlyPicker() {
  openOverlay('Reports', (body, api) => {
    const now = new Date(), cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const inp = h('input', { id: 'mr-m', type: 'month', value: cur, max: cur });
    const per = h('select', { id: 'mr-p' }, [['month', 'One month (with full log)'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['180', 'Last 6 months'], ['all', 'All time']].map(([v, l]) => h('option', { value: v }, l)));
    const mf = h('div', { class: 'field' }, h('label', { for: 'mr-m' }, 'Month'), inp);
    per.addEventListener('change', () => { mf.style.display = per.value === 'month' ? '' : 'none'; });
    const btn = h('button', { class: 'btn primary big block', onclick: async () => {
      btn.disabled = true; btn.textContent = 'Building…';
      try { if (per.value === 'month') { if (inp.value) await exportMonthlyReport(inp.value); } else await exportConnectionsReport(per.value); }
      catch (e) { toast('Could not build the report: ' + e.message); }
      btn.disabled = false; btn.textContent = 'Create PDF';
    } }, 'Create PDF');
    body.append(h('p', { class: 'muted' }, 'A PDF with a summary, charts and how mood, sleep, dreams, anxiety and your daily factors connect. The monthly version also includes every entry.'),
      h('div', { class: 'field' }, h('label', { for: 'mr-p' }, 'Period'), per), mf, btn,
      h('p', { class: 'muted small' }, 'Built on your phone. Nothing is uploaded. After it is made you can view it here or save it.'));
  });
}
