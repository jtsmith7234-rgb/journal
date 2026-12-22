// entry.js — entry cards, the entry form (new + edit), detail view, Markdown export.
import { h, uid, dateKey, fromKey, fmtDay, fmtTime, fmtLong, moodEl, MOODS, toast, openOverlay, confirmBox, saveFile, highlight, debounce, clear } from './util.js';
import * as db from './db.js';
import { processPhoto, photoUrl, blobUrl } from './photos.js';
import { openCheckin } from './anxiety.js';
import { isNote, targetDay, yesterdayKey, dayWord, shortDay, aboutText, aboutButton, pickDay, writtenLine, writtenOf, writtenText, moveEntry, detachDream, nightOf, hasDay, clock, at, timeFor, RECAP_TIME } from './about.js';
import { openDay } from './day.js';
import { nightLine, dayLine } from './report.js';

export const titleOf = e => e.title || (e.text || '').split('\n')[0].slice(0, 80) || (isNote(e) ? 'Note' : 'Untitled');

/** Map dateKey -> peak anxiety level that day (only when module is on). */
export async function anxietyByDay() {
  const m = new Map();
  if (!db.anxietyOn()) return m;
  for (const c of await db.all('checkins')) m.set(c.dateKey, Math.max(m.get(c.dateKey) ?? -1, c.level));
  m.notes = new Map(); if (db.anxietyOn()) (await db.all('checkins')).forEach(c => { if (c.noteId) m.notes.set(c.noteId, c.level); });
  return m;
}

/** Timeline/search card. hl = array of words to highlight. */
export function entryCard(e, { anx, hl, onOpen }) {
  const thumb = h('div', { class: 'thumb', 'aria-hidden': 'true' });
  if (e.photos && e.photos[0]) photoUrl(e.photos[0], true).then(u => { if (u) { thumb.append(h('img', { src: u, alt: '' })); thumb.classList.add('on'); } });
  const preview = h('p', { class: 'preview' }, highlight((e.text || '').trim().slice(0, 300), hl));
  const tagRow = (e.tags || []).length ? h('div', { class: 'tags' }, e.tags.map(t => h('span', { class: 'tag' }, '#', highlight(t, hl)))) : null;
  const a = anx && (isNote(e) ? anx.notes?.get(e.id) : anx.get(e.dateKey));   // a note shows only its own check-in
  return h('button', { class: 'card entry-card', onclick: () => onOpen(e), 'aria-label': `Open entry ${titleOf(e)}` },
    h('div', { class: 'ec-main' },
      h('div', { class: 'ec-meta' }, h('span', {}, isNote(e) ? h('span', { 'aria-label': 'Quick note', title: 'Quick note' }, '🕒 ') : null, fmtDay(fromKey(e.dateKey)), ' · ', fmtTime(e.createdAt)), moodEl(e.mood),
        e.favorite ? h('span', { class: 'star', 'aria-label': 'Favorite' }, '★') : null,
        e.dream ? h('span', { 'aria-label': 'Has dream notes', title: 'Dream logged' }, '🌙') : null,
        a != null && a >= 0 ? h('span', { class: 'badge', title: 'Anxiety check-in that day' }, 'Anxiety ', a) : null),
      h('h3', {}, highlight(titleOf(e), hl)), isNote(e) && (e.text || '').trim() === titleOf(e) ? null : preview, tagRow,
      writtenLine(e) ? h('div', { class: 'written' }, writtenLine(e)) : null),
    thumb);
}

/* ---------------- Entry form (shared by New tab and Edit) ---------------- */
export async function allTags() {
  const set = new Map();
  (await db.all('entries')).forEach(e => (e.tags || []).forEach(t => set.set(t, (set.get(t) || 0) + 1)));
  return [...set.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}

/** Tag editor with autocomplete. commit() adds whatever is still typed. */
let formSeq = 0;
export function tagPicker(known, initial, onChange, id = 'f-tags') {
  let tags = [...initial];
  const box = h('div', { class: 'tags editable' }), sugg = h('div', { class: 'sugg', role: 'listbox', 'aria-label': 'Tag suggestions' });
  const input = h('input', { id, type: 'text', placeholder: 'Add tag, press Enter', autocapitalize: 'none', autocomplete: 'off', 'aria-label': 'Tags' });
  const drawTags = () => { clear(box); tags.forEach(t => box.append(h('button', { type: 'button', class: 'tag rm', 'aria-label': `Remove tag ${t}`, onclick: () => { tags = tags.filter(x => x !== t); drawTags(); drawSugg(); onChange(); } }, '#' + t + ' ✕'))); };
  const add = raw => { const t = raw.trim().replace(/^#/, '').toLowerCase(); if (t && !tags.includes(t)) tags.push(t); input.value = ''; drawTags(); drawSugg(); onChange(); };
  const drawSugg = () => {
    clear(sugg); const q = input.value.trim().replace(/^#/, '').toLowerCase();
    known.filter(t => !tags.includes(t) && (!q || t.includes(q))).slice(0, 8).forEach(t => sugg.append(h('button', { type: 'button', class: 'chip', role: 'option', onpointerdown: ev => ev.preventDefault(), onclick: () => add(t) }, '#' + t)));
  };
  input.addEventListener('input', () => { if (input.value.endsWith(',')) add(input.value.slice(0, -1)); else drawSugg(); });
  input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(input.value); } });
  input.addEventListener('blur', () => { if (input.value.trim()) add(input.value); });
  drawTags(); drawSugg();
  return { el: h('div', { class: 'field' }, h('label', { for: id }, 'Tags'), box, input, sugg), get: () => tags, commit: () => { if (input.value.trim()) add(input.value); } };
}

/**
 * entryForm({entry, isDraft, day, lockDay, slot, onSaved}) -> form element
 * isDraft: autosave and restore. day: which day it is about (default: the day that needs logging).
 * lockDay: the screen around it shows the date, so hide the "Writing about" row and mood.
 * slot(day): optional element shown under the date, redrawn when the day changes.
 */
export async function entryForm({ entry, isDraft, day, lockDay, showSave, onSaved, autofocus, slot }) {
  const n = ++formSeq, fid = x => `f${n}-${x}`;   // two forms can be on screen (New behind the check-in)
  const known = await allTags();
  const templates = (await db.all('templates')).sort((a, b) => (a.order || 0) - (b.order || 0));
  let about = entry ? entry.dateKey : day || await targetDay(), draftId = 'entry';
  let st = entry ? { text: entry.text, title: entry.title, mood: entry.mood ?? null, tags: [...(entry.tags || [])], photos: (entry.photos || []).map(id => ({ id, saved: true })) }
                 : { text: '', title: '', mood: null, tags: [], photos: [] };
  let time = entry ? clock(entry.createdAt) : null;           // null = automatic
  if (isDraft) {
    // the check-in recap and New Entry share a draft when they are about the same day
    const main = await db.get('draft', 'entry'), aboutOf = d => d.about || (d.when ? d.when.slice(0, 10) : null);
    const key = 'recap:' + about, mine = await db.get('draft', key);
    const d = day ? mine || (main && aboutOf(main) === day ? main : null) : main || mine;
    if (d) {
      draftId = d.id; if (!day && aboutOf(d)) about = aboutOf(d);
      time = d.time || (d.when ? d.when.slice(11, 16) : null);
      st = { text: d.text || '', title: d.title || '', mood: d.v ? d.mood ?? null : (d.mood === 3 ? null : d.mood ?? null), tags: d.tags || [], photos: d.photos || [], dream: d.dream };
    } else if (day) draftId = key;
  }
  let autoTime = time === null;
  const defaultTime = () => about < dateKey() ? RECAP_TIME : clock(new Date());

  // which day, and what time it is saved at
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Writing about' });
  const filed = h('strong');
  const timeIn = h('input', { type: 'time', id: fid('time'), class: 'f-time', value: time || defaultTime(), 'aria-label': 'Time', onchange: () => { autoTime = false; persist(); } });
  const slotBox = h('div'), notesBox = h('div');
  const tick = setInterval(() => { if (!timeIn.isConnected) return clearInterval(tick); if (autoTime && document.activeElement !== timeIn) timeIn.value = defaultTime(); }, 20000);
  async function drawAbout() {
    const today = dateKey(), y = yesterdayKey(), other = about !== today && about !== y;
    clear(chips);
    [[y, 'Yesterday'], [today, 'Today']].forEach(([k, l]) => chips.append(h('button', { type: 'button', role: 'radio', class: 'chip' + (about === k ? ' on' : ''), 'aria-checked': String(about === k), onclick: () => setDay(k) }, l)));
    chips.append(h('button', { type: 'button', role: 'radio', class: 'chip' + (other ? ' on' : ''), 'aria-checked': String(other), onclick: async () => { const k = await pickDay(about); if (k) setDay(k); } }, other ? shortDay(about) : 'Other date'));
    filed.textContent = aboutText(about);
    if (slot) slot(about).then(el => { clear(slotBox); if (el) slotBox.append(el); });
    const notes = entry ? [] : (await db.byIndex('entries', 'dateKey', about)).filter(isNote).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    clear(notesBox); if (!notes.length) return;
    const cks = new Map((await db.byIndex('checkins', 'dateKey', about)).map(c => [c.id, c]));
    notesBox.append(h('details', { class: 'card day-notes', open: true }, h('summary', {}, `Notes from that day (${notes.length})`), notes.map(n => {
      const c = db.anxietyOn() && cks.get(n.checkinId), bits = [n.text, c ? `Anxiety ${c.level}/10${c.situation ? ', ' + c.situation : ''}` : null].filter(Boolean);
      return h('div', { class: 'dn' }, h('div', {}, h('span', { class: 'muted small' }, '🕒 ' + fmtTime(n.createdAt), n.mood ? [' ', moodEl(n.mood)] : null), h('p', {}, bits.join(' · '))),
        h('button', { type: 'button', class: 'btn small', 'aria-label': 'Add this note to the recap', onclick: () => { text.value = (text.value.trim() ? text.value.trimEnd() + '\n' : '') + `${fmtTime(n.createdAt)}: ${bits.join('. ')}`; persist(); toast('Added to your text'); } }, 'Use')); })));
  }
  function setDay(k) { about = k; if (entry && autoTimeOnMove) timeIn.value = k === entry.dateKey ? clock(entry.createdAt) : timeFor(entry, k); else if (autoTime) timeIn.value = defaultTime(); drawAbout(); persist(); }
  let autoTimeOnMove = true; timeIn.addEventListener('change', () => { autoTimeOnMove = false; });

  const text = h('textarea', { id: fid('text'), class: 'f-text', rows: 9, placeholder: 'Start writing…', 'aria-label': 'Entry text', value: st.text });
  const title = h('input', { id: fid('title'), class: 'f-title', type: 'text', placeholder: 'Give it a title (optional)', value: st.title });
  let mood = st.mood;
  const moodBtns = MOODS.map(m => h('button', { type: 'button', class: 'mood-btn', role: 'checkbox', 'aria-checked': 'false', 'aria-label': m.label, onclick: () => { mood = mood === m.v ? null : m.v; sync(); persist(); } }, moodEl(m.v)));
  const moodRow = h('div', { class: 'mood-row', role: 'group', 'aria-label': 'Mood' }, moodBtns);
  const sync = () => moodBtns.forEach((b, i) => b.setAttribute('aria-checked', String(MOODS[i].v === mood)));
  sync();
  const tags = tagPicker(known, st.tags, () => persist(), fid('tags'));

  // photos
  const photoRow = h('div', { class: 'photo-row' });
  const fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr-file', 'aria-label': 'Choose photos', id: fid('photo'),
    onchange: async () => {
      for (const f of fileIn.files) { try { const p = await processPhoto(f); st.photos.push(p); } catch (e) { toast('Could not read one photo'); } }
      fileIn.value = ''; drawPhotos(); persist();
    } });
  const drawPhotos = () => {
    clear(photoRow);
    st.photos.forEach(p => {
      const img = h('img', { alt: 'Attached photo' });
      if (p.saved) photoUrl(p.id, true).then(u => img.src = u); else img.src = blobUrl(p.thumb);
      photoRow.append(h('div', { class: 'ph' }, img, h('button', { type: 'button', class: 'ph-x', 'aria-label': 'Remove photo', onclick: () => { st.photos = st.photos.filter(x => x !== p); drawPhotos(); persist(); } }, '✕')));
    });
  };
  drawPhotos();

  // templates menu
  const tmplBtn = h('button', { type: 'button', class: 'btn', 'aria-haspopup': 'true', onclick: openTemplates }, 'Templates ▾');
  function openTemplates() {
    const menu = h('div', { class: 'modal-wrap', onclick: ev => { if (ev.target === menu) menu.remove(); } },
      h('div', { class: 'modal card menu', role: 'menu', 'aria-label': 'Templates' },
        h('h3', {}, 'Templates'),
        h('button', { class: 'btn block', role: 'menuitem', onclick: () => { const bodies = templates.map(t => t.body.trim()); if (!text.value.trim() || bodies.includes(text.value.trim())) { text.value = ''; persist(); } else toast('Blank — your text was left as is'); menu.remove(); text.focus(); } }, 'Blank'),
        templates.map(t => h('button', { class: 'btn block', role: 'menuitem', onclick: () => { text.value = text.value.trim() ? text.value.trimEnd() + '\n\n' + t.body : t.body; persist(); menu.remove(); text.focus(); } }, t.name)),
        h('button', { class: 'btn ghost block', onclick: () => menu.remove() }, 'Close')));
    document.body.append(menu);
  }

  // draft autosave
  let dirty = false, saving = false;
  const isEmpty = () => !text.value.trim() && !title.value.trim() && !tags.get().length && !st.photos.length && mood === null && !st.dream;
  const writeDraft = async () => {
    if (!isDraft || !dirty || saving) return; dirty = false;
    if (isEmpty() && (lockDay || autoTime)) return db.del('draft', draftId);
    await db.put('draft', { id: draftId, v: 2, about, text: text.value, title: title.value, mood, tags: tags.get(), time: autoTime ? null : timeIn.value, photos: st.photos.filter(p => !p.saved), dream: st.dream });
  };
  const later = debounce(writeDraft, 350);
  function persist() { dirty = true; later(); }
  [text, title].forEach(i => i.addEventListener('input', persist));
  const onHide = () => { if (!text.isConnected) return document.removeEventListener('visibilitychange', onHide); if (document.visibilityState === 'hidden') writeDraft(); };
  document.addEventListener('visibilitychange', onHide);

  async function save() {
    if (saving) return;
    tags.commit();
    const body = text.value.trim();
    if (!body && !title.value.trim() && !st.photos.length && !st.dream && !(entry && isNote(entry))) { toast('Write something first'); text.focus(); return; }
    saving = true;
    const now = new Date(), created = !entry && autoTime && about === dateKey() ? now : at(about, timeIn.value || defaultTime());
    const photoIds = [];
    for (const p of st.photos) { if (!p.saved) await db.put('photos', { id: p.id, blob: p.blob, thumb: p.thumb }); photoIds.push(p.id); }
    if (entry) for (const id of entry.photos || []) if (!photoIds.includes(id)) await db.del('photos', id);
    const firstLine = body.split('\n')[0].trim().slice(0, 80);
    let rec = { kind: 'recap', ...(entry || {}), id: entry ? entry.id : uid(), createdAt: created.toISOString(), dateKey: about, writtenAt: entry ? writtenOf(entry) : now.toISOString(),
      title: title.value.trim() || (entry && isNote(entry) ? '' : firstLine), text: body, mood, tags: [...tags.get()], favorite: entry ? entry.favorite : false, photos: photoIds, updatedAt: now.toISOString() };
    if (entry && entry.dateKey !== about) { await moveEntry(entry, about, timeIn.value); if (entry.dream) delete rec.dream; }
    // an unfinished draft from an older version may still hold a dream: file it with that morning's sleep
    if (!entry && st.dream) await detachDream({ dateKey: dateKey(), dream: st.dream });
    if (body || rec.title || photoIds.length || entry) await db.put('entries', rec);
    if (isDraft) await db.del('draft', draftId);
    toast(about === dateKey() ? 'Entry saved ✓' : `Saved under ${shortDay(about)} ✓`);
    if (isDraft && !lockDay) { text.value = ''; title.value = ''; }
    onSaved && onSaved(rec);
  }

  const form = h('form', { class: 'entry-form', onsubmit: ev => { ev.preventDefault(); save(); } },
    lockDay ? null : h('div', { class: 'field' }, h('span', { class: 'lbl' }, entry && isNote(entry) ? 'This note is about' : 'Writing about:'), chips),
    h('div', { class: 'field' }, h('label', { for: fid('title') }, 'Title'), title),
    h('div', { class: 'filed-row' }, h('div', { class: 'filed-as' }, h('span', { class: 'lbl' }, 'Filed under:'), filed), h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Time'), timeIn), tmplBtn),
    slotBox, notesBox,
    h('div', { class: 'field' }, h('label', { for: fid('text') }, 'What’s going on?'), text),
    lockDay ? null : h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Mood (optional)'), moodRow),
    tags.el,
    h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Photos'), photoRow, h('label', { class: 'btn', for: fid('photo') }, '📷 Add photos'), fileIn),
    lockDay && !showSave ? h('button', { type: 'submit', hidden: true }) : h('button', { class: 'btn primary block big', type: 'submit' }, entry ? 'Save changes' : 'Save entry'));
  await drawAbout();
  if (autofocus && !matchMedia('(pointer: coarse)').matches) setTimeout(() => title.focus(), 50);
  form.isEmpty = isEmpty; form.flushDraft = writeDraft;
  // used by the check-in when the date is changed there: the draft follows the new day
  form.setDay = k => { db.del('draft', draftId); draftId = 'recap:' + k; about = k; dirty = true; writeDraft(); };
  return form;
}

export const DREAM_TYPES = { pleasant: 'Pleasant', neutral: 'Neutral', strange: 'Strange', bad: 'Upsetting', nightmare: 'Nightmare', none: 'No dream remembered' };
export const WAKINGS = { none: 'No', once: 'Once', several: '2 or more' };
export const dreamMeta = d => [d.type && 'Dream: ' + DREAM_TYPES[d.type], d.quality && `Sleep quality ${d.quality}/5`, d.wakings && 'Woke at night: ' + WAKINGS[d.wakings], d.energy && `Morning energy ${d.energy}/5`].filter(Boolean).join(' | ');
function dreamView(d) {
  return h('div', { class: 'card dream-view' }, h('h4', {}, '🌙 Dreams & sleep'), d.text ? h('p', { class: 'full-text' }, d.text) : null, dreamMeta(d) ? h('p', { class: 'muted small' }, dreamMeta(d)) : null);
}

/* ---------------- Detail ---------------- */
export async function openEntryDetail(id, onChange) {
  openOverlay('Entry', async (body, api) => {
    async function draw() {
      const e = await db.get('entries', id);
      if (!e) return api.close();
      clear(body);
      const cks = db.anxietyOn() ? (await db.byIndex('checkins', 'dateKey', e.dateKey)).sort((a, b) => a.timestamp.localeCompare(b.timestamp)) : [];
      const photos = h('div', { class: 'photos-full' });
      (e.photos || []).forEach(pid => photoUrl(pid).then(u => u && photos.append(h('img', { src: u, alt: 'Entry photo' }))));
      body.append(h('article', { class: 'card detail' },
        h('div', { class: 'ec-meta' }, h('span', {}, isNote(e) ? '🕒 ' : '', fmtTime(e.createdAt)), moodEl(e.mood), e.favorite ? h('span', { class: 'star' }, '★') : null),
        h('div', { class: 'about-line' }, aboutButton(e.dateKey, async () => { const to = await pickDay(e.dateKey); if (!to) return; await moveEntry(e, to); toast('Moved to ' + shortDay(to)); await draw(); onChange && onChange(); }),
          h('span', { class: 'written' }, 'written ' + writtenText(writtenOf(e)))),
        isNote(e) && !e.title ? null : h('h2', {}, titleOf(e)),
        h('p', { class: 'full-text' }, e.text),
        e.dream ? dreamView(e.dream) : null,
        (e.tags || []).length ? h('div', { class: 'tags' }, e.tags.map(t => h('span', { class: 'tag' }, '#' + t))) : null, photos),
        cks.length ? h('div', { class: 'card' }, h('h3', {}, 'Anxiety check-ins this day'),
          cks.map(c => h('button', { class: 'row-btn', onclick: () => openCheckin({ existing: c, onSaved: () => { draw(); onChange && onChange(); } }) },
            fmtTime(c.timestamp), ' — level ', c.level, c.levelAfter != null ? ` → ${c.levelAfter}` : '', c.situation ? ' · ' + c.situation : ''))) : '',
        h('div', { class: 'row wrap gap' },
          h('button', { class: 'btn', onclick: () => edit(e) }, 'Edit'),
          h('button', { class: 'btn', onclick: () => openDay(e.dateKey, () => { draw(); onChange && onChange(); }) }, 'Open day'),
          h('button', { class: 'btn', 'aria-pressed': String(!!e.favorite), onclick: async () => { e.favorite = !e.favorite; e.updatedAt = new Date().toISOString(); await db.put('entries', e); toast(e.favorite ? 'Added to favorites' : 'Removed from favorites'); draw(); onChange && onChange(); } }, e.favorite ? '★ Unfavorite' : '☆ Favorite'),
          h('button', { class: 'btn', onclick: async () => saveFile(`journal-${e.dateKey}.md`, await entriesToMarkdown([e]), 'text/markdown') }, 'Export .md'),
          h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox(e.checkinId ? 'Delete this note and its anxiety check-in? This cannot be undone.' : 'Delete this entry and its photos? This cannot be undone.')) { for (const p of e.photos || []) await db.del('photos', p); if (e.checkinId) await db.del('checkins', e.checkinId); await db.del('entries', e.id); toast('Entry deleted'); onChange && onChange(); api.close(); } } }, 'Delete')));
    }
    async function edit(e) {
      openOverlay('Edit entry', async (b, a) => { b.append(await entryForm({ entry: e, onSaved: () => { a.close(); draw(); onChange && onChange(); } })); });
    }
    await draw();
  });
}

/* ---------------- Markdown export ---------------- */
export async function entriesToMarkdown(entries, logs) {
  const out = ['# Journal export', '', `_Exported ${new Date().toLocaleString()}_`, ''];
  const checkins = await db.all('checkins');
  const one = e => {
    out.push(`## ${titleOf(e)}`, `About: ${aboutText(e.dateKey)}, ${fmtTime(e.createdAt)}${isNote(e) ? ' · Quick note' : ''}${e.mood ? ` · Mood: ${MOODS[e.mood - 1].label} (${e.mood}/5)` : ''}${e.favorite ? ' · ★ Favorite' : ''}`, `Written: ${new Date(writtenOf(e)).toLocaleString()}`);
    if ((e.tags || []).length) out.push('', 'Tags: ' + e.tags.map(t => '#' + t).join(' '));
    if ((e.photos || []).length) out.push('', `(${e.photos.length} photo${e.photos.length > 1 ? 's' : ''} not included in Markdown)`);
    out.push('', e.text || '', '');
    if (e.dream) { out.push('**Dreams & sleep**' + (dreamMeta(e.dream) ? ' (' + dreamMeta(e.dream) + ')' : ''), ''); if (e.dream.text) out.push(e.dream.text, ''); }
    const cks = checkins.filter(c => isNote(e) ? c.id === e.checkinId : c.dateKey === e.dateKey);
    if (cks.length && db.anxietyOn()) { out.push(isNote(e) ? 'Anxiety check-in:' : 'Anxiety check-ins that day:'); cks.forEach(c => out.push(`- ${fmtTime(c.timestamp)}: level ${c.level}/10${c.levelAfter != null ? ` → ${c.levelAfter}` : ''}${c.situation ? ' — ' + c.situation : ''}${c.action ? ` (did: ${c.action})` : ''}`)); out.push(''); }
    out.push('---', '');
  };
  const sorted = [...entries].sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.createdAt.localeCompare(b.createdAt));
  if (!logs) { sorted.forEach(one); return out.join('\n'); }
  const F = new Map(logs.map(f => [f.dateKey, f]));
  for (const k of [...new Set([...sorted.map(e => e.dateKey), ...F.keys()])].sort()) {
    const f = F.get(k), n = nightLine(f), d = dayLine(f);
    out.push(`# ${fmtLong(fromKey(k))}`, '');
    if (n) out.push('Night before: ' + n.replaceAll('  |  ', ', '), ''); if (f?.night?.text) out.push('Dream note: ' + f.night.text, '');
    if (d) out.push('Day factors: ' + d.replaceAll('  |  ', ', '), '');
    sorted.filter(e => e.dateKey === k).forEach(one);
  }
  return out.join('\n');
}
