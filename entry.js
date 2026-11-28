// entry.js — entry cards, the entry form (new + edit), detail view, Markdown export.
import { h, uid, dateKey, toLocalInput, fmtDay, fmtTime, fmtLong, moodEl, MOODS, toast, openOverlay, confirmBox, saveFile, highlight, debounce, clear } from './util.js';
import * as db from './db.js';
import { processPhoto, photoUrl, blobUrl } from './photos.js';
import { openCheckin } from './anxiety.js';

export const titleOf = e => e.title || (e.text || '').split('\n')[0].slice(0, 80) || 'Untitled';

/** Map dateKey -> peak anxiety level that day (only when module is on). */
export async function anxietyByDay() {
  const m = new Map();
  if (!db.anxietyOn()) return m;
  for (const c of await db.all('checkins')) m.set(c.dateKey, Math.max(m.get(c.dateKey) ?? -1, c.level));
  return m;
}

/** Timeline/search card. hl = array of words to highlight. */
export function entryCard(e, { anx, hl, onOpen }) {
  const thumb = h('div', { class: 'thumb', 'aria-hidden': 'true' });
  if (e.photos && e.photos[0]) photoUrl(e.photos[0], true).then(u => { if (u) { thumb.append(h('img', { src: u, alt: '' })); thumb.classList.add('on'); } });
  const preview = h('p', { class: 'preview' }, highlight((e.text || '').trim().slice(0, 300), hl));
  const tagRow = (e.tags || []).length ? h('div', { class: 'tags' }, e.tags.map(t => h('span', { class: 'tag' }, '#', highlight(t, hl)))) : null;
  const a = anx && anx.get(e.dateKey);
  return h('button', { class: 'card entry-card', onclick: () => onOpen(e), 'aria-label': `Open entry ${titleOf(e)}` },
    h('div', { class: 'ec-main' },
      h('div', { class: 'ec-meta' }, h('span', {}, fmtDay(e.createdAt), ' · ', fmtTime(e.createdAt)), moodEl(e.mood),
        e.favorite ? h('span', { class: 'star', 'aria-label': 'Favorite' }, '★') : null,
        e.dream ? h('span', { 'aria-label': 'Has dream notes', title: 'Dream logged' }, '🌙') : null,
        a != null && a >= 0 ? h('span', { class: 'badge', title: 'Anxiety check-in that day' }, 'Anxiety ', a) : null),
      h('h3', {}, highlight(titleOf(e), hl)), preview, tagRow),
    thumb);
}

/* ---------------- Entry form (shared by New tab and Edit) ---------------- */
export async function allTags() {
  const set = new Map();
  (await db.all('entries')).forEach(e => (e.tags || []).forEach(t => set.set(t, (set.get(t) || 0) + 1)));
  return [...set.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}

/**
 * entryForm({entry, isDraft, onSaved}) -> element
 * isDraft: autosave to the draft store and restore on open.
 */
export async function entryForm({ entry, isDraft, onSaved, autofocus, slot }) {
  const known = await allTags();
  const templates = (await db.all('templates')).sort((a, b) => (a.order || 0) - (b.order || 0));
  let st = entry ? { text: entry.text, title: entry.title, mood: entry.mood, tags: [...entry.tags], when: toLocalInput(entry.createdAt), photos: entry.photos.map(id => ({ id, saved: true })), dream: { ...(entry.dream || {}) } }
                 : { text: '', title: '', mood: 3, tags: [], when: null, photos: [], dream: {} };
  if (isDraft) {
    const d = await db.get('draft', 'entry');
    if (d) st = { text: d.text || '', title: d.title || '', mood: d.mood || 3, tags: d.tags || [], when: d.when || null, photos: d.photos || [], dream: d.dream || {} };
  }
  const nowStr = () => toLocalInput(new Date());
  const whenInput = h('input', { type: 'datetime-local', id: 'f-when', value: st.when || nowStr() });
  let touchedWhen = !!st.when;
  whenInput.addEventListener('change', () => { touchedWhen = true; persist(); });
  // keep "now" fresh until the user picks a time
  const tick = setInterval(() => { if (!whenInput.isConnected) return clearInterval(tick); if (!touchedWhen && document.activeElement !== whenInput) whenInput.value = nowStr(); }, 20000);

  const text = h('textarea', { id: 'f-text', rows: 9, placeholder: 'Start writing…', 'aria-label': 'Entry text', value: st.text });
  const title = h('input', { id: 'f-title', type: 'text', placeholder: 'Give it a title (optional)', value: st.title });
  let mood = st.mood;
  const moodBtns = MOODS.map(m => h('button', { type: 'button', class: 'mood-btn', role: 'radio', 'aria-checked': String(m.v === mood), 'aria-label': m.label,
    onclick: () => { mood = m.v; sync(); persist(); } }, moodEl(m.v)));
  const moodRow = h('div', { class: 'mood-row', role: 'radiogroup', 'aria-label': 'Mood' }, moodBtns);
  const sync = () => moodBtns.forEach((b, i) => b.setAttribute('aria-checked', String(MOODS[i].v === mood)));
  sync();

  // tags
  let tags = [...st.tags];
  const tagBox = h('div', { class: 'tags editable' });
  const tagIn = h('input', { id: 'f-tags', type: 'text', placeholder: 'Add tag, press Enter', autocapitalize: 'none', autocomplete: 'off', 'aria-label': 'Tags' });
  const sugg = h('div', { class: 'sugg', role: 'listbox', 'aria-label': 'Tag suggestions' });
  const drawTags = () => { clear(tagBox); tags.forEach(t => tagBox.append(h('button', { type: 'button', class: 'tag rm', 'aria-label': `Remove tag ${t}`, onclick: () => { tags = tags.filter(x => x !== t); drawTags(); persist(); } }, '#' + t + ' ✕'))); };
  const addTag = raw => { const t = raw.trim().replace(/^#/, '').toLowerCase(); if (t && !tags.includes(t)) tags.push(t); tagIn.value = ''; drawTags(); drawSugg(); persist(); };
  const drawSugg = () => {
    clear(sugg); const q = tagIn.value.trim().replace(/^#/, '').toLowerCase();
    known.filter(t => !tags.includes(t) && (!q || t.includes(q))).slice(0, 8).forEach(t => sugg.append(h('button', { type: 'button', class: 'chip', role: 'option', onclick: () => addTag(t) }, '#' + t)));
  };
  tagIn.addEventListener('input', () => { if (tagIn.value.endsWith(',')) addTag(tagIn.value.slice(0, -1)); else drawSugg(); });
  tagIn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); addTag(tagIn.value); } });
  tagIn.addEventListener('blur', () => { if (tagIn.value.trim()) addTag(tagIn.value); });
  drawTags(); drawSugg();

  // photos
  const photoRow = h('div', { class: 'photo-row' });
  const fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr-file', 'aria-label': 'Choose photos', id: 'f-photo',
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


  // dreams & sleep (optional)
  const dr = { ...(st.dream || {}) };
  const drText = h('textarea', { id: 'f-dream', rows: 4, placeholder: 'What do you remember? Even a few words…', 'aria-label': 'Dream', value: dr.text || '' });
  drText.addEventListener('input', () => { dr.text = drText.value; persist(); });
  const pillRow = (key, label, opts) => {
    const wrap = h('div', { class: 'chips', role: 'group', 'aria-label': label });
    const draw = () => { clear(wrap); opts.forEach(([v, l]) => wrap.append(h('button', { type: 'button', class: 'chip' + (dr[key] === v ? ' on' : ''), 'aria-pressed': String(dr[key] === v),
      onclick: () => { if (dr[key] === v) delete dr[key]; else dr[key] = v; draw(); persist(); } }, l))); };
    draw(); return h('div', { class: 'field' }, h('span', { class: 'lbl' }, label), wrap);
  };
  const dreamHas = () => !!(dr.text || dr.type || dr.quality || dr.wakings);
  const dreamBox = h('details', { class: 'card dream-card' });
  if (dreamHas()) dreamBox.open = true;
  dreamBox.append(h('summary', {}, '🌙 Dreams & sleep (optional)'),
    h('div', { class: 'field' }, h('label', { for: 'f-dream' }, 'Last night’s dream'), drText),
    pillRow('type', 'Dream feel', [['pleasant', 'Pleasant'], ['neutral', 'Neutral'], ['strange', 'Strange'], ['bad', 'Upsetting'], ['nightmare', 'Nightmare'], ['none', 'Don’t recall']]),
    pillRow('quality', 'Sleep quality', [[1, '1 Poor'], [2, '2'], [3, '3 Okay'], [4, '4'], [5, '5 Great']]),
    pillRow('wakings', 'Woke up during the night', [['none', 'No'], ['once', 'Once'], ['several', '2 or more']]));
  const dreamOut = () => { const o = {}; if (dr.text && dr.text.trim()) o.text = dr.text.trim(); ['type', 'quality', 'wakings'].forEach(k => { if (dr[k] != null) o[k] = dr[k]; }); return Object.keys(o).length ? o : null; };

  // draft autosave
  const persist = debounce(async () => {
    if (!isDraft) return;
    const d = { id: 'entry', text: text.value, title: title.value, mood, tags, when: touchedWhen ? whenInput.value : null, photos: st.photos.filter(p => !p.saved), dream: dreamOut() };
    const empty = !dreamOut() && !d.text && !d.title && !d.tags.length && !d.photos.length && !d.when && d.mood === 3;
    if (empty) await db.del('draft', 'entry'); else await db.put('draft', d);
  }, 350);
  [text, title].forEach(i => i.addEventListener('input', persist));
  const flush = () => { if (isDraft) persist(); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { flush(); persist.flush?.(); } });
  // make sure last keystrokes hit the DB when hidden: write immediately
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden' && isDraft && text.isConnected) {
      const d = { id: 'entry', text: text.value, title: title.value, mood, tags, when: touchedWhen ? whenInput.value : null, photos: st.photos.filter(p => !p.saved), dream: dreamOut() };
      if (dreamOut() || d.text || d.title || d.tags.length || d.photos.length) await db.put('draft', d);
    }
  });

  async function save() {
    const body = text.value.trim();
    if (!body && !title.value.trim() && !st.photos.length && !dreamOut()) { toast('Write something first'); text.focus(); return; }
    const when = whenInput.value ? new Date(whenInput.value) : new Date();
    const useNow = !entry && !touchedWhen;
    const created = useNow ? new Date() : when;
    const photoIds = [];
    for (const p of st.photos) { if (!p.saved) await db.put('photos', { id: p.id, blob: p.blob, thumb: p.thumb }); photoIds.push(p.id); }
    if (entry) for (const id of entry.photos) if (!photoIds.includes(id)) await db.del('photos', id);
    const firstLine = body.split('\n')[0].trim().slice(0, 80);
    const rec = { ...(entry || {}), id: entry ? entry.id : uid(), createdAt: created.toISOString(), dateKey: dateKey(created),
      title: title.value.trim() || firstLine, text: body, mood, tags: [...tags], favorite: entry ? entry.favorite : false, photos: photoIds, updatedAt: new Date().toISOString() };
    const dOut = dreamOut(); if (dOut) rec.dream = dOut; else delete rec.dream;
    await db.put('entries', rec);
    if (isDraft) { await db.del('draft', 'entry'); text.value = ''; title.value = ''; tags = []; mood = 3; st = { photos: [] }; for (const k of Object.keys(dr)) delete dr[k]; drText.value = ''; dreamBox.open = false; dreamBox.querySelectorAll('.chip.on').forEach(c => { c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); }); touchedWhen = false; whenInput.value = nowStr(); drawTags(); drawPhotos(); sync(); known.splice(0, known.length, ...await allTags()); drawSugg(); }
    toast('Entry saved ✓');
    onSaved && onSaved(rec);
  }

  // Order: title, date/time (+templates), optional slot (e.g. Today's factors), narrative, mood, tags, photos, save.
  const form = h('form', { class: 'entry-form', onsubmit: ev => { ev.preventDefault(); save(); } },
    h('div', { class: 'field' }, h('label', { for: 'f-title' }, 'Title'), title),
    h('div', { class: 'row between wrap' }, h('div', { class: 'field grow' }, h('label', { for: 'f-when' }, 'Date & time'), whenInput), tmplBtn),
    slot || null,
    h('div', { class: 'field' }, h('label', { for: 'f-text' }, 'What’s going on?'), text),
    dreamBox,
    h('div', { class: 'field' }, h('span', { class: 'lbl', id: 'mood-lbl' }, 'Mood'), moodRow),
    h('div', { class: 'field' }, h('label', { for: 'f-tags' }, 'Tags'), tagBox, tagIn, sugg),
    h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Photos'), photoRow,
      h('label', { class: 'btn', for: 'f-photo' }, '📷 Add photos'), fileIn),
    h('button', { class: 'btn primary block big', type: 'submit' }, entry ? 'Save changes' : 'Save entry'));
  if (autofocus) setTimeout(() => title.focus(), 50);
  return form;
}

export const DREAM_TYPES = { pleasant: 'Pleasant', neutral: 'Neutral', strange: 'Strange', bad: 'Upsetting', nightmare: 'Nightmare', none: 'Don’t recall' };
export const WAKINGS = { none: 'No', once: 'Once', several: '2 or more' };
export const dreamMeta = d => [d.type && 'Dream: ' + DREAM_TYPES[d.type], d.quality && `Sleep quality ${d.quality}/5`, d.wakings && 'Woke at night: ' + WAKINGS[d.wakings]].filter(Boolean).join(' | ');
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
      e.photos.forEach(pid => photoUrl(pid).then(u => u && photos.append(h('img', { src: u, alt: 'Entry photo' }))));
      body.append(h('article', { class: 'card detail' },
        h('div', { class: 'ec-meta' }, h('span', {}, fmtLong(e.createdAt), ' · ', fmtTime(e.createdAt)), moodEl(e.mood), e.favorite ? h('span', { class: 'star' }, '★') : null),
        h('h2', {}, e.title || 'Untitled'),
        h('p', { class: 'full-text' }, e.text),
        e.dream ? dreamView(e.dream) : null,
        (e.tags || []).length ? h('div', { class: 'tags' }, e.tags.map(t => h('span', { class: 'tag' }, '#' + t))) : null, photos),
        cks.length ? h('div', { class: 'card' }, h('h3', {}, 'Anxiety check-ins this day'),
          cks.map(c => h('button', { class: 'row-btn', onclick: () => openCheckin({ existing: c, onSaved: () => { draw(); onChange && onChange(); } }) },
            fmtTime(c.timestamp), ' — level ', c.level, c.levelAfter != null ? ` → ${c.levelAfter}` : '', c.situation ? ' · ' + c.situation : ''))) : '',
        h('div', { class: 'row wrap gap' },
          h('button', { class: 'btn', onclick: () => edit(e) }, 'Edit'),
          h('button', { class: 'btn', 'aria-pressed': String(!!e.favorite), onclick: async () => { e.favorite = !e.favorite; e.updatedAt = new Date().toISOString(); await db.put('entries', e); toast(e.favorite ? 'Added to favorites' : 'Removed from favorites'); draw(); onChange && onChange(); } }, e.favorite ? '★ Unfavorite' : '☆ Favorite'),
          h('button', { class: 'btn', onclick: async () => saveFile(`journal-${e.dateKey}.md`, await entriesToMarkdown([e]), 'text/markdown') }, 'Export .md'),
          h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Delete this entry and its photos? This cannot be undone.')) { for (const p of e.photos) await db.del('photos', p); await db.del('entries', e.id); toast('Entry deleted'); onChange && onChange(); api.close(); } } }, 'Delete')));
    }
    async function edit(e) {
      openOverlay('Edit entry', async (b, a) => { b.append(await entryForm({ entry: e, onSaved: () => { a.close(); draw(); onChange && onChange(); } })); });
    }
    await draw();
  });
}

/* ---------------- Markdown export ---------------- */
export async function entriesToMarkdown(entries) {
  const out = ['# Journal export', '', `_Exported ${new Date().toLocaleString()}_`, ''];
  const checkins = await db.all('checkins');
  for (const e of [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    out.push(`## ${e.title || 'Untitled'}`, `${fmtLong(e.createdAt)}, ${fmtTime(e.createdAt)} · Mood: ${MOODS[e.mood - 1].label} (${e.mood}/5)${e.favorite ? ' · ★ Favorite' : ''}`);
    if (e.tags.length) out.push('', 'Tags: ' + e.tags.map(t => '#' + t).join(' '));
    if (e.photos.length) out.push('', `(${e.photos.length} photo${e.photos.length > 1 ? 's' : ''} not included in Markdown)`);
    out.push('', e.text, '');
    if (e.dream) { out.push('**Dreams & sleep**' + (dreamMeta(e.dream) ? ' (' + dreamMeta(e.dream) + ')' : ''), ''); if (e.dream.text) out.push(e.dream.text, ''); }
    const cks = checkins.filter(c => c.dateKey === e.dateKey);
    if (cks.length && db.anxietyOn()) { out.push('Anxiety check-ins that day:'); cks.forEach(c => out.push(`- ${fmtTime(c.timestamp)}: level ${c.level}/10${c.levelAfter != null ? ` → ${c.levelAfter}` : ''}${c.situation ? ' — ' + c.situation : ''}`)); out.push(''); }
    out.push('---', '');
  }
  return out.join('\n');
}
