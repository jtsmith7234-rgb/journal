// checkin.js — Morning Check-in (last night, yesterday's factors, yesterday's recap) and the
// two-step Day Recap that reuses the same screens.
import { h, clear, dateKey, toast, confirmBox, fmtTime } from './util.js';
import * as db from './db.js';
import { logPanel } from './quicklog.js';
import { entryForm, titleOf } from './entry.js';
import { hasDay, hasNight, isNote, yesterdayKey, dayWord, shortDay, aboutText, aboutButton, pickDay, moveEntry, writtenOf } from './about.js';

const PAUSE = 30 * 60000;   // after an explicit exit, don't reopen by itself for a while
const state = () => { const s = db.setting('checkin'); return s && s.date === dateKey() ? s : { date: dateKey(), skipped: [] }; };
const setState = patch => db.setSetting('checkin', { ...state(), ...patch });

/** Next unfinished step (1-3) of this morning's check-in, or null when done. */
export async function nextStep() {
  const s = state(), { entries, factors } = await db.loadAll(), y = s.day || yesterdayKey();
  const at = k => factors.find(f => f.dateKey === k);
  const done = { 1: hasNight(at(dateKey())) || entries.some(e => e.dateKey === dateKey() && e.dream), 2: hasDay(at(y)), 3: entries.some(e => e.dateKey === y && !isNote(e)) };
  for (let i = s.step || 1; i <= 3; i++) {
    if (s.skipped.includes(i)) continue;
    // a step left half way (app closed mid-step) reopens where it was
    if (done[i] && !(i === s.step && !s.exitedAt && i < 3)) continue;
    return i;
  }
  return null;
}
/** Opens the check-in by itself before noon when something is left. Returns true if it opened. */
export async function autoStart(onClose) {
  if (db.setting('autoCheckin', true) === false) return false;
  const hour = new Date().getHours(); if (hour < 4 || hour >= 12) return false;   // before 4 AM is still the night
  if (document.querySelector('.overlay, .modal-wrap')) return false;
  const a = document.activeElement; if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName) && a.value) return false;
  if (Date.now() - (state().exitedAt || 0) < PAUSE) return false;
  const step = await nextStep(); if (!step || document.querySelector('.overlay, .modal-wrap')) return false;
  openFlow({ morning: true, step, onClose }); return true;
}
export const openMorning = async onClose => openFlow({ morning: true, step: (await nextStep()) || 1, onClose });
export const openRecap = (day, onClose, step = 2) => openFlow({ morning: false, step, day, onClose });

async function openFlow({ morning, step, day, onClose }) {
  if (document.querySelector('.ql')) return;
  document.activeElement?.blur?.();
  day = day || state().day || yesterdayKey();
  const steps = morning ? [1, 2, 3] : [2, 3];
  const panel = logPanel({ onKey: k => { if (step !== 1) { day = k; if (morning) setState({ day }); drawHead(); } } });
  const title = h('h2'), bar = h('div', { class: 'ck-bar', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': steps.length }), mid = h('div', { class: 'ck-mid' }), foot = h('div', { class: 'ql-foot ck-foot' });
  let form = null;

  const drawHead = () => {
    const i = steps.indexOf(step);
    title.textContent = step === 1 ? 'Last night' : `${day === dateKey() || day === yesterdayKey() ? dayWord(day) + '’s' : shortDay(day)} ${step === 2 ? 'factors' : 'recap'}`;
    clear(bar); steps.forEach((s, n) => bar.append(h('i', { class: n <= i ? 'on' : '' })));
    bar.setAttribute('aria-valuenow', i + 1); bar.setAttribute('aria-label', `Step ${i + 1} of ${steps.length}`);
  };
  const close = async () => { await panel.flush(); form?.flushDraft(); ov.remove(); onClose && onClose(); };
  const exit = async () => { if (morning) await setState({ step, exitedAt: Date.now() }); await close(); };
  const go = async to => {
    await panel.flush(); form?.flushDraft();
    if (morning) await setState({ step: to || 4, exitedAt: 0 });
    if (!to) { await close(); toast(morning ? 'Check-in done ✓' : 'Day logged ✓'); return; }
    step = to; await draw();
  };
  const next = () => go(steps[steps.indexOf(step) + 1]);
  const skip = async () => { if (morning) await setState({ skipped: [...new Set([...state().skipped, step])] }); next(); };

  async function draw() {
    drawHead(); clear(mid); clear(foot); form = null;
    const back = steps.indexOf(step) > 0 ? h('button', { type: 'button', class: 'btn', 'aria-label': 'Previous step', onclick: () => go(steps[steps.indexOf(step) - 1]) }, '‹') : null;
    const skipBtn = h('button', { type: 'button', class: 'btn', onclick: skip }, 'Skip');
    if (step < 3) {
      await panel.show(step === 1 ? 'night' : 'day', step === 1 ? dateKey() : day);
      mid.append(h('div', { class: 'ck-line' }, panel.about, step === 2 ? panel.same : null), panel.body);
      foot.append(...[back, skipBtn, h('button', { type: 'button', class: 'btn primary', onclick: next }, 'Next')].filter(Boolean));
      return;
    }
    // Step 3: the written recap
    const scroll = h('div', { class: 'ql-body ck-form' });
    const all = await db.all('entries'), today = dateKey();
    // something written this morning but filed under today may be this recap already
    const stray = morning && day < today ? all.filter(e => e.dateKey === today && !isNote(e) && !e.keepDate && dateKey(writtenOf(e)) === today && new Date(writtenOf(e)).getHours() < 12) : [];
    stray.forEach(e => { const card = h('div', { class: 'banner' }, h('span', {}, `“${titleOf(e)}” (written ${fmtTime(writtenOf(e))}) is filed under today. Is it about ${shortDay(day)}?`),
      h('button', { type: 'button', class: 'btn primary', onclick: async () => { if (await confirmBox(`Move “${titleOf(e)}” to ${aboutText(day)}?${e.dream ? ' Its sleep and dream notes stay with this morning.' : ''}`, 'Move it', false)) { await moveEntry(e, day); toast('Moved to ' + shortDay(day)); next(); } } }, 'Move it'),
      h('button', { type: 'button', class: 'btn', onclick: async () => { await db.put('entries', { ...e, keepDate: true }); card.remove(); } }, 'Keep today')); scroll.append(card); });
    form = await entryForm({ isDraft: true, day, lockDay: true, onSaved: next });
    const aboutBox = h('div', { class: 'ql-about' }, aboutButton(day, async () => { const to = await pickDay(day); if (to) { form.setDay(to); day = to; if (morning) await setState({ day }); await draw(); } }));
    scroll.append(form); mid.append(h('div', { class: 'ck-line' }, aboutBox), scroll);
    foot.append(...[back, skipBtn, h('button', { type: 'button', class: 'btn primary', onclick: () => form.isEmpty() ? skip() : form.requestSubmit() }, 'Save and finish')].filter(Boolean));
  }
  const ov = h('div', { class: 'overlay ql ck', role: 'dialog', 'aria-modal': 'true', 'aria-label': morning ? 'Morning check-in' : 'Day recap' },
    h('header', { class: 'ql-head' }, title, panel.status, h('button', { type: 'button', class: 'btn ghost ck-x', 'aria-label': 'Exit', onclick: exit }, '✕')), bar, mid, foot);
  ov.shut = close;
  document.body.append(ov);
  if (morning) await setState({ step, day, exitedAt: 0 });
  await draw();
  requestAnimationFrame(() => ov.classList.add('in'));
}
