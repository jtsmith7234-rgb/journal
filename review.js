// review.js — Settings > Review recent dates. Suggests entries that may be about the day before.
// Nothing moves without a tap and a confirmation.
import { h, clear, dateKey, addDays, openOverlay, confirmBox, toast } from './util.js';
import * as db from './db.js';
import { titleOf, openEntryDetail } from './entry.js';
import { hasDay, isNote, writtenOf, writtenText, aboutText, shortDay, dayBefore, moveEntry, moveLog, pickDay } from './about.js';

/** Last 14 days: entries plus morning-logged factors, with a reason when the date looks off. */
export async function reviewList() {
  const from = dateKey(addDays(new Date(), -13)), { entries, factors } = await db.loadAll();
  const F = new Map(factors.map(f => [f.dateKey, f]));
  const amSame = r => { const w = writtenOf(r); return !!w && dateKey(w) === r.dateKey && new Date(w).getHours() < 12; };
  const items = entries.filter(e => e.dateKey >= from && !isNote(e)).map(e => {
    const hit = ((e.title || '') + ' ' + (e.text || '')).match(/\b(yesterday|last night)\b/i), am = amSame(e);
    const why = am && !e.keepDate ? (hit ? `Written in the morning and mentions “${hit[0].toLowerCase()}”` : !hasDay(F.get(e.dateKey)) ? 'Written in the morning, and this day has no factors yet' : null) : null;
    return { e, am, why, key: e.dateKey, at: writtenOf(e) };
  });
  factors.filter(f => f.dateKey >= from && hasDay(f)).forEach(f => {
    const w = f.dayWrittenAt || f.writtenAt || f.updatedAt, am = w && dateKey(w) === f.dateKey && new Date(w).getHours() < 12;
    if (am && !hasDay(F.get(dayBefore(f.dateKey))) && !f.keepDate) items.push({ f, am, why: 'Day factors logged in the morning of the same day', key: f.dateKey, at: w });
  });
  return items.sort((a, b) => b.key.localeCompare(a.key) || (b.at || '').localeCompare(a.at || ''));
}
export function openReview(onClose) {
  openOverlay('Review recent dates', async body => {
    async function draw() {
      const items = await reviewList(), flagged = items.filter(i => i.why), rest = items.filter(i => !i.why);
      clear(body);
      body.append(h('p', { class: 'muted' }, 'Your last 14 days. Flagged items may be about the day before. Nothing moves unless you confirm.'));
      const card = i => {
        const to = dayBefore(i.key), name = i.e ? `“${titleOf(i.e)}”` : 'Day factors';
        const move = async day => {
          if (!(await confirmBox(`Move ${name} from ${aboutText(i.key)} to ${aboutText(day)}?${i.e?.dream ? ' Its sleep and dream notes stay with the morning you woke up.' : i.f ? ' Sleep stays where it is.' : ''}`, 'Move it', false))) return;
          if (i.e) await moveEntry(i.e, day); else if (!(await moveLog(i.key, day, 'day'))) return toast(shortDay(day) + ' already has factors');
          toast('Moved to ' + shortDay(day)); draw();
        };
        return h('div', { class: 'card review' + (i.why ? ' flag' : '') }, h('strong', {}, i.e ? titleOf(i.e) : 'Day factors'),
          h('div', { class: 'muted small' }, 'About: ' + aboutText(i.key) + (i.at ? ' · written ' + writtenText(i.at) : '')),
          i.why ? h('div', { class: 'small why' }, '⚑ ' + i.why) : null,
          h('div', { class: 'row gap wrap' },
            i.am ? h('button', { class: 'btn' + (i.why ? ' primary' : ''), onclick: () => move(to) }, 'Move to ' + shortDay(to)) : null,
            i.why ? h('button', { class: 'btn', onclick: async () => { if (i.e) await db.put('entries', { ...i.e, keepDate: true }); else await db.put('factors', { ...i.f, keepDate: true }); draw(); } }, 'Keep') : h('button', { class: 'btn', onclick: async () => { const d = await pickDay(i.key); if (d) move(d); } }, 'Change date'),
            i.e ? h('button', { class: 'btn ghost', onclick: () => openEntryDetail(i.e.id, draw) }, 'Open') : null));
      };
      if (flagged.length) body.append(h('h3', {}, `Worth checking (${flagged.length})`), ...flagged.map(card));
      if (rest.length) body.append(h('h3', {}, flagged.length ? 'Everything else' : 'Nothing looks off'), ...rest.map(card));
      if (!items.length) body.append(h('p', { class: 'card' }, 'No entries in the last 14 days.'));
    }
    await draw();
  }, { onClose });
}
