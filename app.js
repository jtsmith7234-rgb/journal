// app.js — boot, tab routing, shortcuts, lock, service-worker update flow.
import * as db from './db.js';
import { h, clear, $, uid, dateKey, addDays, toast, confirmBox, VERSION } from './util.js';
import { syncFromDb, watchSystem } from './theme.js';
import { entryForm } from './entry.js';
import { openCheckin, openFactors, migrateFactors } from './anxiety.js';
import { renderTimeline } from './timeline.js';
import { renderSearch } from './search.js';
import { renderInsights } from './insights.js';
import { renderSettings } from './settings.js';
import { backupBanner } from './backup.js';
import { openQuickLog } from './quicklog.js';
import { autoStart, openMorning, openRecap, nextStep } from './checkin.js';
import { openNow, loadNowDraft } from './now.js';
import { openReview, reviewList } from './review.js';
import { addDates, hasDay, targetDay, yesterdayKey, possessive, shortDay } from './about.js';
import { initLock, whenUnlocked } from './lock.js';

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
  tabbar.insertBefore(h('button', { type: 'button', class: 'tab-now', 'aria-label': 'Note right now', onclick: () => openNow(route) }, h('span', { 'aria-hidden': 'true' }, '+')), tabbar.children[2]);
}

/** Factors card inside New Entry. Follows the day chosen under "Writing about". */
async function factorsCard(day) {
  const card = h('div', { class: 'card factors-card' });
  const draw = async () => {
    const logged = hasDay(await db.get('factors', day));
    clear(card); card.classList.toggle('done', logged);
    card.append(h('div', { class: 'fc-text' }, h('strong', {}, possessive(day, 'factors')),
        h('span', { class: 'muted small' }, logged ? `✓ Logged for ${shortDay(day)}. Tap to review or edit.` : 'Mood, stress, drinks, meals… about 20 seconds.')),
      h('button', { type: 'button', class: 'btn ' + (logged ? '' : 'primary'), onclick: () => openFactors(day, () => { draw(); drawTop(); }) }, logged ? 'Edit' : 'Select factors'));
  };
  await draw();
  return card;
}

/* ---------- notes at the top of the New tab ---------- */
const banner = (text, ...btns) => h('div', { class: 'banner missed', role: 'status' }, h('span', {}, text), btns);
const bbtn = (label, onclick, primary) => h('button', { type: 'button', class: 'btn' + (primary ? ' primary' : ''), onclick }, label);

/** What still needs logging. One message at a time: this morning, yesterday, then older days. */
async function loggingNote(all) {
  const today = dateKey(), y = yesterdayKey(), hour = new Date().getHours();
  if (hour >= MORNING && hour < 12 && await nextStep()) return banner('Morning Check-in: last night’s sleep and yesterday.', bbtn(db.setting('checkin')?.date === today ? 'Continue' : 'Start', () => openMorning(route), true));
  if (db.setting('remindMissed', true) === false) return null;
  if (await targetDay(all) === y) return banner('Yesterday isn’t logged yet. Log it now?', bbtn('Log it now', () => openRecap(y, route), true),
    bbtn('Log today instead', async () => { await db.setSetting('logTodayInstead', today); route(); }));
  if (db.setting('remindDismissed') === today || db.setting('logTodayInstead') === today) return null;
  const { entries, checkins, factors } = all;
  const logged = new Set([...entries, ...checkins, ...factors.filter(hasDay)].map(r => r.dateKey));
  const first = [...entries, ...checkins, ...factors].map(r => r.dateKey).sort()[0];   // never count days before the journal was used
  const missed = [2, 3, 4, 5, 6, 7].map(n => dateKey(addDays(new Date(), -n))).filter(k => first && k >= first && !logged.has(k));
  if (!missed.length) return null;
  return banner(missed.length === 1 ? 'You missed a day. Tap it to fill it in.' : `You missed ${missed.length} days this week. Tap one to fill it in.`,
    missed.map(k => bbtn(shortDay(k), () => openRecap(k, route), true)), bbtn('Not today', async () => { await db.setSetting('remindDismissed', today); drawTop(); }));
}
let topRun = 0;
async function drawTop() {
  const run = ++topRun, all = await db.loadAll(), out = [await loggingNote(all)], y = yesterdayKey();
  const hour = new Date().getHours(), morning = hour >= MORNING && hour < 12 && await nextStep();
  // a recap started in the check-in for a day this screen isn't showing
  const target = await targetDay(all);
  for (const d of await db.all('draft')) if (d.id.startsWith('recap:') && d.about !== target && !(morning && d.about === y) && (d.text || d.title)) out.push(banner(`Unfinished recap for ${shortDay(d.about)}.`, bbtn('Continue', () => openRecap(d.about, route, 3), true)));
  if (!out.some(Boolean) && !db.setting('reviewSeen') && (await reviewList()).some(i => i.why)) {
    const seen = () => db.setSetting('reviewSeen', true);
    out.push(banner('Some recent entries may be about the day before. Want to check them?', bbtn('Review dates', async () => { await seen(); openReview(route); }, true), bbtn('No thanks', async () => { await seen(); drawTop(); })));
  }
  const slot = $('#missed'); if (slot && run === topRun) { clear(slot); slot.append(...out.filter(Boolean)); }
}

let form = null;
async function renderNew(live) {
  const anx = db.anxietyOn(), box = h('div');
  box.append(h('div', { class: 'row between center-y' }, h('h1', { class: 'view-title' }, 'New entry'),
      anx ? h('button', { class: 'btn anx-btn', onclick: () => openCheckin() }, '💗 Anxiety check-in') : null),
    h('div', { id: 'missed' }),
    h('div', { class: 'home-acts' }, h('button', { class: 'btn primary', onclick: () => openQuickLog(route) }, '⚡ Quick Log'), h('button', { class: 'btn', onclick: () => openNow(route), 'aria-label': 'Now: note right now' }, '+ Now')));
  const b = await backupBanner(); if (b) box.append(b);
  const f = await entryForm({ isDraft: true, autofocus: true, onSaved: route, slot: factorsCard });
  if (!live()) return;
  form = f; box.append(f); clear(view); view.append(...box.childNodes);
  await drawTop();
}

const MORNING = 4;   // before 4 AM is still the night, not the morning
const routes = { new: renderNew, timeline: () => renderTimeline(view), search: () => renderSearch(view), insights: () => renderInsights(view), settings: () => renderSettings(view, ctx) };
let run = 0, shownDay = dateKey();
async function route() {
  const me = ++run, k = (location.hash.replace('#/', '') || 'new'); current = routes[k] ? k : 'new'; shownDay = dateKey();
  if (form) { const f = form; form = null; await f.flushDraft(); if (me !== run) return; }
  drawTabs(); view.scrollTo(0, 0); await routes[current](() => me === run);
}
const go = k => { if (location.hash === '#/' + k) route(); else location.hash = '#/' + k; };

/** Manifest shortcuts open ./?action=quicklog|checkin|now|new|anxiety|search */
function handleShortcut() {
  const a = new URLSearchParams(location.search).get('action'); if (!a) return false;
  history.replaceState(null, '', location.pathname + location.hash);
  if (a === 'quicklog') { go('new'); setTimeout(() => openQuickLog(route), 150); }
  else if (a === 'checkin') { go('new'); setTimeout(() => openMorning(route), 150); }
  else if (a === 'now') { go('new'); setTimeout(() => openNow(route), 150); }
  else if (a === 'search') go('search');
  else if (a === 'anxiety') { go('new'); if (db.anxietyOn()) setTimeout(() => openCheckin(), 150); }
  else go('new');
  return true;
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
  await db.open(); await db.loadSettings(); await seed(); await migrateFactors(); await addDates(); await loadNowDraft(); syncFromDb(); watchSystem();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  await initLock(resetAll);
  addEventListener('hashchange', route);
  await route(); const viaShortcut = handleShortcut(); initSW();
  // the home-screen app resumes without reloading, so re-check when it comes back
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    await db.get('lock', 'pin'); await new Promise(r => setTimeout(r, 60)); await whenUnlocked();
    if (shownDay !== dateKey()) {   // left open overnight: labels like "Yesterday" moved on
      const stale = $('.ql'); if (stale) await stale.shut(); await route();
    } else if ($('#missed')) drawTop();
    autoStart(route);
  });
  document.documentElement.classList.add('ready');
  if (!viaShortcut) { await whenUnlocked(); autoStart(route); }
}
boot().catch(e => { document.body.append(h('pre', { class: 'card' }, 'Startup error: ' + e.message)); });
