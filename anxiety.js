// anxiety.js — optional Anxiety & Pattern Tracking module: check-in form, daily factors,
// calming tools and the pinned Anxiety Notes page. Everything is stored locally.
import { h, uid, dateKey, toLocalInput, toast, openOverlay, confirmBox, clear, debounce } from './util.js';
import * as db from './db.js';

export const SENSATIONS = ['racing heart', 'tight chest', 'shallow breathing', 'stomach trouble', 'muscle tension', 'dizziness', 'restlessness', 'trouble sleeping', 'other'];
export const COPING = ['slow breathing', '5-4-3-2-1 grounding', 'walk', 'tennis / exercise', 'talked to someone', 'music', 'water / snack', 'aquarium time', 'distraction'];

/** Chip group (multi or single select). Returns {el, get()} */
function chips(options, selected, { multi = true, label } = {}) {
  let sel = new Set(Array.isArray(selected) ? selected : selected ? [selected] : []);
  const wrap = h('div', { class: 'chips', role: multi ? 'group' : 'radiogroup', 'aria-label': label });
  const draw = () => { clear(wrap); options.forEach(o => { const v = o.v ?? o, l = o.l ?? o; wrap.append(h('button', { type: 'button', class: 'chip' + (sel.has(v) ? ' on' : ''), 'aria-pressed': String(sel.has(v)), onclick: () => { if (multi) sel.has(v) ? sel.delete(v) : sel.add(v); else sel = sel.has(v) ? new Set() : new Set([v]); draw(); } }, l)); }); };
  draw();
  return { el: wrap, get: () => multi ? [...sel] : [...sel][0], set: v => { sel = new Set(v); draw(); } };
}
/** 0..N button scale */
function scale(max, value, label) {
  let v = value;
  const wrap = h('div', { class: 'scale', role: 'radiogroup', 'aria-label': label });
  const draw = () => { clear(wrap); for (let i = 0; i <= max; i++) wrap.append(h('button', { type: 'button', class: 'chip sc' + (v === i ? ' on' : ''), role: 'radio', 'aria-checked': String(v === i), onclick: () => { v = v === i ? null : i; draw(); } }, i)); };
  draw();
  return { el: wrap, get: () => v };
}
const field = (label, node, id) => h('div', { class: 'field' }, h('label', { for: id }, label), node);
const numIn = (id, v, props = {}) => h('input', { id, type: 'number', inputmode: 'decimal', value: v ?? '', ...props });

/* ---------------- Check-in ---------------- */
export function openCheckin({ existing, dKey, onSaved } = {}) {
  openOverlay(existing ? 'Edit check-in' : 'Anxiety check-in', (body, api) => {
    const c = existing || {};
    const level = scale(10, c.level ?? null, 'Anxiety level 0 to 10');
    const when = h('input', { id: 'c-when', type: 'datetime-local', value: toLocalInput(c.timestamp || new Date()) });
    const dur = numIn('c-dur', c.durationMin, { min: 0, placeholder: 'minutes' });
    const sit = h('input', { id: 'c-sit', type: 'text', value: c.situation || '', placeholder: 'One line: where / what was happening' });
    const sens = chips(SENSATIONS, c.sensations || [], { label: 'Body sensations' });
    const thought = h('input', { id: 'c-th', type: 'text', value: c.thought || '', placeholder: 'The first thought that showed up' });
    const action = h('input', { id: 'c-act', type: 'text', value: c.action || '', placeholder: 'e.g. slow breathing' });
    const actChips = h('div', { class: 'chips' }, COPING.map(a => h('button', { type: 'button', class: 'chip', onclick: () => { action.value = a; } }, a)));
    const helped = chips(['yes', 'some', 'no'], c.helped, { multi: false, label: 'Did it help' });
    const after = scale(10, c.levelAfter ?? null, 'Anxiety level after, 0 to 10');
    const save = async () => {
      if (level.get() == null) { toast('Pick a level 0–10 first'); return; }
      const ts = new Date(when.value || Date.now());
      const rec = { ...c, id: c.id || uid(), dateKey: dateKey(ts), timestamp: ts.toISOString(), level: level.get(), durationMin: dur.value === '' ? null : +dur.value,
        situation: sit.value.trim(), sensations: sens.get(), thought: thought.value.trim(), action: action.value.trim(), helped: helped.get() || null, levelAfter: after.get() };
      const day = (await db.byIndex('entries', 'dateKey', rec.dateKey))[0]; if (day) rec.entryId = day.id;
      await db.put('checkins', rec); toast('Check-in saved ✓'); api.close(); onSaved && onSaved(rec);
    };
    body.append(
      h('p', { class: 'muted' }, 'Only the level is required. Fill in the rest if you have the energy.'),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'How anxious right now? (0 calm – 10 worst)'), level.el),
      h('div', { class: 'row gap wrap' }, h('button', { class: 'btn', type: 'button', onclick: () => openCalming() }, '🌬 Calming tools')),
      field('Time', when, 'c-when'), field('Peak duration (minutes)', dur, 'c-dur'), field('Situation', sit, 'c-sit'),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Body sensations'), sens.el),
      field('First thought', thought, 'c-th'),
      h('div', { class: 'field' }, h('label', { for: 'c-act' }, 'What I did'), action, actChips),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Did it help?'), helped.el),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Rating after (0–10)'), after.el),
      h('div', { class: 'sticky-bar' }, h('button', { class: 'btn primary big block', onclick: save }, 'Save check-in'),
        existing ? h('button', { class: 'btn danger block', onclick: async () => { if (await confirmBox('Delete this check-in?')) { await db.del('checkins', existing.id); toast('Check-in deleted'); api.close(); onSaved && onSaved(); } } }, 'Delete check-in') : null));
  });
}

/* ---------------- Daily factors ---------------- */
export const MEALS = ['breakfast', 'lunch', 'dinner'];
const REMOVED = ['launchStress', 'screenTime', 'lateNightScreens', 'aquariumTime', 'social'];

/** Skipped meals -> null (not logged) | [] (explicit "none") | ['breakfast', ...] */
export function mealsOf(f) {
  const v = f && f.skippedMeals;
  if (v === 'none') return [];
  return Array.isArray(v) ? v : null;
}
/** Bring any factor record (old local data or an old backup) to the current shape. Idempotent. */
export function migrateFactor(f) {
  const o = { ...f };
  REMOVED.forEach(k => delete o[k]);
  if (!('homeStress' in o)) o.homeStress = null;
  if (typeof o.skippedMeals === 'number') o.skippedMeals = o.skippedMeals === 0 ? 'none' : null;
  else if (o.skippedMeals === undefined) o.skippedMeals = null;
  return o;
}
export async function migrateFactors() {
  if (db.setting('factorsV2')) return;
  await db.putMany('factors', (await db.all('factors')).map(migrateFactor));
  await db.setSetting('factorsV2', true);
}

/** Pill group where "None" and the meals are mutually exclusive. get() -> null | 'none' | [meals] */
function mealChips(value) {
  let none = value === 'none', sel = new Set(Array.isArray(value) ? value : []);
  const wrap = h('div', { class: 'chips', role: 'group', 'aria-label': 'Skipped meals' });
  const draw = () => {
    clear(wrap);
    wrap.append(h('button', { type: 'button', class: 'chip' + (none ? ' on' : ''), 'aria-pressed': String(none), onclick: () => { none = !none; sel = new Set(); draw(); } }, 'None'));
    MEALS.forEach(m => wrap.append(h('button', { type: 'button', class: 'chip' + (sel.has(m) ? ' on' : ''), 'aria-pressed': String(sel.has(m)),
      onclick: () => { none = false; sel.has(m) ? sel.delete(m) : sel.add(m); draw(); } }, m[0].toUpperCase() + m.slice(1))));
  };
  draw();
  return { el: wrap, get: () => none ? 'none' : sel.size ? MEALS.filter(m => sel.has(m)) : null };
}

export async function openFactors(dKey = dateKey(), onSaved) {
  const existing = migrateFactor((await db.get('factors', dKey)) || { dateKey: dKey, custom: {} });
  const customDefs = db.setting('customFactors', []);
  openOverlay([ 'Daily factors', dKey ], (body, api) => {
    const f = existing;
    // Sleep, caffeine, alcohol, exercise (unchanged). Nothing is pre-selected: blank = not logged.
    const sleep = numIn('d-sleep', f.sleepHrs, { step: '0.25', min: 0, max: 24 });
    const cups = numIn('d-cups', f.caffeineCups, { min: 0 });
    const after2 = chips([{ v: true, l: 'Yes' }, { v: false, l: 'No' }], f.caffeineAfter2pm == null ? [] : [f.caffeineAfter2pm], { multi: false, label: 'Any caffeine after 2pm' });
    // Alcohol: counts by drink type + optional note. Total feeds Insights as before.
    const ALC = [['beer', 'Beer'], ['wine', 'Wine'], ['shots', 'Shots'], ['mixed', 'Mixed drink'], ['other', 'Other']];
    const ad = { ...(f.alcoholDetail || (f.alcohol > 0 ? { other: f.alcohol } : {})) };
    let alcNone = f.alcohol === 0;
    const alcTotal = () => ALC.reduce((t, [k]) => t + (ad[k] || 0), 0);
    const alcNote = h('input', { id: 'd-alc-note', type: 'text', placeholder: 'Details, e.g. 2 beers with dinner, 1 shot', value: f.alcoholNote || '', 'aria-label': 'Alcohol details' });
    const alcBox = h('div', { class: 'alc-box' });
    const drawAlc = () => { clear(alcBox);
      alcBox.append(h('button', { type: 'button', class: 'chip' + (alcNone && !alcTotal() ? ' on' : ''), 'aria-pressed': String(alcNone && !alcTotal()), onclick: () => { alcNone = !alcNone; if (alcNone) ALC.forEach(([k]) => delete ad[k]); drawAlc(); } }, 'No drinks'));
      ALC.forEach(([k, l]) => alcBox.append(h('div', { class: 'alc-row' }, h('span', {}, l),
        h('div', { class: 'stepper' },
          h('button', { type: 'button', class: 'chip sc', 'aria-label': `Fewer ${l}`, onclick: () => { ad[k] = Math.max(0, (ad[k] || 0) - 1); if (!ad[k]) delete ad[k]; drawAlc(); } }, '−'),
          h('output', { 'aria-live': 'polite' }, String(ad[k] || 0)),
          h('button', { type: 'button', class: 'chip sc', 'aria-label': `More ${l}`, onclick: () => { ad[k] = (ad[k] || 0) + 1; alcNone = false; drawAlc(); } }, '+')))));
    };
    drawAlc();
    const alc = { el: h('div', {}, alcBox, h('div', { class: 'field' }, h('label', { for: 'd-alc-note' }, 'Notes (optional)'), alcNote)) };
    const ex = chips(['tennis', 'cycling', 'walk', 'run', 'none'], f.exercise, { multi: false, label: 'Exercise' });
    // New fields
    const work = scale(3, f.workStress ?? null, 'Work stress 0 to 3');
    const home = scale(3, f.homeStress ?? null, 'Stress at home or family 0 to 3');
    const meals = mealChips(f.skippedMeals);
    const customCtl = customDefs.map(d => {
      const cur = (f.custom || {})[d.id];
      if (d.type === 'yesno') { const c = chips([{ v: true, l: 'Yes' }, { v: false, l: 'No' }], cur == null ? [] : [cur], { multi: false, label: d.name }); return { d, get: () => c.get() ?? false, el: h('div', { class: 'field' }, h('span', { class: 'lbl' }, d.name), c.el) }; }
      const i = numIn('d-c-' + d.id, cur, { step: 'any' }); return { d, get: () => i.value === '' ? undefined : +i.value, el: field(d.name, i, 'd-c-' + d.id) };
    });
    const n = el => el.value === '' ? null : +el.value;
    const save = async () => {
      // a hand-edited hour count no longer matches the Quick Log bed/wake times
      if (f.night?.bed && f.night?.wake && n(sleep) !== f.sleepHrs) { delete f.night.bed; delete f.night.wake; }
      const rec = { ...f, dateKey: dKey, sleepHrs: n(sleep), caffeineCups: n(cups), caffeineAfter2pm: after2.get() ?? false, alcohol: alcTotal() > 0 ? alcTotal() : (alcNone ? 0 : null), alcoholDetail: alcTotal() > 0 ? { ...ad } : null, alcoholNote: alcNote.value.trim() || null, exercise: ex.get() ?? null,
        workStress: work.get(), homeStress: home.get(), skippedMeals: meals.get(),
        custom: Object.fromEntries(customCtl.map(c => [c.d.id, c.get()]).filter(x => x[1] !== undefined)), updatedAt: new Date().toISOString() };
      await db.put('factors', rec); toast('Factors saved ✓'); api.close(); onSaved && onSaved();
    };
    body.append(h('p', { class: 'muted' }, 'Quick taps, once a day. Yes/No questions count as No if you skip them; other blanks count as “not logged”.'),
      field('Sleep last night (hours)', sleep, 'd-sleep'), field('Caffeine (cups)', cups, 'd-cups'),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Any caffeine after 2pm?'), after2.el),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Alcohol'), alc.el), h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Exercise'), ex.el),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Work stress (0–3)'), work.el),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Stress at home / family (0–3)'), home.el),
      h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Skipped meals'), meals.el),
      customCtl.map(c => c.el),
      h('div', { class: 'sticky-bar' }, h('button', { class: 'btn primary big block', onclick: save }, 'Save factors')));
  });
}

/* ---------------- Calming tools ---------------- */
export function openCalming() {
  openOverlay('Calming tools', (body, api) => {
    const panel = h('div');
    const tabs = h('div', { class: 'seg', role: 'tablist' });
    const show = which => { clear(panel); stopBreath(); tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.k === which))); panel.append(which === 'b' ? breathing() : grounding()); };
    ['b:Slow breathing', 'g:5-4-3-2-1 grounding'].forEach(s => { const [k, l] = s.split(':'); tabs.append(h('button', { role: 'tab', 'data-k': k, onclick: () => show(k) }, l)); });
    body.append(tabs, panel); show('b');
    const obs = new MutationObserver(() => { if (!api.el.isConnected) { stopBreath(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  });
}
let breathTimer = null;
const stopBreath = () => { clearInterval(breathTimer); breathTimer = null; };
function breathing() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const circle = h('div', { class: 'breath' }), label = h('div', { class: 'breath-label', 'aria-live': 'polite' }, 'Ready'), clock = h('div', { class: 'muted' }, '');
  const phases = [['Breathe in…', 4, 1], ['Hold', 2, 1], ['Breathe out…', 6, 0.55]];
  const btn = h('button', { class: 'btn primary big' }, 'Start');
  btn.onclick = () => {
    if (breathTimer) { stopBreath(); btn.textContent = 'Start'; label.textContent = 'Ready'; circle.style.transform = 'scale(.55)'; return; }
    btn.textContent = 'Stop'; let p = 0, left = 0, total = 0;
    const step = () => { const [t, s, sc] = phases[p]; label.textContent = t; left = s; circle.style.transitionDuration = reduce ? '0s' : s + 's'; if (!reduce) circle.style.transform = `scale(${sc})`; };
    step();
    breathTimer = setInterval(() => { total++; left--; clock.textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`; if (left <= 0) { p = (p + 1) % 3; step(); } }, 1000);
  };
  circle.style.transform = 'scale(.55)';
  return h('div', { class: 'center' }, h('p', { class: 'muted' }, 'In for 4, hold for 2, out for 6. Go at your own pace.'), h('div', { class: 'breath-wrap' }, circle), label, clock, btn);
}
function grounding() {
  const steps = [[5, 'things you can SEE'], [4, 'things you can TOUCH'], [3, 'things you can HEAR'], [2, 'things you can SMELL'], [1, 'thing you can TASTE']];
  let i = 0; const box = h('div', { class: 'card center' });
  const draw = () => {
    clear(box);
    if (i >= steps.length) { box.append(h('h2', {}, 'Nice work'), h('p', {}, 'Take one more slow breath. You can restart any time.'), h('button', { class: 'btn', onclick: () => { i = 0; draw(); } }, 'Restart')); return; }
    const [n, t] = steps[i];
    box.append(h('div', { class: 'big-num', 'aria-hidden': 'true' }, n), h('h2', {}, `Name ${n} ${t}`), h('p', { class: 'muted' }, 'Look around and say them out loud or in your head.'),
      h('button', { class: 'btn primary big', onclick: () => { i++; draw(); } }, i === steps.length - 1 ? 'Finish' : 'Next'));
  };
  draw(); return box;
}

/* ---------------- Anxiety Notes (pinned page) ---------------- */
const NOTE_LISTS = [['symptoms', 'Symptom list (evolving)'], ['questions', 'Questions for my doctor'], ['meds', 'Medications / supplements'], ['helps', 'What helps'], ['doesnt', 'What doesn’t help']];
export async function renderNotes(container) {
  const n = (await db.get('anxietyNotes', 'main')) || { id: 'main', startDate: '', context: '', symptoms: [], questions: [], meds: [], helps: [], doesnt: [] };
  const save = debounce(async () => { n.updatedAt = new Date().toISOString(); await db.put('anxietyNotes', n); }, 400);
  clear(container);
  container.append(h('div', { class: 'card' }, h('h3', {}, '📌 Anxiety Notes'), h('p', { class: 'muted' }, 'Separate from daily entries. Saved automatically on this device.'),
    field('Started (date)', h('input', { id: 'n-start', type: 'date', value: n.startDate || '', onchange: e => { n.startDate = e.target.value; save(); } }), 'n-start'),
    field('Context', h('textarea', { id: 'n-ctx', rows: 4, value: n.context || '', placeholder: 'When did it start, what was going on, anything notable…', oninput: e => { n.context = e.target.value; save(); } }), 'n-ctx')));
  NOTE_LISTS.forEach(([k, label]) => {
    const list = h('ul', { class: 'edit-list' }), inp = h('input', { type: 'text', placeholder: 'Add item…', 'aria-label': 'Add to ' + label });
    const draw = () => { clear(list); (n[k] = n[k] || []).forEach((it, i) => list.append(h('li', {}, h('span', {}, it), h('button', { class: 'btn ghost', 'aria-label': 'Remove ' + it, onclick: () => { n[k].splice(i, 1); save(); draw(); } }, '✕')))); };
    const add = () => { const v = inp.value.trim(); if (!v) return; n[k].push(v); inp.value = ''; save(); draw(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    draw(); container.append(h('div', { class: 'card' }, h('h3', {}, label), list, h('div', { class: 'row gap' }, inp, h('button', { class: 'btn', onclick: add }, 'Add'))));
  });
}
