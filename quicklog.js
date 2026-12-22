// quicklog.js — the two tap-only log screens (last night's sleep, day factors), shared by Quick Log
// and the Morning Check-in. Every tap auto-saves. Nothing is pre-selected; untouched stays "not logged".
import { h, clear, dateKey, MOODS, moodEl, toast, debounce, confirmBox } from './util.js';
import * as db from './db.js';
import { migrateFactor, mealsOf, MEALS } from './anxiety.js';
import { has, hasDay, hasNight, isEmptyLog, nightOf, targetDay, dayWord, shortDay, aboutText, aboutButton, pickDay, moveLog } from './about.js';

const clone = o => JSON.parse(JSON.stringify(o));
// copied by "Same as day before": habits, not how the day felt
const COPY = ['workStress', 'homeStress', 'alcohol', 'alcoholDetail', 'caffeineCups', 'caffeineAfter2pm', 'exercise', 'skippedMeals', 'lateScreens'];
// hours between two "HH:MM" clock times, crossing midnight
export const sleptHours = (bed, wake) => {
  if (!bed || !wake) return null;
  const m = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const mins = (m(wake) - m(bed) + 1440) % 1440;
  return mins ? Math.round(mins / 60 * 100) / 100 : null;
};
const hm = hrs => { const m = Math.round(hrs * 60); return `${Math.floor(m / 60)} h ${m % 60} min`; };

/** Builds the controls. show(half, key) loads a day; onKey fires when the date is changed. */
export function logPanel({ onKey } = {}) {
  let half, key, f, undo = null, queue = Promise.resolve(), timer = null;
  const status = h('span', { class: 'ql-saved', role: 'status', 'aria-live': 'polite' });
  const body = h('div', { class: 'ql-body' }), about = h('div', { class: 'ql-about' }), same = h('button', { type: 'button', class: 'ql-same', onclick: () => undo ? undoCopy() : copyPrevious() });

  async function show(h2, k) {
    noteSave.flush(); await queue;
    half = h2; key = k; undo = null;
    f = migrateFactor((await db.get('factors', key)) || { dateKey: key, custom: {} });
    f.custom = f.custom || {};
    // older versions kept sleep inside the entry; show it here so it can be edited
    if (half === 'night' && !f.night?.own) { const n = nightOf(f, await db.byIndex('entries', 'dateKey', key)); if (n) f.night = { ...n }; }
    draw(); body.scrollTop = 0;
  }
  const save = () => {
    const now = new Date().toISOString();
    f.updatedAt = now; delete f.demo;
    if (half === 'night') { if (hasNight(f)) { f.sleepWrittenAt = f.sleepWrittenAt || now; f.night = { ...(f.night || {}), own: true }; } else { delete f.sleepWrittenAt; delete f.night; } }
    else if (hasDay(f)) f.dayWrittenAt = f.dayWrittenAt || now; else delete f.dayWrittenAt;
    const snap = clone(f), k = key;
    queue = queue.then(() => isEmptyLog(snap) ? db.del('factors', k) : db.put('factors', snap)).then(() => {
      status.textContent = '✓ Saved'; clearTimeout(timer); timer = setTimeout(() => { status.textContent = ''; }, 1500);
    }).catch(() => toast('Could not save that tap. Try again.'));
  };
  const commit = () => { undo = null; save(); draw(); };

  const pill = (label, on, onclick, aria) => h('button', { type: 'button', class: 'ql-pill' + (on ? ' on' : ''), 'aria-pressed': String(!!on), 'aria-label': aria || null, onclick }, label);
  const row = (label, pills, cls = '', extra) => h('div', { class: 'ql-row ' + cls, role: 'group', 'aria-label': label }, h('span', { class: 'ql-lbl' }, label, extra || null), h('div', { class: 'ql-pills' }, pills));
  // single choice: tapping the selected pill again returns it to "not logged"
  const choice = (label, opts, get, set, cls) => row(label, opts.map(([v, l, aria]) => pill(l, get() === v, () => { set(get() === v ? null : v); commit(); }, aria)), cls);
  const field = k => [() => f[k], v => { f[k] = v; }];
  const night = k => [() => f.night?.[k] ?? null, v => { const n = { ...(f.night || {}) }; if (v === null) delete n[k]; else n[k] = v; f.night = n; }];
  const nums = (from, to, name) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, String(from + i), `${name} ${from + i} of ${to}`]);
  const pair = (a, b) => h('div', { class: 'ql-pair' }, a, b);

  // optional free text, hidden behind a link
  let pendingNote = null;
  const noteTimer = debounce(() => noteSave.flush(), 400);
  const noteSave = { flush() { if (pendingNote) { pendingNote(); pendingNote = null; save(); } } };
  function editNote(title, get, set) {
    const ta = h('textarea', { rows: 5, 'aria-label': title, value: get() || '', oninput: () => { pendingNote = () => set(ta.value.trim() || null); noteTimer(); } });
    const close = () => { noteSave.flush(); m.remove(); draw(); };
    const m = h('div', { class: 'modal-wrap top', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'modal card' }, h('h3', {}, title), ta, h('button', { type: 'button', class: 'btn primary block', onclick: close }, 'Done')));
    document.body.append(m); ta.focus();
  }

  // Native time wheels. Updates in place: redrawing would close the open wheel.
  function timeRow(onHours) {
    const box = (k, label) => {
      const input = h('input', { type: 'time', class: 'ql-time-in', value: f.night?.[k] || '', 'aria-label': label });
      const ph = h('span', { class: 'ql-time-ph', 'aria-hidden': 'true', hidden: input.value ? true : null }, 'Set time');
      const apply = () => {
        if ((f.night?.[k] || '') === input.value) return;
        const had = sleptHours(f.night?.bed, f.night?.wake);
        const n = { ...(f.night || {}) }; if (input.value) n[k] = input.value; else delete n[k];
        f.night = n;
        const hrs = sleptHours(n.bed, n.wake);
        if (hrs !== null) f.sleepHrs = hrs; else if (had !== null) f.sleepHrs = null;
        ph.hidden = !!input.value; undo = null; save(); drawSame(); onHours();
      };
      input.addEventListener('input', apply); input.addEventListener('change', apply);
      return h('label', { class: 'ql-time' }, h('span', { class: 'ql-lbl' }, label), h('span', { class: 'ql-time-wrap' }, input, ph));
    };
    return h('div', { class: 'ql-times' }, box('bed', 'Went to bed'), box('wake', 'Woke up'));
  }

  function nightRows() {
    const nearest = () => has(f.sleepHrs) ? Math.min(9, Math.max(4, Math.round(f.sleepHrs))) : null;
    const pills = [4, 5, 6, 7, 8, 9].map(v => pill(v === 4 ? '≤4' : v === 9 ? '9+' : String(v), false, () => {
      // picking hours by hand replaces the times
      const off = f.sleepHrs === v;
      if (f.night) { delete f.night.bed; delete f.night.wake; }
      f.sleepHrs = off ? null : v; commit(); }, `${v} hours`));
    const hours = row('Hours slept', pills, 'stack');
    const showHours = () => {
      const exact = sleptHours(f.night?.bed, f.night?.wake);
      hours.querySelector('.ql-lbl').textContent = exact !== null ? `Hours slept: ${hm(exact)}` : 'Hours slept';
      pills.forEach((p, i) => { const on = nearest() === i + 4; p.classList.toggle('on', on); p.setAttribute('aria-pressed', String(on)); });
    };
    showHours();
    const [getText, setText] = night('text');
    return [
      timeRow(showHours), hours,
      choice('Sleep quality (1 poor, 5 great)', nums(1, 5, 'Sleep quality'), ...night('quality'), 'stack'),
      choice('Woke up in the night', [['none', 'No'], ['once', 'Once'], ['several', '2 or more']], ...night('wakings'), 'stack'),
      choice('Dream', [['pleasant', 'Pleasant'], ['neutral', 'Neutral'], ['strange', 'Strange'], ['bad', 'Upsetting'], ['nightmare', 'Nightmare'], ['none', 'No dream remembered']], ...night('type'), 'stack three'),
      choice('Energy this morning (1 low, 5 high)', nums(1, 5, 'Morning energy'), ...night('energy'), 'stack'),
      h('button', { type: 'button', class: 'link-btn', onclick: () => editNote('Dream note', getText, setText) }, getText() ? '✎ Dream note: ' + getText().slice(0, 40) : '+ Add dream note')
    ];
  }

  function alcoholRow() {
    const types = [['beer', 'Beer'], ['wine', 'Wine'], ['shots', 'Shot'], ['mixed', 'Mixed'], ['other', 'Other']];
    const det = () => ({ ...(f.alcoholDetail || (f.alcohol > 0 ? { other: f.alcohol } : {})) });
    const none = pill('None', f.alcohol === 0, () => { f.alcohol = f.alcohol === 0 ? null : 0; f.alcoholDetail = null; commit(); }, 'No drinks');
    return row('Drinks', [none, ...types.map(([k, l]) => { const n = det()[k] || 0;
      return pill(n ? `${l} ${n}` : `+ ${l}`, n > 0, () => { const d = det(); d[k] = (d[k] || 0) + 1; f.alcoholDetail = d; f.alcohol = Object.values(d).reduce((a, b) => a + b, 0); commit(); }, `Add one ${l}, ${n} so far`); })], 'three',
      h('button', { type: 'button', class: 'link-btn sm', 'aria-label': 'Drink note', onclick: () => editNote('Drink note', () => f.alcoholNote, v => { f.alcoholNote = v; }) }, f.alcoholNote ? '✎ note' : '+ note'));
  }

  function customRow(c) {
    const get = () => f.custom[c.id] ?? null, set = v => { if (v === null) delete f.custom[c.id]; else f.custom[c.id] = v; };
    if (c.type === 'yesno') return choice(c.name, [[true, 'Yes'], [false, 'No']], get, set);
    const v = get();
    return row(c.name, [
      pill('−', false, () => { if (!has(v)) return; set(v <= 0 ? null : v - 1); commit(); }, 'Less ' + c.name),
      h('output', { class: 'ql-num' }, has(v) ? String(v) : '–'),
      pill('+', false, () => { set(has(v) ? v + 1 : 1); commit(); }, 'More ' + c.name)
    ]);
  }

  function dayRows() {
    const meals = mealsOf(f), yn = [[true, 'Yes'], [false, 'No']];
    const nearCups = () => has(f.caffeineCups) ? Math.min(5, Math.max(0, Math.round(f.caffeineCups))) : null;
    return [
      h('div', { class: 'ql-row stack', role: 'group', 'aria-label': 'Mood' }, h('span', { class: 'ql-lbl' }, 'Mood'),
        h('div', { class: 'ql-pills' }, MOODS.map(m => h('button', { type: 'button', class: 'ql-pill ql-mood' + (f.mood === m.v ? ' on' : ''), 'aria-pressed': String(f.mood === m.v), 'aria-label': m.label, onclick: () => { f.mood = f.mood === m.v ? null : m.v; commit(); } }, moodEl(m.v))))),
      choice('Energy (5 high)', nums(1, 5, 'Energy'), ...field('energy')),
      pair(choice('Work stress', nums(0, 3, 'Work stress'), ...field('workStress'), 'stack'), choice('Home stress', nums(0, 3, 'Home stress'), ...field('homeStress'), 'stack')),
      alcoholRow(),
      row('Caffeine cups', [0, 1, 2, 3, 4, 5].map(v => pill(v === 5 ? '5+' : String(v), nearCups() === v, () => { f.caffeineCups = nearCups() === v ? null : v; commit(); }, `${v} cups`))),
      pair(choice('Caffeine after 2pm', yn, ...field('caffeineAfter2pm'), 'stack'), choice('Late screens', yn, ...field('lateScreens'), 'stack')),
      choice('Exercise', [['none', 'None'], ['walk', 'Walk'], ['run', 'Run'], ['cycling', 'Bike'], ['tennis', 'Tennis']], ...field('exercise')),
      row('Skipped meals', [
        pill('None', meals && !meals.length, () => { f.skippedMeals = meals && !meals.length ? null : 'none'; commit(); }, 'Skipped no meals'),
        ...MEALS.map(m => pill({ breakfast: 'Bkfst', lunch: 'Lunch', dinner: 'Dinner' }[m], meals?.includes(m), () => {
          const s = new Set(meals || []); s.has(m) ? s.delete(m) : s.add(m); f.skippedMeals = s.size ? MEALS.filter(x => s.has(x)) : null; commit(); }, 'Skipped ' + m))
      ]),
      db.anxietyOn() ? choice('Anxiety level (0 calm, 10 worst)', nums(0, 10, 'Anxiety'), ...field('anxiety'), 'stack tight') : null,
      ...db.setting('customFactors', []).map(customRow)
    ];
  }

  async function copyPrevious() {
    const isNight = half === 'night', test = isNight ? hasNight : hasDay;
    const prev = (await db.all('factors')).map(migrateFactor).filter(x => x.dateKey < key && test(x)).sort((a, b) => a.dateKey.localeCompare(b.dateKey)).pop();
    if (!prev) return toast(isNight ? 'No earlier sleep log to copy yet' : 'No earlier day to copy yet');
    const before = clone(f);
    if (isNight) {
      if (has(prev.sleepHrs)) { f.sleepHrs = prev.sleepHrs; if (f.night) { delete f.night.bed; delete f.night.wake; } }
      ['bed', 'wake', 'quality', 'wakings'].forEach(k => { if (has(prev.night?.[k])) f.night = { ...(f.night || {}), [k]: prev.night[k] }; });
    } else {
      if (has(prev.alcohol)) f.alcoholDetail = null;
      COPY.forEach(k => { if (has(prev[k])) f[k] = clone(prev[k]); });
      f.custom = { ...f.custom, ...(prev.custom || {}) };
    }
    undo = { before };
    save(); draw(); toast('Copied from ' + shortDay(prev.dateKey));
  }
  function undoCopy() {
    for (const k of Object.keys(f)) delete f[k];
    Object.assign(f, undo.before); undo = null; save(); draw();
  }

  async function changeDay() {
    const to = await pickDay(key); if (!to) return;
    noteSave.flush(); await queue;
    const test = half === 'night' ? hasNight : hasDay;
    if (test(f) && !test(await db.get('factors', to)) && await confirmBox(`Move what you logged from ${aboutText(key)} to ${aboutText(to)}? Cancel opens ${shortDay(to)} without moving anything.`, 'Move it', false)) {
      await db.put('factors', clone(f)); await moveLog(key, to, half); toast('Moved to ' + shortDay(to));
    }
    await show(half, to); onKey && onKey(to);
  }
  const drawSame = () => { same.textContent = undo ? '↶ Undo copy' : half === 'day' && key === dateKey() ? '↺ Same as yesterday' : half === 'day' ? '↺ Same as day before' : '↺ Same as night before'; };
  function draw() {
    clear(body); clear(about); drawSame();
    about.append(aboutButton(key, changeDay));
    body.append(...(half === 'night' ? nightRows() : dayRows()).filter(Boolean));
    body.classList.toggle('night', half === 'night');
  }
  return { status, body, about, same, show, flush: async () => { noteSave.flush(); await queue; }, hasData: () => half === 'night' ? hasNight(f) : hasDay(f) };
}

/** Quick Log: "Last night" and the day that needs logging. `day` opens a specific date instead. */
export async function openQuickLog(onClose, day, startHalf) {
  if (document.querySelector('.ql')) return;
  document.activeElement?.blur?.();
  const today = dateKey();
  const keys = { night: day || today, day: day || await targetDay() };
  let half = startHalf || (!day && new Date().getHours() >= 4 && new Date().getHours() < 12 ? 'night' : 'day');
  const seg = h('div', { class: 'seg ql-seg', role: 'tablist' });
  const panel = logPanel({ onKey: k => { keys[half] = k; drawSeg(); } });
  const drawSeg = () => { clear(seg); [['night', keys.night === today ? 'Last night' : 'Night before'], ['day', dayWord(keys.day)]].forEach(([k, l]) => seg.append(h('button', { type: 'button', role: 'tab', 'aria-selected': String(half === k), onclick: async () => { half = k; await panel.show(half, keys[half]); drawSeg(); } }, l))); };
  await panel.show(half, keys[half]); drawSeg();
  const close = async () => { await panel.flush(); ov.remove(); onClose && onClose(); };
  const ov = h('div', { class: 'overlay ql', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Quick Log' },
    h('header', { class: 'ql-head' }, h('h2', {}, 'Quick Log'), panel.status), panel.about,
    h('div', { class: 'ql-tools' }, seg, panel.same), panel.body,
    h('div', { class: 'ql-foot' }, h('button', { type: 'button', class: 'btn primary big block', onclick: close }, 'Done')));
  ov.shut = close;
  document.body.append(ov);
  requestAnimationFrame(() => ov.classList.add('in'));
}
