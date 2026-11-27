// theme.js — module glue around window.JTheme (defined in theme-boot.js, which runs before first paint).
import * as db from './db.js';
const T = window.JTheme;
export const currentAppearance = () => T.load();
export const applyAppearance = a => T.apply(a);
/** Persist: localStorage mirror (for pre-paint) + IndexedDB (canonical). */
export function saveAppearance(a) { T.save(a); db.setSetting('appearance', a); }
export function resetAppearance() { saveAppearance({ ...T.DEFAULTS }); T.apply({ ...T.DEFAULTS }); }
/** Re-apply when OS dark mode flips (for Auto mode). */
export function watchSystem() { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => T.apply(T.load())); }
/** Sync the IndexedDB copy into the localStorage mirror at startup (e.g. after an import). */
export function syncFromDb() { const a = db.setting('appearance'); if (a && JSON.stringify(a) !== JSON.stringify(T.load())) { T.save(a); T.apply(a); } }
