// day.js — one day in order: last night's sleep, day factors, notes, recap entries.
import { h, clear, fromKey, fmtLong, fmtTime, openOverlay, moodEl } from './util.js';
import * as db from './db.js';
import { openQuickLog } from './quicklog.js';
import { openCheckin } from './anxiety.js';
import { openEntryDetail, titleOf, entryForm } from './entry.js';
import { hasDay, isNote, nightOf, writtenLine, writtenText, dateDiffers } from './about.js';
import { nightLine, dayLine } from './report.js';

export function openDay(key, onChange) {
  openOverlay(fmtLong(fromKey(key)), async body => {
    async function draw() {
      const [es, cs, f] = await Promise.all([db.byIndex('entries', 'dateKey', key), db.byIndex('checkins', 'dateKey', key), db.get('factors', key)]);
      const night = nightOf(f, es), sleep = nightLine({ ...(f || {}), night }), day = dayLine(f);
      const changed = () => { draw(); onChange && onChange(); };
      const line = (half) => { const w = f && f[half]; return w && dateDiffers(w, key) ? h('div', { class: 'muted small' }, 'written ' + writtenText(w)) : null; };
      const list = s => h('ul', { class: 'fact-list' }, s.split('  |  ').map(x => h('li', {}, x)));
      clear(body);
      body.append(h('section', { class: 'card' }, h('h3', {}, '🌙 Last night’s sleep ', h('small', { class: 'muted' }, 'Night before')),
        sleep ? list(sleep) : h('p', { class: 'muted' }, 'Not logged.'), night?.text ? h('p', { class: 'full-text' }, night.text) : null, line('sleepWrittenAt'),
        h('button', { class: 'link-btn', onclick: () => openQuickLog(changed, key, 'night') }, sleep || night ? 'Edit last night’s sleep' : 'Add last night’s sleep')));
      body.append(h('section', { class: 'card' }, h('h3', {}, 'Day factors'), hasDay(f) ? list(day) : h('p', { class: 'muted' }, 'Not logged.'), line('dayWrittenAt'),
        h('button', { class: 'link-btn', onclick: () => openQuickLog(changed, key, 'day') }, hasDay(f) ? 'Edit day factors' : 'Add day factors')));
      const row = (e, badge) => h('button', { class: 'card row-card', onclick: () => openEntryDetail(e.id, changed) }, isNote(e) ? h('span', { 'aria-hidden': 'true' }, '🕒') : moodEl(e.mood, false),
        h('div', {}, h('strong', {}, titleOf(e)), h('div', { class: 'muted small' }, [fmtTime(e.createdAt), badge, writtenLine(e)].filter(Boolean).join(' · '))));
      const notes = es.filter(isNote), linked = new Map(cs.filter(c => c.noteId).map(c => [c.noteId, c]));
      const loose = db.anxietyOn() ? cs.filter(c => !c.noteId || !notes.some(n => n.id === c.noteId)) : [];
      const now = [...notes.map(n => [n.createdAt, row(n, db.anxietyOn() && linked.get(n.id) ? 'Anxiety ' + linked.get(n.id).level : null)]),
        ...loose.map(c => [c.timestamp, h('button', { class: 'card row-card', onclick: () => openCheckin({ existing: c, onSaved: changed }) }, h('span', { class: 'badge' }, 'Anxiety ' + c.level), h('div', {}, h('strong', {}, fmtTime(c.timestamp)), h('div', { class: 'muted small' }, c.situation || 'Check-in')))])].sort((a, b) => a[0].localeCompare(b[0]));
      body.append(h('h3', {}, 'Notes'), ...(now.length ? now.map(x => x[1]) : [h('p', { class: 'muted' }, 'No notes this day.')]));
      const recaps = es.filter(e => !isNote(e)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      body.append(h('h3', {}, 'Recap'), ...recaps.map(e => row(e)),
        h('button', { class: 'btn block', onclick: () => openOverlay('Write about this day', async (b, a) => b.append(await entryForm({ isDraft: true, day: key, lockDay: true, showSave: true, onSaved: () => { a.close(); changed(); } }))) }, recaps.length ? '+ Add another entry' : '+ Write a recap'));
    }
    await draw();
  });
}
