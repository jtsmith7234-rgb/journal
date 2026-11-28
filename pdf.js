// pdf.js — tiny dependency-free PDF writer (text, shapes, JPEG images, embedded file attachment).
// Uses the built-in Helvetica fonts so no font files are needed. Everything is built on-device.
export const PW = 612, PH = 792, M = 46;   // US Letter, margins in points

/* Characters Helvetica/WinAnsi can show. Anything else is dropped or transliterated. */
const SPECIAL = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const TRANSLIT = { '\u202f': ' ', '\u2009': ' ', '\u2007': ' ', '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '−': '-', '✓': 'v', '★': '*', '☆': '*', '\u00a0': ' ', '\t': '  ' };
export function clean(s) {
  let o = '';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    if (ch === '\n') o += '\n';
    else if (TRANSLIT[ch] !== undefined) o += TRANSLIT[ch];
    else if (c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) || c >= 0x10000 || (c >= 0x2190 && c <= 0x2bff) || (c >= 0x1f000)) continue;   // emoji / symbols
    else if ((c >= 32 && c < 127) || (c >= 160 && c <= 255) || SPECIAL[ch] !== undefined) o += ch;
    else if (c === 0x2022) o += '•';
    else if (c > 255) o += '?';
  }
  return o;
}
const byteOf = ch => SPECIAL[ch] !== undefined ? SPECIAL[ch] : ch.charCodeAt(0);
function lit(s) {   // PDF literal string with WinAnsi bytes
  let o = '(';
  for (const ch of s) { const b = byteOf(ch); if (ch === '(' || ch === ')' || ch === '\\') o += '\\' + ch; else if (b < 32) continue; else if (b > 126) o += '\\' + b.toString(8).padStart(3, '0'); else o += ch; }
  return o + ')';
}
const mc = document.createElement('canvas').getContext('2d');
export function tw(str, size, font = 'r') {   // text width in points
  mc.font = (font === 'b' ? 'bold ' : font === 'i' ? 'italic ' : '') + '1000px Helvetica, Arial, "Liberation Sans", sans-serif';
  return mc.measureText(str).width * size / 1000 * 1.012;
}
const hex = c => { if (Array.isArray(c)) return c; const h = c.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) / 255); };
const col = c => hex(c).map(v => +v.toFixed(3)).join(' ');
const f2 = n => (+n).toFixed(2);
const FONT = { r: 'F1', b: 'F2', i: 'F3' };
const enc = new TextEncoder();
async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate'), w = cs.writable.getWriter(); w.write(bytes); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

export class Pdf {
  constructor(title, accent = '#0f766e') { this.title = clean(title); this.accent = accent; this.pages = []; this.imgs = []; this.newPage(); }
  newPage() { this.cur = []; this.pages.push(this.cur); this.y = M; return this; }
  ensure(h) { if (this.y + h > PH - M - 10) this.newPage(); }
  space(n = 8) { this.y += n; }
  /* ---- primitives (y is measured from the top of the page) ---- */
  rect(x, y, w, h, fill) { this.cur.push(`${col(fill)} rg ${f2(x)} ${f2(PH - y - h)} ${f2(w)} ${f2(h)} re f`); }
  frame(x, y, w, h, stroke, lw = .6) { this.cur.push(`${col(stroke)} RG ${lw} w ${f2(x)} ${f2(PH - y - h)} ${f2(w)} ${f2(h)} re S`); }
  line(x1, y1, x2, y2, color = '#cccccc', lw = .6) { this.cur.push(`${col(color)} RG ${lw} w ${f2(x1)} ${f2(PH - y1)} m ${f2(x2)} ${f2(PH - y2)} l S`); }
  poly(pts, color, lw = 1.6) { if (pts.length < 2) return; this.cur.push(`${col(color)} RG ${lw} w 1 j 1 J ` + pts.map((p, i) => `${f2(p[0])} ${f2(PH - p[1])} ${i ? 'l' : 'm'}`).join(' ') + ' S'); }
  dot(x, y, r, color) { const k = .5523 * r, X = x, Y = PH - y; this.cur.push(`${col(color)} rg ${f2(X + r)} ${f2(Y)} m ${f2(X + r)} ${f2(Y + k)} ${f2(X + k)} ${f2(Y + r)} ${f2(X)} ${f2(Y + r)} c ${f2(X - k)} ${f2(Y + r)} ${f2(X - r)} ${f2(Y + k)} ${f2(X - r)} ${f2(Y)} c ${f2(X - r)} ${f2(Y - k)} ${f2(X - k)} ${f2(Y - r)} ${f2(X)} ${f2(Y - r)} c ${f2(X + k)} ${f2(Y - r)} ${f2(X + r)} ${f2(Y - k)} ${f2(X + r)} ${f2(Y)} c f`); }
  /** One line of text at a baseline y. align: l | c | r */
  textAt(x, y, str, { size = 10, font = 'r', color = '#222222', align = 'l' } = {}) {
    str = clean(str).replace(/\n/g, ' '); if (!str) return;
    const w = tw(str, size, font); if (align === 'c') x -= w / 2; else if (align === 'r') x -= w;
    this.cur.push(`BT /${FONT[font]} ${size} Tf ${col(color)} rg ${f2(x)} ${f2(PH - y)} Td ${lit(str)} Tj ET`);
  }
  wrap(str, width, size = 10, font = 'r') {
    const out = [];
    for (const para of clean(str).split('\n')) {
      if (!para.trim()) { out.push(''); continue; }
      let line = '';
      for (const word of para.split(/ +/)) {
        const t = line ? line + ' ' + word : word;
        if (tw(t, size, font) <= width) { line = t; continue; }
        if (line) out.push(line);
        line = word;
        while (tw(line, size, font) > width && line.length > 1) {   // very long word: hard-break
          let k = line.length - 1; while (k > 1 && tw(line.slice(0, k), size, font) > width) k--;
          out.push(line.slice(0, k)); line = line.slice(k);
        }
      }
      out.push(line);
    }
    return out;
  }
  /* ---- flowing blocks ---- */
  para(str, { size = 10, font = 'r', color = '#222222', x = M, width = PW - 2 * M, gap = 5, lead = 1.38 } = {}) {
    for (const ln of this.wrap(str, width, size, font)) { this.ensure(size * lead); this.y += size * lead; if (ln) this.textAt(x, this.y - size * .28, ln, { size, font, color }); }
    this.y += gap;
  }
  h1(t) { this.ensure(40); this.y += 24; this.textAt(M, this.y, t, { size: 22, font: 'b', color: this.accent }); this.y += 8; }
  h2(t) { this.ensure(46); this.y += 20; this.textAt(M, this.y, t, { size: 14.5, font: 'b', color: this.accent }); this.y += 5; this.line(M, this.y, PW - M, this.y, this.accent, .8); this.y += 6; }
  h3(t, color = '#111111') { this.ensure(26); this.y += 15; this.textAt(M, this.y, t, { size: 11.5, font: 'b', color }); this.y += 4; }
  bullet(str, { size = 10, indent = 12 } = {}) {
    const lines = this.wrap(str, PW - 2 * M - indent, size);
    lines.forEach((ln, i) => { this.ensure(size * 1.38); this.y += size * 1.38; if (!i) this.dot(M + 3, this.y - size * .36, 1.5, this.accent); this.textAt(M + indent, this.y - size * .28, ln, { size }); });
    this.y += 3;
  }
  /** Row of stat tiles: [{v, l}] */
  tiles(items) {
    const gap = 8, w = (PW - 2 * M - gap * (items.length - 1)) / items.length, h = 54; this.ensure(h + 6);
    items.forEach((it, i) => { const x = M + i * (w + gap); this.rect(x, this.y, w, h, '#f1f5f4'); this.frame(x, this.y, w, h, '#d5dedc');
      this.textAt(x + w / 2, this.y + 26, String(it.v), { size: 18, font: 'b', color: this.accent, align: 'c' }); this.textAt(x + w / 2, this.y + 44, it.l, { size: 8, color: '#555555', align: 'c' }); });
    this.y += h + 8;
  }
  /** Simple table. cols: [{w (fraction), a?:'r'}] */
  table(head, rows, cols, size = 9) {
    const tot = PW - 2 * M, xs = []; let acc = M; cols.forEach(c => { xs.push(acc); acc += c.w * tot; });
    const drawRow = (cells, bold, fill) => {
      const wrapped = cells.map((c, i) => this.wrap(String(c ?? ''), cols[i].w * tot - 8, size, bold ? 'b' : 'r'));
      const h = Math.max(...wrapped.map(w => w.length)) * size * 1.3 + 7; this.ensure(h);
      if (fill) this.rect(M, this.y, tot, h, fill);
      wrapped.forEach((ls, i) => ls.forEach((ln, k) => this.textAt(cols[i].a === 'r' ? xs[i] + cols[i].w * tot - 4 : xs[i] + 4, this.y + 4 + (k + 1) * size * 1.3 - 3, ln, { size, font: bold ? 'b' : 'r', color: bold ? '#ffffff' : '#222222', align: cols[i].a === 'r' ? 'r' : 'l' })));
      this.y += h;
      if (!bold) this.line(M, this.y, PW - M, this.y, '#e2e8e6', .5);
    };
    drawRow(head, true, this.accent); rows.forEach((r, i) => drawRow(r, false, i % 2 ? '#f7faf9' : null)); this.y += 8;
  }
  /* ---- images (JPEG blobs only) ---- */
  async loadImage(blob) {
    const bmp = await createImageBitmap(blob), img = { w: bmp.width, h: bmp.height, bytes: new Uint8Array(await blob.arrayBuffer()), name: 'Im' + (this.imgs.length + 1) };
    bmp.close(); this.imgs.push(img); return img;
  }
  drawImage(img, x, y, w, h) { this.cur.push(`q ${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(PH - y - h)} cm /${img.name} Do Q`); }
  /** Row of thumbnails at the current position. */
  imageRow(imgs, maxH = 86) {
    if (!imgs.length) return;
    this.ensure(maxH + 6); let x = M + 12;
    for (const im of imgs) { const h = maxH, w = im.w / im.h * h; if (x + w > PW - M) break; this.drawImage(im, x, this.y, w, h); this.frame(x, this.y, w, h, '#cccccc'); x += w + 8; }
    this.y += maxH + 8;
  }
  /* ---- output ---- */
  /** attach = {name, text} (ASCII only) is stored as a PDF file attachment. Returns a Blob. */
  async build(attach) {
    const N = this.pages.length;
    this.pages.forEach((c, i) => { this.cur = c;   // footer
      this.line(M, PH - 34, PW - M, PH - 34, '#dddddd', .5);
      this.textAt(M, PH - 22, this.title, { size: 8, color: '#777777' }); this.textAt(PW - M, PH - 22, `Page ${i + 1} of ${N}`, { size: 8, color: '#777777', align: 'r' }); });
    const parts = [], offs = []; let pos = 0, next = 1;
    const push = b => { if (typeof b === 'string') b = enc.encode(b); parts.push(b); pos += b.length; };
    const id = () => next++;
    const catalogId = id(), pagesId = id(), f1 = id(), f2id = id(), f3 = id(), infoId = id();
    const imgIds = this.imgs.map(() => id());
    const pageIds = this.pages.map(() => [id(), id()]);   // [content, page]
    const efId = attach ? id() : 0, fsId = attach ? id() : 0;
    const obj = (n, head, stream) => { offs[n] = pos; push(`${n} 0 obj\n`); if (stream) { push(`<< ${head} /Length ${stream.length} >>\nstream\n`); push(stream); push('\nendstream\nendobj\n'); } else push(`${head}\nendobj\n`); };
    push('%PDF-1.7\n');
    obj(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R${attach ? ` /Names << /EmbeddedFiles << /Names [(${attach.name}) ${fsId} 0 R] >> >>` : ''} >>`);
    obj(pagesId, `<< /Type /Pages /Count ${N} /Kids [${pageIds.map(p => p[1] + ' 0 R').join(' ')}] >>`);
    [[f1, 'Helvetica'], [f2id, 'Helvetica-Bold'], [f3, 'Helvetica-Oblique']].forEach(([n, f]) => obj(n, `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`));
    obj(infoId, `<< /Title ${lit(this.title)} /Producer (Journal app) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
    this.imgs.forEach((im, i) => obj(imgIds[i], `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, im.bytes));
    const xo = this.imgs.map((im, i) => `/${im.name} ${imgIds[i]} 0 R`).join(' ');
    for (let i = 0; i < N; i++) {
      const raw = enc.encode(this.pages[i].join('\n')), z = await deflate(raw);
      obj(pageIds[i][0], z ? '/Filter /FlateDecode' : '', z || raw);
      obj(pageIds[i][1], `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PW} ${PH}] /Contents ${pageIds[i][0]} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2id} 0 R /F3 ${f3} 0 R >> /XObject << ${xo} >> >> >>`);
    }
    if (attach) {
      obj(efId, '/Type /EmbeddedFile /Subtype /application#2Fjson', enc.encode(attach.text));
      obj(fsId, `<< /Type /Filespec /F (${attach.name}) /UF (${attach.name}) /AFRelationship /Data /Desc (Complete Journal data for restoring) /EF << /F ${efId} 0 R >> >>`);
    }
    const xref = pos; push(`xref\n0 ${next}\n0000000000 65535 f \n`);
    for (let n = 1; n < next; n++) push(String(offs[n]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${next} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }
}
