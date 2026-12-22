// app.js — boot, tab routing, shortcuts, lock, service-worker update flow.
import * as db from './db.js';
import { h, clear, $, uid, dateKey, addDays, fromKey, toast, confirmBox, VERSION } from './util.js';
import { syncFromDb, watchSystem } from './theme.js';
import { entryForm } from './entry.js';
import { openCheckin, openFactors, migrateFactors, migrateFactor } from './anxiety.js';
import { renderTimeline } from './timeline.js';
import { renderSearch } from './search.js';
import { renderInsights } from './insights.js';
import { renderSettings } from './settings.js';
import { backupBanner } from './backup.js';
import { openQuickLog, hasDay } from './quicklog.js';
import { initLock } from './lock.js';

const ic = d => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TABS = [
  ['new', 'New', ic('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>')],
  ['timeline', 'Timeline', ic('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>')],
  ['search', 'Search', ic('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>')],
  ['insights', 'Insights', ic('<path d="M5 20V11M12 20V4M19 20v-6"/>')],
  ['settings', 'Settings', ic('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>')]
];
const DEFAULT_TEMPLATES = [
  ['Gratitude', 'Three things I’m grateful for today:\n1. \n2. \n3. \n\nWhy they matter:\n'],
  ['Wins / Struggles', 'Wins today:\n- \n\nStruggles today:\n- \n\nWhat I learned:\n'],
  ['Tomorrow’s plan', 'Top 3 priorities for tomorrow:\n1. \n2. \n3. \n\nOne thing I’ll do to look after myself:\n'],
  ['Worry time', 'Worry time (set a 10–15 minute timer, then stop).\n\nWhat’s worrying me:\n- \n\nFor each one, is it in my control? What is one possible next step?\n- Worry → next step:\n- Worry → next step:\n\nWhat I will let go of until tomorrow:\n']
];
const view = $('#view'), tabbar = $('#tabbar');
let current = null;

async function seed() {
  if (db.setting('seeded')) return;
  for (const [i, [name, body]] of DEFAULT_TEMPLATES.entries()) await db.put('templates', { id: uid(), name, body, order: i });
  await db.setSetting('seeded', true);
  if (!db.setting('firstRun')) await db.setSetting('firstRun', new Date().toISOString());
}

function drawTabs() {
  clear(tabbar);
  TABS.forEach(([k, label, icon]) => tabbar.append(h('a', { href: '#/' + k, class: 'tab', 'aria-current': current === k ? 'page' : null }, h('span', { class: 'tab-ic', 'aria-hidden': 'true', html: icon }), h('span', {}, label))));
}

/** Prominent "Today's factors" card shown between the date and the narrative. */
async function factorsCard() {
  const card = h('div', { class: 'card factors-card' });
  const draw = async () => {
    const f = await db.get('factors', dateKey());
    const logged = !!f && Object.entries(f).some(([k, v]) => !['dateKey', 'updatedAt', 'demo', 'custom'].includes(k) && v != null);
    clear(card);
    card.classList.toggle('done', logged);
    card.append(h('div', { class: 'fc-text' }, h('strong', {}, 'Today’s factors'),
        h('span', { class: 'muted small' }, logged ? '✓ Logged today. Tap to review or edit.' : 'Sleep, caffeine, stress, meals… takes 20 seconds.')),
      h('button', { type: 'button', class: 'btn ' + (logged ? '' : 'primary'), onclick: () => openFactors(dateKey(), draw) }, logged ? 'Edit' : 'Select factors'));
  };
  await draw();
  return card;
}

/** Gentle, dismissible note listing days in the past week with nothing logged at all. */
async function missedDayNote(slot) {
  const today = dateKey();
  if (db.setting('remindMissed', true) === false || db.setting('remindDismissed') === today) return clear(slot);
  const { entries, checkins, factors } = await db.loadAll();
  // sleep alone doesn't fill in a day: it's logged the morning of, the rest the next morning
  const logged = new Set([...entries, ...checkins, ...factors.filter(x => hasDay(migrateFactor(x)) || x.mood)].map(r => r.dateKey));
  // never count days from before the journal was first used
  const first = [...entries, ...checkins, ...factors].map(r => r.dateKey).sort()[0];
  // before noon, yesterday isn't "missed" yet
  const from = new Date().getHours() < 12 ? 2 : 1;
  const missed = [1, 2, 3, 4, 5, 6, 7].filter(n => n >= from).map(n => [n, dateKey(addDays(new Date(), -n))]).filter(([, k]) => first && k >= first && !logged.has(k));
  clear(slot);
  if (!missed.length) return;
  const name = ([n, k]) => n === 1 ? 'Yesterday' : fromKey(k).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  slot.append(h('div', { class: 'banner missed', role: 'status' },
    h('span', {}, missed.length === 1 ? 'You missed a day. Tap it to fill it in.' : `You missed ${missed.length} days this week. Tap one to fill it in.`),
    missed.map(m => h('button', { type: 'button', class: 'btn primary', onclick: () => openQuickLog(route, m[1]) }, name(m))),
    h('button', { type: 'button', class: 'btn', onclick: async () => { await db.setSetting('remindDismissed', today); clear(slot); } }, 'Not today')));
}

async function renderNew() {
  clear(view);
  const anx = db.anxietyOn();
  view.append(h('div', { class: 'row between center-y' }, h('h1', { class: 'view-title' }, 'New entry'),
    anx ? h('button', { class: 'btn anx-btn', onclick: () => openCheckin() }, '💗 Anxiety check-in') : null));
  const missed = h('div', { id: 'missed' }); await missedDayNote(missed); view.append(missed);
  view.append(h('button', { class: 'btn primary block ql-open', onclick: () => openQuickLog(route) }, '⚡ Quick Log'));
  const banner = await backupBanner(); if (banner) view.append(banner);
  view.append(await entryForm({ isDraft: true, autofocus: true, onSaved: () => {}, slot: anx ? await factorsCard() : null }));
}

const routes = { new: renderNew, timeline: () => renderTimeline(view), search: () => renderSearch(view), insights: () => renderInsights(view), settings: () => renderSettings(view, ctx) };
async function route() {
  const k = (location.hash.replace('#/', '') || 'new'); current = routes[k] ? k : 'new';
  drawTabs(); view.scrollTo(0, 0); await routes[current]();
}
const go = k => { if (location.hash === '#/' + k) route(); else location.hash = '#/' + k; };

/** Manifest shortcuts open ./?action=quicklog|new|anxiety|search */
function handleShortcut() {
  const a = new URLSearchParams(location.search).get('action'); if (!a) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if (a === 'quicklog') { go('new'); setTimeout(() => openQuickLog(route), 150); }
  else if (a === 'search') go('search');
  else if (a === 'anxiety') { go('new'); if (db.anxietyOn()) setTimeout(() => openCheckin(), 150); }
  else go('new');
}

/* ---- service worker + update flow ---- */
let reg = null;
function showUpdate(worker) {
  if ($('#update-bar')) return;
  document.body.append(h('div', { id: 'update-bar', class: 'update-bar', role: 'alert' }, h('span', {}, 'New version available.'),
    h('button', { class: 'btn primary', onclick: () => worker.postMessage('SKIP_WAITING') }, 'Refresh')));
}
async function initSW() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  try { reg = await navigator.serviceWorker.register('./sw.js'); } catch (e) { return; }
  if (!reg) return;
  if (reg.waiting && hadController) showUpdate(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w); }); });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
}

async function resetAll() {
  if (!(await confirmBox('Erase ALL journal data on this device (entries, photos, settings, PIN)? Export a backup first. This cannot be undone.', 'Erase everything'))) return;
  await db.destroy(); localStorage.clear();
  if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
  location.replace(location.pathname);
}
const ctx = {
  refreshChrome: () => drawTabs(), resetAll,
  checkUpdate: async () => { if (!reg) return toast('Updates unavailable offline'); try { await reg.update(); toast(reg.waiting ? 'Update ready' : 'You’re on the latest version (' + VERSION + ')'); } catch (e) { toast('Could not check (offline?)'); } }
};

async function boot() {
  await db.open(); await db.loadSettings(); await seed(); await migrateFactors(); syncFromDb(); watchSystem();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  await initLock(resetAll);
  addEventListener('hashchange', route);
  await route(); handleShortcut(); initSW();
  // the home-screen app resumes without reloading, so re-check when it comes back
  document.addEventListener('visibilitychange', () => { const slot = $('#missed'); if (document.visibilityState === 'visible' && slot) missedDayNote(slot); });
  document.documentElement.classList.add('ready');
}
boot().catch(e => { document.body.append(h('pre', { class: 'card' }, 'Startup error: ' + e.message)); });
