// util.js — small helpers shared by all modules: DOM builder, dates, overlays, toasts.
export const VERSION = '1.10.0';

/** Tiny hyperscript helper: h('div',{class:'x',onclick:fn},child,...) */
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'value') e.value = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
export const $ = (s, r = document) => r.querySelector(s);
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const p2 = n => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) => { d = new Date(d); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const toLocalInput = d => { d = new Date(d); return `${dateKey(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const fmtDay = d => new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export const fmtLong = d => new Date(d).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
export const fmtTime = d => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const monthLabel = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };
export const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
export const round1 = n => Math.round(n * 10) / 10;
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const clear = el => { while (el.firstChild) el.firstChild.remove(); return el; };

/** Mood scale 1..5 (rough..great). */
export const MOODS = [
  { v: 1, label: 'Rough', emoji: '😣', color: '#d64545' },
  { v: 2, label: 'Low',   emoji: '🙁', color: '#e08a3c' },
  { v: 3, label: 'Okay',  emoji: '😐', color: '#d4b73a' },
  { v: 4, label: 'Good',  emoji: '🙂', color: '#6fb35a' },
  { v: 5, label: 'Great', emoji: '😄', color: '#2fa3a0' }
];
export const moodColor = v => MOODS[Math.max(0, Math.min(4, Math.round(v) - 1))].color;

/** Mood glyph following the "Mood display" setting (emoji | dots | icons). */
export function moodEl(v, withLabel = true) {
  const m = MOODS[v - 1]; if (!m) return h('span');
  const mode = document.documentElement.getAttribute('data-mood') || 'emoji';
  let g;
  if (mode === 'dots') g = h('span', { class: 'mood-dot', style: { background: m.color }, 'aria-hidden': 'true' });
  else if (mode === 'icons') {
    const mouth = ['M8 17 Q12 11 16 17', 'M8 16 Q12 13 16 16', 'M8 15 H16', 'M8 14 Q12 18 16 14', 'M7 13 Q12 21 17 13'][v - 1];
    g = h('span', { class: 'mood-icon', 'aria-hidden': 'true', html:
      `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><circle cx="9" cy="9.5" r=".6" fill="currentColor"/><circle cx="15" cy="9.5" r=".6" fill="currentColor"/><path d="${mouth}"/></svg>` });
  } else g = h('span', { class: 'mood-emoji', 'aria-hidden': 'true' }, m.emoji);
  return h('span', { class: 'mood', title: m.label }, g, withLabel ? h('span', { class: 'mood-label' }, m.label) : h('span', { class: 'sr' }, m.label));
}

/** Brief confirmation message. */
export function toast(msg) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), 1800);
  setTimeout(() => t.remove(), 2300);
}

/** Full-screen page that slides over the app. build(body, api) fills it. */
export function openOverlay(title, build, opts = {}) {
  const body = h('div', { class: 'ov-body' });
  const actions = h('div', { class: 'ov-actions' });
  const plain = Array.isArray(title) ? title.join(' ') : title;
  const titleEl = h('h2', {}, Array.isArray(title) ? title.map((t, i) => h('span', { class: i ? 'sub-title' : '' }, t)) : title);
  const ov = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': plain },
    h('header', { class: 'ov-head' }, h('button', { class: 'btn ghost', onclick: () => api.close() }, '‹ Back'), titleEl, actions), body);
  const api = {
    el: ov, body, actions,
    setTitle: t => { titleEl.textContent = t; },
    close: () => { if (!ov.isConnected) return; ov.remove(); opts.onClose && opts.onClose(); }
  };
  document.body.append(ov);
  requestAnimationFrame(() => ov.classList.add('in'));
  build(body, api);
  return api;
}

/** Promise-based confirmation modal (replaces window.confirm). */
export function confirmBox(message, okLabel = 'Delete', danger = true) {
  return new Promise(res => {
    const done = v => { m.remove(); res(v); };
    const m = h('div', { class: 'modal-wrap', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': message },
      h('div', { class: 'modal card' }, h('p', {}, message),
        h('div', { class: 'row end' },
          h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'),
          h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => done(true) }, okLabel))));
    document.body.append(m); m.querySelector('.btn').focus();
  });
}

/** Save/share a text or Blob file (iOS: share sheet when available, else download). */
export async function saveFile(name, content, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const file = new File([blob], name, { type: mime });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
  } catch (e) { if (e.name === 'AbortError') return false; }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

/** Wrap matched terms in <mark>. Returns a DocumentFragment. */
export function highlight(text, terms) {
  const frag = document.createDocumentFragment();
  terms = (terms || []).filter(Boolean);
  if (!terms.length || !text) { frag.append(text || ''); return frag; }
  const re = new RegExp('(' + terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'ig');
  text.split(re).forEach((part, i) => frag.append(i % 2 ? h('mark', {}, part) : part));
  return frag;
}

/** Modal with a fresh-tap button so the iOS share sheet is allowed (generation may take a few seconds). */
export function deliverFile(name, blob, mime = 'application/pdf', note = '') {
  const wrap = h('div', { class: 'modal-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'File ready' });
  const file = new File([blob], name, { type: mime });
  const share = async () => {
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 15000);
  };
  let viewUrl = null;
  const view = () => {
    if (!viewUrl) viewUrl = URL.createObjectURL(blob);
    if (mime !== 'application/pdf') { share(); return; }
    const w = window.open(viewUrl, '_blank');
    if (w) return;
    const frame = h('div', { class: 'pdf-view' }, h('div', { class: 'pdf-bar' }, h('strong', {}, name), h('button', { class: 'btn', onclick: () => frame.remove() }, 'Close')), h('iframe', { src: viewUrl, title: name }));
    document.body.append(frame);
  };
  wrap.append(h('div', { class: 'modal card' }, h('h3', {}, 'Your PDF is ready'), h('p', {}, name), h('p', { class: 'muted small' }, `${(blob.size / 1048576).toFixed(1)} MB. ${note}`),
    h('button', { class: 'btn primary big block', onclick: view }, 'View PDF'),
    h('button', { class: 'btn big block', onclick: share }, 'Save or share…'), h('button', { class: 'btn block ghost', onclick: () => { wrap.remove(); if (viewUrl) setTimeout(() => URL.revokeObjectURL(viewUrl), 60000); } }, 'Done')));
  document.body.append(wrap);
}
