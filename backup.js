// backup.js — JSON export/import (merge, no duplicates), Markdown range export, reminder banner.
import { h, toast, saveFile, dateKey, addDays, fromKey } from './util.js';
import * as db from './db.js';
import { entriesToMarkdown } from './entry.js';
import { migrateFactor } from './anxiety.js';
import { exportBackupPDF } from './report.js';

const DAY = 864e5, REMIND_DAYS = 14;
const blobToDataUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
function dataUrlToBlob(u) { const [head, b64] = u.split(','); const mime = head.match(/:(.*?);/)[1]; const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }); }

/** Everything that gets backed up (PIN hash intentionally NOT included). */
export async function collectData() {
  const photos = [];
  for (const p of await db.all('photos')) photos.push({ id: p.id, blob: await blobToDataUrl(p.blob), thumb: p.thumb ? await blobToDataUrl(p.thumb) : null });
  const settings = (await db.all('settings')).filter(s => !['lastExport', 'firstRun', 'seeded', 'bannerSnooze', 'remindDismissed', 'checkin', 'logTodayInstead', 'reviewSeen', 'aboutV1'].includes(s.key));
  return { app: 'journal', format: 2,   // 2: entries, check-ins and factors carry writtenAt and aboutDate
    exportedAt: new Date().toISOString(),
    entries: await db.all('entries'), photos, checkins: await db.all('checkins'), factors: await db.all('factors'),
    templates: await db.all('templates'), savedSearches: await db.all('savedSearches'), anxietyNotes: await db.all('anxietyNotes'), settings,
    appearance: JSON.parse(localStorage.getItem('journal.appearance') || '{}') };
}
/** Raw JSON backup (the PDF backup in report.js is the readable one). */
export async function exportJSON() {
  await saveFile(`journal-backup-${dateKey()}.json`, JSON.stringify(await collectData()), 'application/json');
  await db.setSetting('lastExport', new Date().toISOString());
  toast('Backup exported ✓');
}

/** Merge a backup file into the local DB. Existing records are kept unless the import copy is newer. */
export async function importJSON(file) {
  let d;
  try {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {   // PDF backups carry a hidden JSON copy
      const t = new TextDecoder('latin1').decode(await file.arrayBuffer()), B = '%JOURNAL-DATA-BEGIN\n', a = t.indexOf(B), z = t.lastIndexOf('\n%JOURNAL-DATA-END');
      if (a < 0 || z < 0) { toast('This PDF has no restorable Journal data'); return; }
      d = JSON.parse(t.slice(a + B.length, z));
    } else d = JSON.parse(await file.text());
  } catch (e) { toast('Could not read that file'); return; }
  if (d.app !== 'journal') { toast('Not a Journal backup'); return; }
  // aboutDate wins if a file was edited by hand; older backups only have dateKey
  for (const s of ['entries', 'checkins', 'factors']) for (const r of d[s] || []) if (/^\d{4}-\d\d-\d\d$/.test(r.aboutDate || '')) r.dateKey = r.aboutDate;
  const stat = { entries: 0, skipped: 0 };
  const have = new Map((await db.all('entries')).map(e => [e.id, e]));
  const sig = new Set([...have.values()].map(e => e.createdAt + '|' + e.text));
  const newEntries = [];
  for (const e of d.entries || []) {
    const cur = have.get(e.id);
    if (cur) { if ((e.updatedAt || '') > (cur.updatedAt || '')) newEntries.push(e); else stat.skipped++; continue; }
    if (sig.has(e.createdAt + '|' + e.text)) { stat.skipped++; continue; }   // same content under a different id
    newEntries.push(e); stat.entries++;
  }
  await db.putMany('entries', newEntries);
  const havePhotos = new Set((await db.all('photos')).map(p => p.id));
  await db.putMany('photos', (d.photos || []).filter(p => !havePhotos.has(p.id)).map(p => ({ id: p.id, blob: dataUrlToBlob(p.blob), thumb: p.thumb ? dataUrlToBlob(p.thumb) : null })));
  const mergeBy = async (store, key, list, newer) => {
    const cur = new Map((await db.all(store)).map(x => [x[key], x]));
    await db.putMany(store, (list || []).filter(x => { const c = cur.get(x[key]); return !c || (newer && (x.updatedAt || '') > (c.updatedAt || '')); }));
  };
  await mergeBy('checkins', 'id', d.checkins, true); await mergeBy('factors', 'dateKey', (d.factors || []).map(migrateFactor), true);
  await mergeBy('templates', 'id', d.templates); await mergeBy('savedSearches', 'id', d.savedSearches);
  // notes: union of list items
  const mine = (await db.get('anxietyNotes', 'main')), theirs = (d.anxietyNotes || []).find(n => n.id === 'main');
  if (theirs) {
    if (!mine) await db.put('anxietyNotes', theirs);
    else { for (const k of ['symptoms', 'questions', 'meds', 'helps', 'doesnt']) mine[k] = [...new Set([...(mine[k] || []), ...(theirs[k] || [])])]; mine.context = mine.context || theirs.context; mine.startDate = mine.startDate || theirs.startDate; await db.put('anxietyNotes', mine); }
  }
  // settings: fill in only keys that are not set locally
  for (const s of d.settings || []) if (db.setting(s.key, undefined) === undefined) await db.setSetting(s.key, s.value);
  if (d.appearance && !localStorage.getItem('journal.appearance')) { localStorage.setItem('journal.appearance', JSON.stringify(d.appearance)); }
  toast(`Imported ${stat.entries} new entries (${stat.skipped} duplicates skipped)`);
}

/** Markdown export for a date range. */
export async function exportRangeMarkdown(from, to) {
  const es = (await db.all('entries')).filter(e => e.dateKey >= from && e.dateKey <= to);
  const fs = (await db.all('factors')).filter(f => f.dateKey >= from && f.dateKey <= to);
  if (!es.length && !fs.length) { toast('Nothing logged in that range'); return; }
  await saveFile(`journal-${from}_to_${to}.md`, await entriesToMarkdown(es, fs), 'text/markdown');
}

/** Banner shown on New/Timeline when 14+ days since last export. */
export async function backupBanner() {
  const entries = await db.all('entries'); if (!entries.length) return null;
  const last = db.setting('lastExport', null), first = db.setting('firstRun', new Date().toISOString());
  const since = Date.now() - new Date(last || first).getTime();
  const snooze = db.setting('bannerSnooze', 0);
  if (since < REMIND_DAYS * DAY || Date.now() < snooze) return null;
  const b = h('div', { class: 'banner', role: 'status' }, h('span', {}, last ? `It’s been ${Math.floor(since / DAY)} days since your last backup.` : 'You haven’t exported a backup yet.'),
    h('button', { class: 'btn', onclick: async () => { await exportBackupPDF(); b.remove(); } }, 'Back up now'),
    h('button', { class: 'btn ghost', 'aria-label': 'Dismiss for a day', onclick: async () => { await db.setSetting('bannerSnooze', Date.now() + DAY); b.remove(); } }, '✕'));
  return b;
}
