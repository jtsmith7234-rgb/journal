/* theme-boot.js — classic (blocking) script loaded in <head>.
 * Applies the saved appearance BEFORE first paint, using a localStorage mirror
 * of the appearance settings (IndexedDB is async and would cause a flash).
 * The canonical copy of settings still lives in IndexedDB. */
(function () {
  var PRESETS = {
    paper:    { name: 'Paper',    accent: '#b45309',
      light: { bg: '#f6f1e7', card: '#fffdf8', text: '#2b2620', muted: '#6b6256', border: '#e0d8c8' },
      dark:  { bg: '#1c1a17', card: '#26231f', text: '#f0ebe2', muted: '#b0a89a', border: '#3a352e' } },
    slate:    { name: 'Slate',    accent: '#2563eb',
      light: { bg: '#eef1f5', card: '#ffffff', text: '#1e2530', muted: '#586274', border: '#d8dee8' },
      dark:  { bg: '#181c22', card: '#222831', text: '#e8ecf2', muted: '#a3adbb', border: '#343c48' } },
    midnight: { name: 'Midnight', accent: '#7c3aed',
      light: { bg: '#eceefa', card: '#ffffff', text: '#14172b', muted: '#565b7a', border: '#d5d9f0' },
      dark:  { bg: '#0b0d1a', card: '#151830', text: '#e6e8fb', muted: '#a0a5cc', border: '#2a2e52' } },
    forest:   { name: 'Forest',   accent: '#16a34a',
      light: { bg: '#eef3ec', card: '#fbfdfa', text: '#1b2a1f', muted: '#55695a', border: '#d3e0d1' },
      dark:  { bg: '#121a14', card: '#1b261e', text: '#e4efe6', muted: '#a2b6a6', border: '#2d3d31' } },
    ocean:    { name: 'Ocean',    accent: '#0d9488',
      light: { bg: '#e9f4f6', card: '#ffffff', text: '#0f2a33', muted: '#4a6670', border: '#cde3e8' },
      dark:  { bg: '#0b1c22', card: '#12303a', text: '#e0f2f6', muted: '#9cc0ca', border: '#21495a' } },
    sunset:   { name: 'Sunset',   accent: '#dc2626',
      light: { bg: '#fbefe8', card: '#fffaf7', text: '#33201c', muted: '#7a5a52', border: '#efd6ca' },
      dark:  { bg: '#231512', card: '#321e19', text: '#fbe9e1', muted: '#d1aea3', border: '#4d2f27' } },
    mono:     { name: 'Mono',     accent: '#475569',
      light: { bg: '#f2f2f2', card: '#ffffff', text: '#111111', muted: '#595959', border: '#d9d9d9' },
      dark:  { bg: '#0e0e0e', card: '#1a1a1a', text: '#f2f2f2', muted: '#a8a8a8', border: '#333333' } }
  };
  var DEFAULTS = { preset: 'paper', accent: null, mode: 'auto', font: 'system', size: 'medium',
                   corners: 'rounded', spacing: 'comfortable', moodDisplay: 'emoji' };
  var KEY = 'journal.appearance';

  function rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function hex(c) { return '#' + c.map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function lum(h) { var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return hex(x.map(function (v, i) { return v + (y[i] - v) * t; })); }
  /* Nudge accent toward white/black until it reads as text (>=4.5:1) on both bg and card. */
  function readable(accent, bg, card, dark) {
    var c = accent;
    for (var i = 0; i < 30; i++) {
      if (contrast(c, bg) >= 4.5 && contrast(c, card) >= 4.5) return c;
      c = mix(c, dark ? '#ffffff' : '#000000', 0.08);
    }
    return c;
  }
  function load() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function save(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {} }
  function resolveMode(a) {
    if (a.mode === 'light' || a.mode === 'dark') return a.mode;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  /* Palette for a preset/mode/accent, used by apply() and by preview tiles. */
  function palette(a, mode) {
    var p = PRESETS[a.preset] || PRESETS.paper, pal = p[mode || resolveMode(a)];
    var accent = a.accent || p.accent, dark = (mode || resolveMode(a)) === 'dark';
    var text = readable(accent, pal.bg, pal.card, dark);
    return Object.assign({ accent: accent, accentText: text,
      onAccent: contrast('#ffffff', accent) >= contrast('#000000', accent) ? '#ffffff' : '#000000' }, pal);
  }
  function apply(a) {
    a = Object.assign({}, DEFAULTS, a || load());
    var mode = resolveMode(a), pal = palette(a, mode), r = document.documentElement, s = r.style;
    r.setAttribute('data-theme', a.preset);
    r.setAttribute('data-mode', mode);
    r.setAttribute('data-font', a.font);
    r.setAttribute('data-size', a.size);
    r.setAttribute('data-corners', a.corners);
    r.setAttribute('data-spacing', a.spacing);
    r.setAttribute('data-mood', a.moodDisplay);
    s.setProperty('--bg', pal.bg); s.setProperty('--card', pal.card); s.setProperty('--text', pal.text);
    s.setProperty('--muted', pal.muted); s.setProperty('--border', pal.border);
    s.setProperty('--accent', pal.accent); s.setProperty('--accent-text', pal.accentText);
    s.setProperty('--on-accent', pal.onAccent);
    s.setProperty('--accent-soft', mix(pal.bg, pal.accent, 0.16));
    s.colorScheme = mode;
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', pal.bg);
    return a;
  }
  window.JTheme = { PRESETS: PRESETS, DEFAULTS: DEFAULTS, load: load, save: save, apply: apply,
                    palette: palette, contrast: contrast, resolveMode: resolveMode };
  apply(load());
})();
