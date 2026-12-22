// quicklog.js — taps-only logging. One screen per half, auto-saves every tap.
// Unanswered stays "not logged". Day fields live on the factors record for that date;
// sleep/dream taps live in f.night, the tapped mood in f.mood.
import { h, clear, dateKey, addDays, fromKey, MOODS, moodEl, toast } from './util.js';
import * as db from './db.js';
import { migrateFactor, mealsOf, MEALS } from './anxiety.js';

const DAY_KEYS = ['caffeineCups', 'caffeineAfter2pm', 'alcohol', 'alcoholDetail', 'exercise', 'workStress', 'homeStress', 'skippedMeals'];
const clone = o => JSON.parse(JSON.stringify(o));
const has = v => v !== null && v !== undefined;
export const hasDay = f => DAY_KEYS.some(k => has(f[k])) || Object.keys(f.custom || {}).length > 0;
const hasNight = f => has(f.sleepHrs) || !!f.night?.bed || !!f.night?.wake || has(f.night?.quality) || has(f.night?.wakings);
// hours between two "HH:MM" clock times, crossing midnight
export const sleptHours = (bed, wake) => {
  if (!bed || !wake) return null;
  const m = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const mins = (m(wake) - m(bed) + 1440) % 1440;
  return mins ? Math.round(mins / 60 * 100) / 100 : null;
};
const hm = hrs => { const m = Math.round(hrs * 60); return `${Math.floor(m / 60)} h ${m % 60} min`; };
const isEmpty = f => !hasDay(f) && !hasNight(f) && !f.night?.type && !has(f.mood) && !f.alcoholNote;

// Before noon, sleep is saved to today and the day questions to yesterday, so a
// morning catch-up lands on the right dates. The missed-day reminder passes `day`.
export async function openQuickLog(onClose, day) {
  if (document.querySelector('.ql')) return;
  document.activeElement?.blur?.();
  const today = dateKey(), yesterday = dateKey(addDays(new Date(), -1));
  const morning = !day && new Date().getHours() < 12;
  const past = !!day && day !== today;
  const keyFor = half => day || (morning && half === 'day' ? yesterday : today);
  let half = past || (!day && !morning) ? 'day' : 'night';
  if (day === today && new Date().getHours() < 12) half = 'night';
  let key, f, undo = null, queue = Promise.resolve(), timer = null;
  const load = async () => {
    await queue;
    key = keyFor(half);
    f = migrateFactor((await db.get('factors', key)) || { dateKey: key, custom: {} });
    f.custom = f.custom || {};
  };
  await load();

  const status = h('span', { class: 'ql-saved', role: 'status', 'aria-live': 'polite' });
  const body = h('div', { class: 'ql-body' });
  const tools = h('div', { class: 'ql-tools' });
  const date = h('span', { class: 'muted small' });

  const save = () => {
    f.updatedAt = new Date().toISOString(); delete f.demo;
    const snap = clone(f), k = key;
    queue = queue.then(() => isEmpty(snap) ? db.del('factors', k) : db.put('factors', snap)).then(() => {
      status.textContent = '✓ Saved'; clearTimeout(timer); timer = setTimeout(() => { status.textContent = ''; }, 1500);
    }).catch(() => toast('Could not save that tap. Try again.'));
  };
  const commit = () => { undo = null; save(); draw(); };

  const pill = (label, on, onclick, aria) => h('button', { type: 'button', class: 'ql-pill' + (on ? ' on' : ''), 'aria-pressed': String(!!on), 'aria-label': aria || null, onclick }, label);
  const row = (label, pills, cls = '') => h('div', { class: 'ql-row ' + cls, role: 'group', 'aria-label': label }, h('span', { class: 'ql-lbl' }, label), h('div', { class: 'ql-pills' }, pills));
  // single choice: tapping the selected pill again returns it to "not logged"
  const choice = (label, opts, get, set, cls) => row(label, opts.map(([v, l, aria]) => pill(l, get() === v, () => { set(get() === v ? null : v); commit(); }, aria)), cls);
  const field = k => [() => f[k], v => { f[k] = v; }];
  const night = k => [() => f.night?.[k] ?? null, v => { const n = { ...(f.night || {}) }; if (v === null) delete n[k]; else n[k] = v; if (Object.keys(n).length) f.night = n; else delete f.night; }];

  // Native time wheels. Updates in place: redrawing would close the open wheel.
  function timeRow(onHours) {
    const box = (k, label) => {
      const input = h('input', { type: 'time', class: 'ql-time-in', value: f.night?.[k] || '', 'aria-label': label });
      const ph = h('span', { class: 'ql-time-ph', 'aria-hidden': 'true', hidden: input.value ? true : null }, 'Set time');
      const apply = () => {
        if ((f.night?.[k] || '') === input.value) return;
        const had = sleptHours(f.night?.bed, f.night?.wake);
        const n = { ...(f.night || {}) }; if (input.value) n[k] = input.value; else delete n[k];
        if (Object.keys(n).length) f.night = n; else delete f.night;
        const hrs = sleptHours(n.bed, n.wake);
        if (hrs !== null) f.sleepHrs = hrs; else if (had !== null) f.sleepHrs = null;
        ph.hidden = !!input.value; undo = null; save(); onHours();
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
      if (f.night) { delete f.night.bed; delete f.night.wake; if (!Object.keys(f.night).length) delete f.night; }
      f.sleepHrs = off ? null : v; commit(); }, `${v} hours`));
    const hours = row('Hours slept', pills, 'stack');
    const showHours = () => {
      const exact = sleptHours(f.night?.bed, f.night?.wake);
      hours.querySelector('.ql-lbl').textContent = exact !== null ? `Hours slept: ${hm(exact)}` : 'Hours slept';
      pills.forEach((p, i) => { const on = nearest() === i + 4; p.classList.toggle('on', on); p.setAttribute('aria-pressed', String(on)); });
    };
    showHours();
    return [
      timeRow(showHours),
      hours,
      choice('Sleep quality (1 poor, 5 great)', [1, 2, 3, 4, 5].map(v => [v, String(v), `Sleep quality ${v} of 5`]), ...night('quality'), 'stack'),
      choice('Woke up in the night', [['none', 'No'], ['once', 'Once'], ['several', '2 or more']], ...night('wakings'), 'stack'),
      choice('Dream', [['pleasant', 'Pleasant'], ['neutral', 'Neutral'], ['strange', 'Strange'], ['bad', 'Upsetting'], ['nightmare', 'Nightmare'], ['none', 'Don’t recall']], ...night('type'), 'stack three')
    ];
  }

  function alcoholRow() {
    const types = [['beer', 'Beer'], ['wine', 'Wine'], ['shots', 'Shot'], ['mixed', 'Mixed'], ['other', 'Other']];
    const det = () => ({ ...(f.alcoholDetail || (f.alcohol > 0 ? { other: f.alcohol } : {})) });
    const none = pill('None', f.alcohol === 0, () => { f.alcohol = f.alcohol === 0 ? null : 0; f.alcoholDetail = null; commit(); }, 'No drinks');
    return row('Drinks', [none, ...types.map(([k, l]) => { const n = det()[k] || 0;
      return pill(n ? `${l} ${n}` : `+ ${l}`, n > 0, () => { const d = det(); d[k] = (d[k] || 0) + 1; f.alcoholDetail = d; f.alcohol = Object.values(d).reduce((a, b) => a + b, 0); commit(); }, `Add one ${l}, ${n} so far`); })], 'three');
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
    const meals = mealsOf(f);
    const nearCups = () => has(f.caffeineCups) ? Math.min(5, Math.max(0, Math.round(f.caffeineCups))) : null;
    return [
      h('div', { class: 'ql-row stack', role: 'group', 'aria-label': 'Mood' }, h('span', { class: 'ql-lbl' }, 'Mood'),
        h('div', { class: 'ql-pills' }, MOODS.map(m => h('button', { type: 'button', class: 'ql-pill ql-mood' + (f.mood === m.v ? ' on' : ''), 'aria-pressed': String(f.mood === m.v), 'aria-label': m.label, onclick: () => { f.mood = f.mood === m.v ? null : m.v; commit(); } }, moodEl(m.v))))),
      row('Caffeine cups', [0, 1, 2, 3, 4, 5].map(v => pill(v === 5 ? '5+' : String(v), nearCups() === v, () => { f.caffeineCups = nearCups() === v ? null : v; commit(); }))),
      choice('Caffeine after 2pm', [[true, 'Yes'], [false, 'No']], ...field('caffeineAfter2pm')),
      alcoholRow(),
      choice('Exercise', [['none', 'None'], ['walk', 'Walk'], ['run', 'Run'], ['cycling', 'Bike'], ['tennis', 'Tennis']], ...field('exercise')),
      choice('Work stress', [0, 1, 2, 3].map(v => [v, String(v), `Work stress ${v} of 3`]), ...field('workStress')),
      choice('Home stress', [0, 1, 2, 3].map(v => [v, String(v), `Home stress ${v} of 3`]), ...field('homeStress')),
      row('Skipped meals', [
        pill('None', meals && !meals.length, () => { f.skippedMeals = meals && !meals.length ? null : 'none'; commit(); }),
        ...MEALS.map(m => pill({ breakfast: 'Bkfst', lunch: 'Lunch', dinner: 'Dinner' }[m], meals?.includes(m), () => {
          const s = new Set(meals || []); s.has(m) ? s.delete(m) : s.add(m); f.skippedMeals = s.size ? MEALS.filter(x => s.has(x)) : null; commit(); }, 'Skipped ' + m))
      ]),
      ...db.setting('customFactors', []).map(customRow)
    ];
  }

  async function sameAsYesterday() {
    const isNight = half === 'night', test = isNight ? hasNight : hasDay;
    const prev = (await db.all('factors')).map(migrateFactor).filter(x => x.dateKey < key && test(x)).sort((a, b) => a.dateKey.localeCompare(b.dateKey)).pop();
    if (!prev) return toast(isNight ? 'No earlier sleep log to copy yet' : 'No earlier day to copy yet');
    const before = clone(f);
    if (isNight) {
      if (has(prev.sleepHrs)) {
        f.sleepHrs = prev.sleepHrs;
        if (f.night) { delete f.night.bed; delete f.night.wake; }
      }
      ['bed', 'wake', 'quality', 'wakings'].forEach(k => { if (has(prev.night?.[k])) f.night = { ...(f.night || {}), [k]: prev.night[k] }; });
    } else {
      DAY_KEYS.filter(k => k !== 'alcohol' && k !== 'alcoholDetail').forEach(k => { if (has(prev[k])) f[k] = clone(prev[k]); });
      if (has(prev.alcohol)) { f.alcohol = prev.alcohol; f.alcoholDetail = prev.alcoholDetail ? { ...prev.alcoholDetail } : null; }
      f.custom = { ...f.custom, ...(prev.custom || {}) };
    }
    undo = { before, from: prev.dateKey };
    save(); draw();
    toast('Copied from ' + fromKey(prev.dateKey).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
  }
  function undoCopy() {
    for (const k of Object.keys(f)) delete f[k];
    Object.assign(f, undo.before); undo = null; save(); draw();
  }

  function draw() {
    clear(tools); clear(body);
    const dayName = morning ? 'Yesterday' : !past ? 'Today' : day === yesterday ? 'Yesterday' : 'That day';
    date.textContent = fromKey(key).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    tools.append(
      h('div', { class: 'seg ql-seg', role: 'tablist' }, [['night', past ? 'Night before' : 'Last night'], ['day', dayName]].map(([k, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(half === k), onclick: async () => { half = k; undo = null; await load(); draw(); } }, l))),
      h('button', { type: 'button', class: 'ql-same', onclick: () => undo ? undoCopy() : sameAsYesterday() }, undo ? '↶ Undo copy' : key !== today ? '↺ Same as day before' : '↺ Same as yesterday'));
    body.append(...(half === 'night' ? nightRows() : dayRows()));
  }

  const close = async () => { ov.remove(); await queue; onClose && onClose(); };
  const ov = h('div', { class: 'overlay ql', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Quick Log' },
    h('header', { class: 'ql-head' }, h('div', {}, h('h2', {}, 'Quick Log'), date), status),
    tools, body,
    h('div', { class: 'ql-foot' }, h('button', { type: 'button', class: 'btn primary big block', onclick: close }, 'Done')));
  draw();
  document.body.append(ov);
  requestAnimationFrame(() => ov.classList.add('in'));
}
