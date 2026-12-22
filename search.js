// search.js — search, filters, date-aware queries, sort, highlights, saved searches.
import { h, clear, uid, MOODS, moodEl, toast, confirmBox, dateKey, fromKey, debounce, highlight } from './util.js';
import * as db from './db.js';
import { entryCard, anxietyByDay, openEntryDetail, allTags } from './entry.js';
import { openDay } from './day.js';
import { aboutText } from './about.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthIdx = s => { s = s.toLowerCase().replace('.', ''); const i = MONTHS.findIndex(m => m === s || (s.length >= 3 && m.startsWith(s) && s.length <= 4 && (s === 'sept' || s.length === 3))); return i; };

/** Recognise "2026-11-27", "2026-11", "Nov 27", "27 Nov", "November", "November 2026". */
export function parseDateQuery(q) {
  q = q.trim(); let m;
  if ((m = q.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return { day: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` };
  if ((m = q.match(/^(\d{4})-(\d{1,2})$/))) return { month: +m[2] - 1, year: +m[1] };
  if ((m = q.match(/^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/i)) && monthIdx(m[1]) >= 0) return { month: monthIdx(m[1]), d: +m[2], year: m[3] ? +m[3] : null };
  if ((m = q.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?(?:,?\s+(\d{4}))?$/i)) && monthIdx(m[2]) >= 0) return { month: monthIdx(m[2]), d: +m[1], year: m[3] ? +m[3] : null };
  if ((m = q.match(/^([a-z]+)\.?(?:,?\s+(\d{4}))?$/i)) && monthIdx(m[1]) >= 0) return { month: monthIdx(m[1]), year: m[2] ? +m[2] : null };
  return null;
}
function dateMatch(p, e) {
  if (!p) return false;
  if (p.day) return e.dateKey === p.day;
  const d = fromKey(e.dateKey);
  return d.getMonth() === p.month && (p.d == null || d.getDate() === p.d) && (p.year == null || d.getFullYear() === p.year);
}

const emptyState = () => ({ q: '', moods: [], tags: [], fav: false, photo: false, anx: false, from: '', to: '', sort: 'newest' });
let state = emptyState();

export async function renderSearch(root) {
  clear(root);
  const entries = await db.all('entries'), anx = await anxietyByDay(), tags = await allTags();
  const checkDays = new Set((await db.all('checkins')).map(c => c.dateKey));
  const dreams = (await db.all('factors')).filter(f => f.night?.text);
  const saved = await db.all('savedSearches');
  const results = h('div', { 'aria-live': 'polite' }), count = h('p', { class: 'muted' });
  const filters = h('div', { class: 'filters' });

  const q = h('input', { id: 's-q', type: 'search', placeholder: 'Search text, titles, tags, or dates…', value: state.q, enterkeyhint: 'search', 'aria-label': 'Search',
    oninput: debounce(e => { state.q = e.target.value; run(); }, 150) });

  function drawFilters() {
    clear(filters);
    const toggle = (label, key) => h('button', { class: 'chip' + (state[key] ? ' on' : ''), 'aria-pressed': String(state[key]), onclick: () => { state[key] = !state[key]; drawFilters(); run(); } }, label);
    filters.append(
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Mood filter' }, MOODS.map(m => h('button', { class: 'chip' + (state.moods.includes(m.v) ? ' on' : ''), 'aria-pressed': String(state.moods.includes(m.v)), onclick: () => { state.moods = state.moods.includes(m.v) ? state.moods.filter(x => x !== m.v) : [...state.moods, m.v]; drawFilters(); run(); } }, moodEl(m.v, true)))),
      tags.length ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Tag filter' }, tags.slice(0, 30).map(t => h('button', { class: 'chip' + (state.tags.includes(t) ? ' on' : ''), 'aria-pressed': String(state.tags.includes(t)), onclick: () => { state.tags = state.tags.includes(t) ? state.tags.filter(x => x !== t) : [...state.tags, t]; drawFilters(); run(); } }, '#' + t))) : null,
      h('div', { class: 'chips' }, toggle('★ Favorites', 'fav'), toggle('📷 Has photo', 'photo'), db.anxietyOn() ? toggle('Has anxiety check-in', 'anx') : null),
      h('div', { class: 'row gap wrap' },
        h('div', { class: 'field grow' }, h('label', { for: 's-from' }, 'From'), h('input', { id: 's-from', type: 'date', value: state.from, onchange: e => { state.from = e.target.value; run(); } })),
        h('div', { class: 'field grow' }, h('label', { for: 's-to' }, 'To'), h('input', { id: 's-to', type: 'date', value: state.to, onchange: e => { state.to = e.target.value; run(); } })),
        h('div', { class: 'field grow' }, h('label', { for: 's-sort' }, 'Sort'), h('select', { id: 's-sort', onchange: e => { state.sort = e.target.value; run(); } },
          [['newest', 'Newest'], ['oldest', 'Oldest'], ['mood', 'Mood (best first)']].map(([v, l]) => h('option', { value: v, selected: state.sort === v }, l))))),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn', onclick: saveSearch }, 'Save this search'),
        h('button', { class: 'btn ghost', onclick: () => { state = emptyState(); renderSearch(root); } }, 'Clear all')));
  }
  function drawSaved() {
    savedBox.innerHTML = '';
    if (!saved.length) return;
    savedBox.append(h('h3', {}, 'Saved searches'), h('div', { class: 'chips' }, saved.map(s => h('span', { class: 'chip-group' },
      h('button', { class: 'chip', onclick: () => { state = { ...emptyState(), ...s.state }; renderSearch(root); } }, s.name),
      h('button', { class: 'chip x', 'aria-label': 'Delete saved search ' + s.name, onclick: async () => { if (await confirmBox(`Delete saved search “${s.name}”?`)) { await db.del('savedSearches', s.id); renderSearch(root); } } }, '✕')))));
  }
  async function saveSearch() {
    const wrap = h('div', { class: 'modal-wrap' }); const inp = h('input', { type: 'text', id: 'ss-name', placeholder: 'Name this search', 'aria-label': 'Saved search name' });
    const close = () => wrap.remove();
    wrap.append(h('div', { class: 'modal card' }, h('h3', {}, 'Save search'), inp, h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: close }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: async () => { const name = inp.value.trim(); if (!name) return; await db.put('savedSearches', { id: uid(), name, state: JSON.parse(JSON.stringify(state)) }); close(); toast('Search saved'); renderSearch(root); } }, 'Save'))));
    document.body.append(wrap); inp.focus();
  }

  function run() {
    const raw = state.q.trim(), p = raw ? parseDateQuery(raw) : null;
    const terms = raw && !p ? raw.toLowerCase().split(/\s+/).filter(Boolean) : [];
    let list = entries.filter(e => {
      if (raw) {
        const hay = (e.title + ' ' + e.text + ' ' + (e.tags || []).join(' ') + ' ' + ((e.dream && e.dream.text) || '')).toLowerCase();
        const textOk = terms.length ? terms.every(t => hay.includes(t)) : hay.includes(raw.toLowerCase());
        if (!(textOk || dateMatch(p, e))) return false;
      }
      if (state.moods.length && !state.moods.includes(e.mood)) return false;
      if (state.tags.length && !state.tags.every(t => (e.tags || []).includes(t))) return false;
      if (state.fav && !e.favorite) return false;
      if (state.photo && !(e.photos || []).length) return false;
      if (state.anx && !checkDays.has(e.dateKey)) return false;
      if (state.from && e.dateKey < state.from) return false;
      if (state.to && e.dateKey > state.to) return false;
      return true;
    });
    const by = { newest: (a, b) => b.createdAt.localeCompare(a.createdAt), oldest: (a, b) => a.createdAt.localeCompare(b.createdAt), mood: (a, b) => (b.mood || 0) - (a.mood || 0) || b.createdAt.localeCompare(a.createdAt) };
    list.sort(by[state.sort]);
    clear(results);
    const hl = terms.length ? terms : (raw && !p ? [raw] : []);
    count.textContent = `${list.length} ${list.length === 1 ? 'entry' : 'entries'}${p ? ' (date match included)' : ''}`;
    list.slice(0, 100).forEach(e => results.append(entryCard(e, { anx, hl, onOpen: x => openEntryDetail(x.id, () => renderSearch(root)) })));
    if (hl.length) dreams.filter(f => hl.every(t => f.night.text.toLowerCase().includes(t.toLowerCase())) && (!state.from || f.dateKey >= state.from) && (!state.to || f.dateKey <= state.to)).slice(0, 20)
      .forEach(f => results.append(h('button', { class: 'card', onclick: () => openDay(f.dateKey, () => renderSearch(root)) }, h('strong', {}, '🌙 Dream note, ' + aboutText(f.dateKey)), h('p', { class: 'preview' }, highlight(f.night.text, hl)))));
    if (list.length > 100) results.append(h('p', { class: 'muted' }, 'Showing first 100 — refine your search.'));
  }
  const savedBox = h('div', { class: 'card' });
  root.append(h('h1', { class: 'view-title' }, 'Search'), h('div', { class: 'field' }, h('label', { for: 's-q', class: 'sr' }, 'Search'), q),
    h('details', { class: 'card', open: state.moods.length || state.tags.length || state.fav || state.photo || state.anx || state.from || state.to ? true : null }, h('summary', {}, 'Filters & sort'), filters),
    savedBox, count, results);
  drawFilters(); drawSaved(); if (!saved.length) savedBox.remove(); run();
  if (!matchMedia('(pointer: coarse)').matches) q.focus();
}
