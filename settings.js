// settings.js — Settings tab: appearance (live preview), templates, anxiety module, lock, backup, demo, about.
import { h, clear, uid, moodEl, toast, confirmBox, openOverlay, dateKey, addDays, VERSION } from './util.js';
import * as db from './db.js';
import { exportJSON, importJSON, exportRangeMarkdown } from './backup.js';
import { exportBackupPDF, openMonthlyPicker } from './report.js';
import { openReview } from './review.js';
import { loadDemo, removeDemo, hasDemo } from './demo.js';
import { getLock, setPin, verifyPin, removePin, setTiming } from './lock.js';
import { applyAppearance, currentAppearance, saveAppearance, resetAppearance } from './theme.js';

export async function renderSettings(root, ctx) {
  clear(root);
  const sec = (t, ...k) => h('section', { class: 'card' }, h('h3', {}, t), ...k);
  const row = (label, sub, onclick) => h('button', { class: 'row-btn', onclick }, h('span', {}, h('strong', {}, label), sub ? h('div', { class: 'muted small' }, sub) : null), h('span', { 'aria-hidden': 'true' }, '›'));
  const lock = await getLock(), demo = await hasDemo();
  const anxOn = db.anxietyOn();
  const redraw = () => renderSettings(root, ctx);

  root.append(h('h1', { class: 'view-title' }, 'Settings'),
    sec('Look & feel', row('Appearance', 'Themes, accent, fonts, size, cards, mood display', () => openAppearance())),
    sec('Writing', row('Templates', 'Add and edit your own', () => openTemplates())),
    sec('Logging',
      h('label', { class: 'switch-row' }, h('span', {}, 'Morning Check-in opens by itself', h('div', { class: 'muted small' }, 'Before noon, until last night and yesterday are logged.')),
        h('input', { type: 'checkbox', role: 'switch', checked: db.setting('autoCheckin', true) ? true : null, onchange: e => db.setSetting('autoCheckin', e.target.checked) })),
      row('Review recent dates', 'Check that the last 14 days are filed under the right day', () => openReview())),
    sec('Reminder',
      h('label', { class: 'switch-row' }, h('span', {}, 'Remind me about missed days', h('div', { class: 'muted small' }, 'Shows a note on the New tab when yesterday or another day in the past week isn’t logged.')),
        h('input', { type: 'checkbox', role: 'switch', checked: db.setting('remindMissed', true) ? true : null, onchange: e => db.setSetting('remindMissed', e.target.checked) }))),
    sec('Anxiety & pattern tracking',
      h('label', { class: 'switch-row' }, h('span', {}, 'Enable anxiety module', h('div', { class: 'muted small' }, 'Check-ins, daily factors, insights and notes. Turning off hides it; data is kept.')),
        h('input', { type: 'checkbox', role: 'switch', checked: anxOn ? true : null, onchange: async e => { await db.setSetting('anxietyEnabled', e.target.checked); ctx.refreshChrome(); redraw(); } })),
      anxOn ? row('Custom daily factors', (db.setting('customFactors', []).length || 'None') + ' defined', () => openCustomFactors(redraw)) : null),
    sec('App lock',
      h('p', { class: 'muted small' }, lock ? 'PIN lock is on.' : 'Off. Add a 4–6 digit PIN to require it when opening the app.'),
      lock ? [h('div', { class: 'field' }, h('label', { for: 'lt' }, 'Require PIN'), h('select', { id: 'lt', onchange: async e => { await setTiming(+e.target.value); toast('Updated'); } },
          [[0, 'Immediately'], [1, 'After 1 minute'], [5, 'After 5 minutes']].map(([v, l]) => h('option', { value: v, selected: lock.timing === v }, l)))),
        h('button', { class: 'btn', onclick: () => pinSetup(redraw, true) }, 'Change PIN'),
        h('button', { class: 'btn danger', onclick: () => removeLock(redraw) }, 'Turn off lock')]
        : h('button', { class: 'btn primary', onclick: () => pinSetup(redraw, false) }, 'Set up PIN lock'),
      h('p', { class: 'muted small' }, 'Face ID / Touch ID is not offered: WebAuthn is unreliable in iPhone home-screen web apps, so this app uses a PIN only. Forgot your PIN? The only way back in is resetting app data, so export a backup first. The lock hides the app; it does not encrypt data stored on the device.')),
    sec('Backup & reports',
      h('p', { class: 'muted small' }, db.setting('lastExport') ? 'Last backup: ' + new Date(db.setting('lastExport')).toLocaleString() : 'No backup yet. A reminder appears every 14 days.'),
      h('button', { class: 'btn primary block', onclick: exportBackupPDF }, 'Back up now (readable PDF)'),
      h('p', { class: 'muted small' }, 'A PDF log of everything you wrote. It also holds a hidden full copy, so you can restore from it with Import.'),
      h('div', { class: 'row gap wrap' }, h('label', { class: 'btn', for: 'imp' }, 'Import backup (PDF or JSON)'), h('input', { id: 'imp', type: 'file', accept: 'application/pdf,.pdf,application/json,.json', class: 'sr-file', onchange: async e => { if (e.target.files[0]) { await importJSON(e.target.files[0]); e.target.value = ''; redraw(); } } }),
        h('button', { class: 'btn', onclick: exportJSON }, 'Export raw JSON')),
      row('Reports (PDF)', 'Monthly report or connections across 30 days to all time', openMonthlyPicker),
      row('Export entries to Markdown', 'Choose a date range', () => openRange())),
    sec('Demo data',
      h('p', { class: 'muted small' }, 'Fill the app with ~75 days of sample entries, check-ins and factors to try Insights. Demo items are labelled internally and removed without touching your real data.'),
      h('div', { class: 'row gap wrap' }, h('button', { class: 'btn', onclick: async () => { await loadDemo(); redraw(); } }, 'Load demo data'),
        demo ? h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Remove all demo data? Your own entries stay.', 'Remove demo data')) { await removeDemo(); toast('Demo data removed'); redraw(); } } }, 'Remove demo data') : null)),
    sec('Storage & about',
      h('p', { class: 'muted small', id: 'persist' }, 'Checking storage…'),
      h('p', {}, 'Version ', h('strong', {}, VERSION)), h('div', { class: 'row gap wrap' }, h('button', { class: 'btn', onclick: () => ctx.checkUpdate() }, 'Check for updates'),
      h('button', { class: 'btn danger', onclick: () => ctx.resetAll() }, 'Erase all app data')),
      h('p', { class: 'muted small' }, 'All data stays on this device in IndexedDB. No accounts, no servers, no trackers.')));
  if (navigator.storage?.persisted) navigator.storage.persisted().then(async p => { const el = root.querySelector('#persist'); if (!el) return; if (!p && navigator.storage.persist) p = await navigator.storage.persist(); el.textContent = p ? 'Persistent storage granted: the browser won’t evict your data under pressure.' : 'Persistent storage not granted. Export backups regularly.'; });
  else root.querySelector('#persist').textContent = 'Persistent storage API not supported here. Export backups regularly.';
}

/* ---- Appearance with live preview ---- */
function openAppearance() {
  openOverlay('Appearance', (body) => {
    const T = window.JTheme;
    const preview = h('div', { class: 'card preview-card' }, h('div', { class: 'ec-meta' }, h('span', {}, 'Today · 9:41 AM'), h('span', { class: 'badge' }, 'Preview')), h('h3', {}, 'A calm start to the day'), h('p', { class: 'preview' }, 'Cards, text size, spacing and accent update instantly as you choose.'), h('div', { class: 'tags' }, h('span', { class: 'tag' }, '#gratitude')), h('button', { class: 'btn primary' }, 'Accent button'));
    const set = patch => { const a = { ...currentAppearance(), ...patch }; saveAppearance(a); applyAppearance(a); draw(); };
    const area = h('div');
    const seg = (label, key, opts) => h('div', { class: 'field' }, h('span', { class: 'lbl' }, label), h('div', { class: 'seg wrap', role: 'radiogroup', 'aria-label': label }, opts.map(([v, l]) => h('button', { role: 'radio', 'aria-checked': String(currentAppearance()[key] === v), onclick: () => set({ [key]: v }) }, l))));
    function draw() {
      clear(area); const a = currentAppearance(), mode = T.resolveMode(a);
      area.append(
        h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Theme'), h('div', { class: 'tiles', role: 'radiogroup', 'aria-label': 'Theme' }, Object.entries(T.PRESETS).map(([k, p]) => { const pal = T.palette({ ...a, preset: k, accent: a.accent }, mode);
          return h('button', { class: 'tile', role: 'radio', 'aria-checked': String(a.preset === k), 'aria-label': p.name, onclick: () => set({ preset: k }), style: { background: pal.bg, color: pal.text, borderColor: a.preset === k ? 'var(--accent-text)' : pal.border } },
            h('span', { class: 'tile-card', style: { background: pal.card, borderColor: pal.border } }, h('i', { style: { background: pal.accent } }), h('b', { style: { background: pal.muted } })), h('span', {}, p.name)); }))),
        h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Accent color'), h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Accent color' },
          ['#2563eb', '#0d9488', '#16a34a', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#475569'].map(c => h('button', { class: 'swatch', role: 'radio', 'aria-checked': String(a.accent === c), 'aria-label': 'Accent ' + c, style: { background: c }, onclick: () => set({ accent: c }) })),
          h('label', { class: 'swatch custom', title: 'Custom color' }, h('span', { class: 'sr' }, 'Custom accent color'), h('input', { type: 'color', value: a.accent || T.PRESETS[a.preset].accent, oninput: e => set({ accent: e.target.value }) }), '+'),
          a.accent ? h('button', { class: 'btn ghost', onclick: () => set({ accent: null }) }, 'Theme default') : null)),
        seg('Mode', 'mode', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']]),
        seg('Font', 'font', [['system', 'System'], ['serif', 'Serif'], ['rounded', 'Rounded'], ['mono', 'Mono']]),
        seg('Text size', 'size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]),
        seg('Corners', 'corners', [['rounded', 'Rounded'], ['sharp', 'Sharp']]),
        seg('Spacing', 'spacing', [['comfortable', 'Comfortable'], ['compact', 'Compact']]),
        seg('Mood display', 'moodDisplay', [['emoji', 'Emoji'], ['dots', 'Colored dots'], ['icons', 'Icons']]),
        h('div', { class: 'row gap' }, [1, 2, 3, 4, 5].map(v => moodEl(v, true))),
        h('button', { class: 'btn danger block', onclick: () => { resetAppearance(); draw(); toast('Appearance reset'); } }, 'Reset to default'));
    }
    body.append(preview, area); draw();
  });
}

/* ---- Templates ---- */
function openTemplates() {
  openOverlay('Templates', (body, api) => {
    async function draw() {
      clear(body); const list = (await db.all('templates')).sort((a, b) => (a.order || 0) - (b.order || 0));
      body.append(h('button', { class: 'btn primary block', onclick: () => edit({ id: uid(), name: '', body: '', order: Date.now() }) }, '+ New template'));
      list.forEach(t => body.append(h('button', { class: 'card row-card', onclick: () => edit(t) }, h('div', {}, h('strong', {}, t.name), h('div', { class: 'muted small' }, t.body.split('\n')[0])))));
    }
    function edit(t) {
      openOverlay(t.name ? 'Edit template' : 'New template', (b, a) => {
        const name = h('input', { id: 't-name', type: 'text', value: t.name }), txt = h('textarea', { id: 't-body', rows: 12, value: t.body });
        b.append(h('div', { class: 'field' }, h('label', { for: 't-name' }, 'Name'), name), h('div', { class: 'field' }, h('label', { for: 't-body' }, 'Text'), txt),
          h('button', { class: 'btn primary block', onclick: async () => { if (!name.value.trim()) return toast('Give it a name'); await db.put('templates', { ...t, name: name.value.trim(), body: txt.value }); toast('Template saved'); a.close(); draw(); } }, 'Save'),
          h('button', { class: 'btn danger block', onclick: async () => { if (await confirmBox('Delete this template?')) { await db.del('templates', t.id); a.close(); draw(); } } }, 'Delete'));
      });
    }
    draw();
  });
}

function openCustomFactors(done) {
  openOverlay('Custom factors', (body, api) => {
    const draw = () => {
      clear(body); const list = db.setting('customFactors', []);
      const name = h('input', { id: 'cf-n', type: 'text', placeholder: 'e.g. Read before bed' }), type = h('select', { id: 'cf-t', 'aria-label': 'Type' }, h('option', { value: 'yesno' }, 'Yes / No'), h('option', { value: 'number' }, 'Number'));
      body.append(h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', { for: 'cf-n' }, 'New factor'), name), h('div', { class: 'field' }, h('label', { for: 'cf-t' }, 'Type'), type),
        h('button', { class: 'btn primary', onclick: async () => { if (!name.value.trim()) return; await db.setSetting('customFactors', [...list, { id: uid(), name: name.value.trim(), type: type.value }]); draw(); } }, 'Add')),
        list.map(f => h('div', { class: 'card row between' }, h('span', {}, f.name, ' ', h('span', { class: 'muted small' }, f.type === 'yesno' ? '(yes/no)' : '(number)')), h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox(`Remove “${f.name}”? Past values are kept in your data but hidden.`, 'Remove')) { await db.setSetting('customFactors', list.filter(x => x.id !== f.id)); draw(); } } }, 'Remove'))));
    };
    draw();
  }, { onClose: done });
}

function pinSetup(done, changing) {
  openOverlay(changing ? 'Change PIN' : 'Set up PIN', (body, api) => {
    const a = h('input', { id: 'p1', type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'new-password' }), b = h('input', { id: 'p2', type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'new-password' });
    const t = h('select', { id: 'p3' }, [[0, 'Immediately'], [1, 'After 1 minute'], [5, 'After 5 minutes']].map(([v, l]) => h('option', { value: v }, l)));
    body.append(h('div', { class: 'card warn', role: 'note' }, h('strong', {}, 'Before you start: '), 'if you forget your PIN, the only way back in is resetting app data, which erases entries. Export a backup first.',
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: exportJSON }, 'Export backup now'))),
      h('div', { class: 'field' }, h('label', { for: 'p1' }, 'New PIN (4–6 digits)'), a), h('div', { class: 'field' }, h('label', { for: 'p2' }, 'Confirm PIN'), b),
      h('div', { class: 'field' }, h('label', { for: 'p3' }, 'Require PIN'), t),
      h('button', { class: 'btn primary block big', onclick: async () => { if (!/^\d{4,6}$/.test(a.value)) return toast('PIN must be 4–6 digits'); if (a.value !== b.value) return toast('PINs do not match'); await setPin(a.value, +t.value); toast('PIN lock on'); api.close(); done(); } }, 'Save PIN'));
  });
}
function removeLock(done) {
  openOverlay('Turn off lock', (body, api) => {
    const p = h('input', { id: 'rp', type: 'password', inputmode: 'numeric', maxlength: 6 });
    body.append(h('div', { class: 'field' }, h('label', { for: 'rp' }, 'Enter current PIN'), p), h('button', { class: 'btn danger block', onclick: async () => { if (await verifyPin(p.value)) { await removePin(); toast('Lock off'); api.close(); done(); } else toast('Incorrect PIN'); } }, 'Turn off'));
  });
}
function openRange() {
  openOverlay('Export to Markdown', body => {
    const f = h('input', { id: 'rf', type: 'date', value: dateKey(addDays(new Date(), -30)) }), t = h('input', { id: 'rt', type: 'date', value: dateKey() });
    body.append(h('div', { class: 'field' }, h('label', { for: 'rf' }, 'From'), f), h('div', { class: 'field' }, h('label', { for: 'rt' }, 'To'), t), h('button', { class: 'btn primary block', onclick: () => exportRangeMarkdown(f.value, t.value) }, 'Export .md'));
  });
}
