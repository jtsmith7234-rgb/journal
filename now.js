// now.js — "+ Now": a quick note about this moment, with an optional mini anxiety check-in.
import { h, clear, uid, dateKey, MOODS, moodEl, toast, debounce, confirmBox, fmtTime } from './util.js';
import * as db from './db.js';
import { COPING } from './anxiety.js';
import { tagPicker, allTags } from './entry.js';
import { shortDay } from './about.js';

const SITUATIONS = ['Work', 'Home or family', 'Driving', 'Around people', 'Health worry', 'Trying to sleep', 'Out of nowhere'];
let draft = '';
export const loadNowDraft = async () => { draft = (await db.get('draft', 'now'))?.text || ''; };

/** Opened straight from a tap (no awaits first) so iPhone shows the keyboard. */
export function openNow(onSaved) {
  if (document.querySelector('.now-sheet')) return;
  let mood = null, anx = false, level = null, situation = null, helped = null;
  const keep = debounce(() => text.isConnected && (text.value ? db.put('draft', { id: 'now', text: text.value }) : db.del('draft', 'now')), 300);
  const text = h('textarea', { id: 'now-text', rows: 4, placeholder: 'What’s happening right now?', 'aria-label': 'Note', value: draft, oninput: () => { draft = text.value; keep(); } });
  const pick = (label, opts, get, set, cls = '') => {
    const wrap = h('div', { class: 'chips ' + cls, role: 'group', 'aria-label': label });
    const draw = () => { clear(wrap); opts.forEach(([v, l, aria]) => wrap.append(h('button', { type: 'button', class: 'chip' + (get() === v ? ' on' : ''), 'aria-pressed': String(get() === v), 'aria-label': aria || null, onclick: () => { set(get() === v ? null : v); draw(); } }, l))); };
    draw(); return wrap;
  };
  const moodRow = h('div', { class: 'mood-row', role: 'group', 'aria-label': 'Mood (optional)' }, MOODS.map(m => h('button', { type: 'button', class: 'mood-btn', 'aria-checked': 'false', role: 'checkbox', 'aria-label': m.label, onclick: () => { mood = mood === m.v ? null : m.v; [...moodRow.children].forEach((b, i) => b.setAttribute('aria-checked', String(MOODS[i].v === mood))); } }, moodEl(m.v))));
  const more = h('div', { class: 'now-anx', hidden: true });
  const toggle = h('label', { class: 'switch-row' }, h('strong', {}, 'Feeling anxious right now'), h('input', { type: 'checkbox', role: 'switch', onchange: async e => {
    anx = e.target.checked; more.hidden = !anx; if (!anx || more.firstChild) return;
    const past = new Map(); (await db.all('checkins')).forEach(c => { const s = (c.situation || '').trim(); if (s && s.length <= 28) past.set(s, (past.get(s) || 0) + 1); });
    const sits = [...new Set([...[...past.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]), ...SITUATIONS])];
    more.append(h('span', { class: 'lbl' }, 'Level (10 worst)'), pick('Level', Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1), `Level ${i + 1}`]), () => level, v => { level = v; }, 'now-level'),
      h('span', { class: 'lbl' }, 'Situation'), pick('Situation', sits.map(s => [s, s]), () => situation, v => { situation = v; }, 'now-scroll'),
      h('span', { class: 'lbl' }, 'What helped'), pick('What helped', COPING.map(s => [s, s]), () => helped, v => { helped = v; }, 'now-scroll'));
  } }));
  const tagSlot = h('div'); let tags = null;
  allTags().then(known => { tags = tagPicker(known, [], () => {}, 'now-tags'); tagSlot.append(tags.el); });

  const save = async () => {
    tags?.commit();
    const body = text.value.trim();
    if (anx && level === null) { toast('Pick a level, or turn off “Feeling anxious”'); return; }
    if (!body && mood === null && !anx && !tags?.get().length) { toast('Write a few words or tap a mood'); return; }
    const now = new Date(), iso = now.toISOString(), id = uid(), day = dateKey(now);
    const rec = { id, kind: 'note', createdAt: iso, writtenAt: iso, dateKey: day, title: '', text: body, mood, tags: tags ? tags.get() : [], favorite: false, photos: [], updatedAt: iso };
    if (anx) {
      rec.checkinId = uid();
      await db.put('checkins', { id: rec.checkinId, noteId: id, mini: true, dateKey: day, timestamp: iso, writtenAt: iso, level, durationMin: null, situation: situation || '', sensations: [], thought: '', action: helped || '', helped: helped ? 'yes' : null, levelAfter: null, updatedAt: iso });
    }
    await db.put('entries', rec); draft = ''; await db.del('draft', 'now');
    m.remove(); toast('Note saved ✓'); onSaved && onSaved();
  };
  const close = async () => { if (text.value.trim() && !(await confirmBox('Discard this note?', 'Discard'))) return; draft = ''; await db.del('draft', 'now'); m.remove(); };
  const m = h('div', { class: 'modal-wrap top now-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Note right now' },
    h('div', { class: 'modal card' },
      h('div', { class: 'now-head' }, h('div', {}, h('h3', {}, '🕒 Right now, ' + fmtTime(new Date())), h('span', { class: 'muted small' }, 'About: Today (' + shortDay(dateKey()) + ')')), h('button', { type: 'button', class: 'btn ghost', 'aria-label': 'Close', onclick: close }, '✕')),
      text, moodRow, db.anxietyOn() ? toggle : null, more, tagSlot,
      h('div', { class: 'now-save' }, h('button', { type: 'button', class: 'btn primary block big', onclick: save }, 'Save note'))));
  document.body.append(m); text.focus();
}
