// Reads a PDF into pages of lines, table blocks and images, keeping Arabic in logical order.
import * as mupdf from 'mupdf'; import bidiFactory from 'bidi-js';
const bidi = bidiFactory();
const AR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/, LAT = /[A-Za-z\u00C0-\u024F]/, DIG = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const norm = s => s.replace(/[\uE000-\uF8FF\u25A0-\u25FF\u27A2\u2756\u2666]/g, '•').replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]+/g, m => m.normalize('NFKC').replace(/ (?=\p{M})/gu, '')).replace(/[\u200e\u200f\u202a-\u202e\uFFFD\0]/g, '');
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };

// Protected files open only with their own password. 'locked' = needs one to open, or its owner closed it to copying.
export function lockState(buf) { const d = mupdf.Document.openDocument(buf, 'application/pdf'); try { return d.needsPassword() || !d.hasPermission('copy') || !d.hasPermission('edit') && !d.hasPermission('assemble'); } finally { d.destroy(); } }
export function unlock(buf, pw) { const d = mupdf.Document.openDocument(buf, 'application/pdf'); try { if (!d.authenticatePassword(pw)) throw new Error('كلمة السر غير صحيحة'); if (!d.hasPermission('copy')) throw new Error('هذه كلمة سر الفتح فقط. صاحب الملف قفله ضد النسخ، ويلزم إدخال كلمة سر المالك'); return Buffer.from(d.saveToBuffer('encrypt=none,garbage=compact').asUint8Array()); } finally { d.destroy(); } }
export const clean = () => mupdf.emptyStore();
export function openPdf(buf) {
  const d = mupdf.Document.openDocument(buf, 'application/pdf');
  if (d.needsPassword()) throw new Error('الملف محمي بكلمة سر');
  return d;
}
function hex(cs, c) {
  try {
    let [r, g, b] = c.length === 1 ? [c[0], c[0], c[0]] : c.length === 4 ? [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3])) : c;
    return [r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  } catch { return '000000'; }
}
// Calibri draws some letter pairs as one dotless shape plus separate dots, and PowerPoint records each with a single wrong letter.
// Known shapes: first letter (ٮ is any toothed letter) and second letter; the dots then decide which letters they are.
const PAIR = { 6330: 'لا', 6331: 'لا', 6334: 'لا', 6335: 'لا', 6338: 'ٮر', 6339: 'سر', 6340: 'سر', 6341: 'صر', 6342: 'صر', 6348: 'ٮں', 6349: 'ٮى', 6350: 'ٮى', 6352: 'حى', 6353: 'حى', 6354: 'سى', 6355: 'سى', 6356: 'صى', 6357: 'صى', 6358: 'طى', 6359: 'طى', 6360: 'عى', 6361: 'عى', 6362: 'ڡى', 6363: 'ڡى', 6364: 'كى', 6365: 'كى', 6366: 'كى', 6367: 'كى', 6368: 'لى', 6370: 'لى', 6372: 'مى', 6373: 'مى', 6374: 'هى', 6375: 'هى', 6376: 'هى' };
const DOTS = { 6247: 'u1', 6248: 'u2', 6251: 'u3', 6261: 'u3', 6269: 'h', 6292: 'd1', 6293: 'd2', 6299: 'd1', 6301: 'd2', 6313: 'h' };
const DOTTED = { 'ٮ': { u1: 'ن', u2: 'ت', u3: 'ث', d1: 'ب', d2: 'ي', h: 'ئ' }, 'ح': { u1: 'خ', d1: 'ج' }, 'س': { u3: 'ش' }, 'ص': { u1: 'ض' }, 'ط': { u1: 'ظ' }, 'ع': { u1: 'غ' }, 'ڡ': { u1: 'ف', u2: 'ق' }, 'ر': { u1: 'ز' }, 'ں': { u1: 'ن' }, 'ى': { d2: 'ي', h: 'ئ' } };
const FIRST = { 'ٮ': 'بتثنيئ', 'ڡ': 'فق', 'ح': 'حخج', 'س': 'سش', 'ص': 'صض', 'ط': 'طظ', 'ع': 'عغ' };
function pairs(glyphs) {
  const lig = [], dots = [], rest = []; let bad = 0;
  for (const g of glyphs) {
    const k = g.cal && PAIR[g.gid], f = g.ch.trim()[0];
    if (k && (!f || (FIRST[k[0]] || k[0]).includes(f))) { lig.push(g); g.pair = k; g.d = []; rest.push(g); }
    else if (g.x1 - g.x0 < .01 && g.seq !== undefined && !MARK.test(g.ch) && (g.cal && DOTS[g.gid] || g.raw && AR.test(g.raw) || g.raw === ' ' && g.gid !== 3)) dots.push(g);
    else rest.push(g);
  }
  if (!dots.length && !lig.length) return { glyphs, bad };
  for (const q of dots) { let b = null, d = 1e9; const c = q.x0; if (q.cal && DOTS[q.gid]) for (const l of lig) { const dy = (q.y - l.y) / l.size, k = DOTS[q.gid][0]; if (k === 'u' ? dy > .12 || dy < -1 : k === 'd' ? dy < -.2 || dy > .8 : Math.abs(dy) > .9) continue; const v = (c < l.x0 ? l.x0 - c : c > l.x1 ? c - l.x1 : 0) + Math.abs(dy) * .1; if (v < d) { d = v; b = l; } }
    if (b && d < q.size * .25) b.d.push(q); else if (q.raw !== ' ') bad++; }
  for (const l of lig) { const [a, b] = l.pair, k = l.d.sort((x, y) => y.x0 - x.x0).map(q => DOTS[q.gid]); let best = null; // which dots belong to which of the two letters: the split that uses all of them
    for (const [i, j] of [[0, 1], [0, -1], [-1, 0], [1, 0], [1, -1], [-1, 1], [-1, -1]]) { if (i >= k.length || j >= k.length) continue; const f = i < 0 ? null : DOTTED[a]?.[k[i]], e = j < 0 ? null : DOTTED[b]?.[k[j]]; if (i >= 0 && !f || j >= 0 && !e) continue; const n = k.length - (i >= 0) - (j >= 0) + (a === 'ٮ' && !f ? 1 : 0); if (!best || n < best.n) best = { f, e, n }; }
    bad += best.n; l.ch = (best.f || { 'ٮ': 'ي', 'ڡ': 'ف' }[a] || a) + (best.e || (b === 'ں' ? 'ن' : b)); }
  return { glyphs: rest, bad };
}
// Word keeps the true letters of joined shapes in ActualText. The library skips it, so each such span becomes a named layer that the device below can see.
const AT = '@AT:';
function str(b) { if (b[0] === '<') { const h = b.slice(1, -1).replace(/\s/g, ''); return Buffer.from(h.length % 2 ? h + '0' : h, 'hex'); }
  return Buffer.from(b.slice(1, -1).replace(/\\(\d{1,3}|\r\n|[\s\S])/g, (_, c) => /^\d/.test(c) ? String.fromCharCode(parseInt(c, 8) & 255) : ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\r\n': '', '\n': '', '\r': '' })[c] ?? c), 'latin1'); }
const text16 = b => b[0] === 254 && b[1] === 255 ? Buffer.from(b.subarray(2, b.length - b.length % 2)).swap16().toString('utf16le') : b.toString('latin1');
export function prepare(doc, i) {
  try {
    const pg = doc.findPage(i), c = pg.get('Contents'); if (c.isNull()) return;
    const parts = c.isArray() ? Array.from({ length: c.length }, (_, n) => c.get(n)) : [c], src = parts.map(p => { const b = p.readStream(), t = Buffer.from(b.asUint8Array()).toString('latin1'); b.destroy(); return t; }).join('\n');
    let res = pg.getInheritable('Resources'); const props = res.get('Properties'), add = [];
    const layer = t => { add.push(t); return `/OC /FsAt${add.length - 1} BDC`; };
    let out = src.replace(/\/[^\s<>\/\[\]()]+\s*<<((?:(?!>>\s*BDC)[\s\S]){0,4000}?)\/ActualText\s*(<[0-9A-Fa-f\s]*>|\((?:\\[\s\S]|[^\\()])*\))((?:(?!>>\s*BDC)[\s\S]){0,400}?)>>\s*BDC/g, (m, a, t, z) => /\bBDC\b|<</.test(a) ? m : layer(text16(str(t))));
    if (!props.isNull()) out = out.replace(/\/(?!OC\b)[^\s<>\/\[\]()]+\s*\/([^\s<>\/\[\]()]+)\s+BDC/g, (m, n) => { const d = props.get(n), t = d.isDictionary() ? d.get('ActualText') : null; return t && t.isString() ? layer(t.asString()) : m; });
    if (!add.length) return;
    const P = doc.newDictionary(), R = doc.newDictionary(); if (!props.isNull()) props.forEach((v, k) => P.put(k, v)); res.forEach((v, k) => R.put(k, v));
    add.forEach((t, n) => { const g = doc.newDictionary(); g.put('Type', doc.newName('OCG')); g.put('Name', doc.newString(AT + Buffer.from(t, 'utf16le').toString('hex'))); P.put('FsAt' + n, doc.addObject(g)); });
    R.put('Properties', P); pg.put('Resources', R); pg.put('Contents', doc.addStream(Buffer.from(out, 'latin1'), {}));
  } catch (e) { if (process.env.DEBUGPDF) console.error(e); }
}
// A bracket's recorded letter is unreliable (the same shape is stored as '(' or ')'), so it is read from the font itself
const shapes = new Map();
function shape(font, gid) { const k = font.getName(); let m = shapes.get(k); if (!m) { m = new Map(); for (const c of '()[]{}<>«»') { try { const g = font.encodeCharacter(c.codePointAt(0)); if (g > 0) m.set(g, c); } catch {} } if (!m.size) for (const c of '()[]{}<>') { const g = /calibri/i.test(k) ? { '(': 894, ')': 895, '[': 896, ']': 897 }[c] : /arial|times|tahoma|verdana/i.test(k) ? c.codePointAt(0) - 29 : 0; if (g) m.set(g, c); } shapes.set(k, m); } return m.get(gid); }
const FILL = '\u0640\u200d'; // Calibri's line-stretching stroke: keeps letters joined, is not text
function collect(page) {
  const glyphs = [], images = [], rules = []; let run = 0, seq = 0; shapes.clear();
  const rule = (path, ctm, filled) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, px = 0, py = 0, sx = 0, sy = 0, curve = false; const seg = [], P = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]], to = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    const line = (x, y) => { seg.push([px, py, x, y]); px = x; py = y; to(x, y); };
    path.walk({ moveTo(x, y) { [px, py] = P(x, y); sx = px; sy = py; to(px, py); }, lineTo(x, y) { line(...P(x, y)); }, curveTo() { curve = true; }, closePath() { line(sx, sy); } });
    if (curve || rules.length > 4000) return; const put = (a, b, c, d) => { if (Math.abs(b - d) < 2.6 && Math.abs(a - c) > 8) rules.push({ h: true, p: (b + d) / 2, a: Math.min(a, c), b: Math.max(a, c) }); else if (Math.abs(a - c) < 2.6 && Math.abs(b - d) > 8) rules.push({ h: false, p: (a + c) / 2, a: Math.min(b, d), b: Math.max(b, d) }); };
    if (filled) put(x0, y0, x1, y1); else for (const q of seg) put(...q); };
  const onText = (text, ctm, cs, color) => { run++;
    const col = cs ? hex(cs, color) : '000000';
    text.walk({ showGlyph(font, trm, gid, uni) {
      const m = mupdf.Matrix.concat(trm, ctm);
      const cal = /calibri/i.test(font.getName()); let ch = norm(uni > 0 ? String.fromCodePoint(uni) : ''); if (gid >= 0) { if (/^[()\[\]{}<>«»]$/.test(ch)) ch = shape(font, gid) || ch; if (cal && gid === 3) ch = ' '; if (cal && gid === 4465) ch = FILL; } // 4465 only stretches a line
      if (gid < 0) { const last = glyphs[glyphs.length - 1]; if (last) last.ch += ch; return; } // later half of a ligature (لا)
      const size = Math.hypot(m[2], m[3]), adv = font.advanceGlyph(gid, 0) * Math.hypot(m[0], m[1]);
      if (!size || Math.abs(m[1]) > Math.abs(m[0])) return; // rotated text is skipped
      glyphs.push({ ch, x0: m[4], x1: m[4] + Math.max(adv, 0), y: m[5], size, bold: font.isBold(), ital: font.isItalic(), fn: font.getName(), serif: font.isSerif(), flip: m[0] < 0 && m[3] > 0, col, run, seq: seq++, gid, raw: uni > 0 ? String.fromCodePoint(uni) : '', cal, ding: /wingding|webding|dingbat/i.test(font.getName()), sym: /wingding|webding|dingbat|symbol/i.test(font.getName()) });
    } });
  };
  const spans = [];
  const dev = new mupdf.Device({
    beginLayer(n) { spans.push(n.startsWith(AT) ? { t: norm(Buffer.from(n.slice(4), 'hex').toString('utf16le')), from: glyphs.length } : null); },
    endLayer() { const s = spans.pop(); if (!s) return; const g = glyphs.splice(s.from); if (!g.length) return;
      const big = g.reduce((a, b) => b.x1 - b.x0 > a.x1 - a.x0 ? b : a); if (g.some(x => Math.abs(x.y - big.y) > big.size)) return void glyphs.push(...g);
      glyphs.push({ ...big, ch: s.t, x0: Math.min(...g.map(x => x.x0)), x1: Math.max(...g.map(x => x.x1)) }); },
    fillPath(path, eo, ctm) { rule(path, ctm, true); }, strokePath(path, st, ctm) { rule(path, ctm, false); },
    fillText: onText, strokeText: (t, s, ctm, cs, c) => onText(t, ctm, cs, c),
    ignoreText: (t, ctm) => onText(t, ctm, null, null),
    fillImage(img, ctm) {
      const b = mupdf.Rect.transform([0, 0, 1, 1], ctm), w = b[2] - b[0], h = b[3] - b[1];
      const pb = page.getBounds(); if (w < 12 || h < 12 || images.length > 60 || (w > (pb[2] - pb[0]) * .95 && h > (pb[3] - pb[1]) * .95 && glyphs.length >= 0 && images.bg)) return; if (w > (pb[2] - pb[0]) * .95 && h > (pb[3] - pb[1]) * .95) { images.bg = img; images.bgBox = b; return; }
      try { const k = Math.min(1, 2400 / Math.max(img.getWidth(), img.getHeight())), iw = Math.max(1, Math.round(img.getWidth() * k)), ih = Math.max(1, Math.round(img.getHeight() * k));
        const rgb = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, iw, ih], false); rgb.clear(255); // drawn on white so transparent images don't turn black
        const dd = new mupdf.DrawDevice(mupdf.Matrix.identity, rgb); const M = [ctm[0] < 0 ? -iw : iw, 0, 0, ctm[3] < 0 ? -ih : ih, ctm[0] < 0 ? iw : 0, ctm[3] < 0 ? ih : 0], mask = img.getMask();
        if (mask) dd.clipImageMask(mask, M); dd.fillImage(img, M, 1); if (mask) dd.popClip(); dd.close();
        const png = Buffer.from(rgb.asPNG()); rgb.destroy(); images.push({ png, px: iw * ih, x: b[0], y: b[1], w, h }); } catch {}
    }
  });
  try { page.run(dev, mupdf.Matrix.identity); dev.close(); } finally { dev.destroy(); }
  return { glyphs, images, rules };
}
// Visual order -> logical order for one piece of text (glyphs sorted left to right)
function logical(gs, rtl) {
  const items = [];
  for (let i = 0; i < gs.length; i++) {
    const g = gs[i], p = gs[i - 1];
    if (p && g.ch !== ' ' && p.ch !== ' ' && g.x0 - p.x1 > g.size * 0.17) items.push({ ...g, ch: ' ' });
    items.push(g);
  }
  if (!rtl && !items.some(g => AR.test(g.ch))) return items;
  const kind = g => AR.test(g.ch) && !DIG.test(g.ch) ? 'R' : LAT.test(g.ch) ? 'L' : DIG.test(g.ch) ? 'N' : 'S';
  const k = items.map(kind);
  for (let i = 0; i < k.length; i++) if (k[i] === 'S') { // separators inside a number: 1,250.50  12/5/2026
    if (k[i - 1] === 'N' && k[i + 1] === 'N' && /[.,:\/٫٬]/.test(items[i].ch)) k[i] = 'N';
    else if (items[i].ch === '%' && (k[i - 1] === 'N' || k[i + 1] === 'N')) k[i] = 'N';
  }
  // everything between two Latin pieces with no Arabic in the middle reads left to right
  let lastL = -1;
  for (let i = 0; i < k.length; i++) { if (k[i] === 'R') lastL = -1; else if (k[i] === 'L') { if (lastL >= 0) for (let j = lastL; j < i; j++) k[j] = 'L'; lastL = i; } }
  for (let i = 0; i < k.length; i++) if (k[i] === 'N') { let j = i - 1; while (j >= 0 && items[j].ch === ' ') j--; if (k[j] === 'L') for (let n = j + 1; n <= i; n++) k[n] = 'L'; }
  for (let i = k.length - 2; i >= 0; i--) if (k[i] === 'N' && k[i + 1] === 'L') k[i] = 'L';
  const groups = [];
  const cls = c => c === 'L' ? 'L' : c === 'N' ? 'N' : 'R';
  items.forEach((g, i) => { const c = cls(k[i]), l = groups[groups.length - 1]; if (l && l.c === c) l.g.push(g); else groups.push({ c, g: [g] }); });
  const flat = [];
  const emit = grp => grp.c === 'R' ? grp.g.slice().reverse() : grp.c === 'N' && grp.g[0].ch === '%' ? [...grp.g.slice(1), grp.g[0]] : grp.g;
  if (rtl) for (const g of groups.reverse()) flat.push(...emit(g));
  else { // left-to-right line holding some Arabic: reverse only the Arabic stretches
    let buf = []; const flush = () => { flat.push(...buf.reverse().flatMap(emit)); buf = []; };
    for (const g of groups) if (g.c === 'L') { flush(); flat.push(...g.g); } else buf.push(g);
    flush();
  }
  const br = flat.filter(g => MIRROR[g.ch]);
  if (br.length && ')]}>»'.includes(br[0].ch) && '([{<«'.includes(br[br.length - 1].ch)) return flat.map(g => MIRROR[g.ch] ? { ...g, ch: MIRROR[g.ch] } : g);
  return flat;
}
// PowerPoint and Word draw a line piece by piece in reading order, each piece in one direction. That order is used, then checked:
// laying the result out again (right-to-left rules included) must give exactly the order seen on the page.
function drawnOrder(gs) {
  if (gs.some(g => g.seq === undefined)) return null;
  { const t = gs.filter(g => g.ch !== ' '); gs = gs.filter(s => { if (s.ch !== ' ') return true; const i = t.findIndex(g => Math.min(g.x1, s.x1) - Math.max(g.x0, s.x0) > (s.x1 - s.x0) * .6); if (i < 0) return true; const g = t[i], p = t[i - 1], n = t[i + 1]; return p && g.x0 - p.x1 > g.size * .12 || n && n.x0 - g.x1 > g.size * .12; }); } // a space hidden under a letter, with no real gap beside it, separates nothing
  const items = new Map(); for (const g of gs) (items.get(g.run) || items.set(g.run, []).get(g.run)).push(g);
  let list = [...items.values()].map(g => ({ g, s: Math.min(...g.map(x => x.seq)), e: Math.max(...g.map(x => x.seq)), x0: Math.min(...g.map(x => x.x0)), x1: Math.max(...g.map(x => x.x1)) })).sort((a, b) => a.s - b.s);
  const at = new Map(gs.map((g, i) => [g, i])), Z = gs[0].size;
  const extra = []; for (let i = 1; i < gs.length; i++) { const p = gs[i - 1], g = gs[i]; if (p.ch === ' ' || g.ch === ' ' || g.x0 - p.x1 <= Z * (SPACED && g.run === p.run ? .6 : .17)) continue; // a gap with no space character
    const a = list.find(q => q.g.includes(p)), b = list.find(q => q.g.includes(g)), sp = { ...p, ch: ' ', x0: p.x1, x1: g.x0, tab: g.x0 - p.x1 > Z * 3.2 }; at.set(sp, i - .5); if (a === b) { a.g.push(sp); a.g.sort((u, v) => at.get(u) - at.get(v)); } else extra.push({ g: [sp], x0: sp.x0, x1: sp.x1 }); }
  const mid = q => (q.x0 + q.x1) / 2; // such a gap belongs where the pieces on one side end and those on the other side begin
  for (const e of extra) { const c = mid(e); let best = 0, bv = -1; for (let i = 0; i <= list.length; i++) { let v = 0; for (let k = 0; k < list.length; k++) v += (mid(list[k]) > c) === (k < i) ? 1 : -1; if (Math.abs(v) > bv) { bv = Math.abs(v); best = i; } } list.splice(best, 0, e); }
  for (const q of list) { const t = q.g.map(g => g.ch).join(''); q.d = /[\p{L}]/u.test(t) ? AR.test(t.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, '')) ? 'R' : 'L' : /\d|[\u0660-\u0669]/.test(t) ? 'L' : null; }
  const any = list.some(q => q.d === 'R'), solid = list.filter(q => q.g.some(g => g.ch.trim())), L0 = gs[0].x0, R0 = Math.max(...gs.map(g => g.x1)), f = solid[0]; let rtl;
  if (solid.length < 2) rtl = any || RTLDOC && PW - R0 < L0 && PW - R0 < PW * .3;
  else if (f.x1 > R0 - Z * .4 && f.x0 > L0 + Z * .4) rtl = true; else if (f.x0 < L0 + Z * .4) rtl = false; else rtl = any && RTLDOC;
  const arabicMark = q => /[،؛؟]/.test(q.g.map(g => g.ch).join('')), put = (l, dirs) => { const out = []; l.forEach((q, n) => { const d = dirs[n], g = d === 'R' ? [...q.g].reverse() : q.g.slice(); if (d === 'R') for (let i = 0; i < g.length; i++) if (DIG.test(g[i].ch)) { let j = i; while (j + 1 < g.length && DIG.test(g[j + 1].ch)) j++; g.splice(i, j - i + 1, ...g.slice(i, j + 1).reverse()); i = j; }
      for (const x of g) out.push({ ...x, at: at.get(x), dir: d, ch: d === 'R' && MIRROR[x.ch] ? MIRROR[x.ch] : x.ch }); }); const cut = []; while (out[0]?.ch === ' ') cut.push(out.shift()); while (out.at(-1)?.ch === ' ') cut.push(out.pop()); if (out.length) { const a = Math.min(...out.map(g => g.at)), z = Math.max(...out.map(g => g.at)); out.lost = cut.some(g => g.at > a && g.at < z); } return out; };
  // a piece without letters takes the direction in which the line is moving; where it turns back, a piece of the other direction begins or ends
  const dirs = list.map((q, i) => { if (q.d) return q.d; if (arabicMark(q)) return 'R'; const p = list[i - 1], n = list[i + 1], v = (p ? Math.sign(mid(p) - mid(q)) : 0) + (n ? Math.sign(mid(q) - mid(n)) : 0); return v > 0 ? 'R' : v < 0 ? 'L' : p && n ? rtl ? 'L' : 'R' : rtl ? 'R' : 'L'; });
  // several readings can look the same on the page; the one that needs no direction marks is the one that was typed
  let first = null, strict = true; const cand = (l, d, base) => { const out = put(l, d); if (!sameAsPage(out, base)) return null; const c = { out, rtl: base, good: true }; first ??= c; return !(strict && out.lost) && natural(out, base, strict) && !/\(\) ?[A-Za-z]/.test(out.map(g => g.ch).join('')) ? c : null; };
  const order = (vis, dv, base) => { const idx = [...vis.keys()], lv = dv.map(d => base ? d === 'R' ? 1 : 2 : d === 'R' ? 1 : 0); for (let L = 2; L >= 1; L--) for (let i = 0; i < idx.length; i++) if (lv[idx[i]] >= L) { let j = i; while (j + 1 < idx.length && lv[idx[j + 1]] >= L) j++; idx.splice(i, j - i + 1, ...idx.slice(i, j + 1).reverse()); i = j; } return [idx.map(i => vis[i]), idx.map(i => dv[i])]; };
  const geo = (base, split) => { let vis = [...list].sort((a, b) => mid(a) - mid(b)); if (split) vis = vis.flatMap(q => q.d === 'R' ? [q] : pieces(q)); const dv = vis.map((q, i) => q.d || (arabicMark(q) ? 'R' : /^\(\)/.test(q.g.map(g => g.ch).join('')) && vis[i - 1]?.d === 'L' ? 'L' : null)), N = vis.length;
    for (let i = 0; i < N; i++) if (!dv[i]) { let j = i; while (j < N && !dv[j]) j++; const a = dv[i - 1], b = dv[j], v = a && a === b ? a : base ? 'R' : 'L'; for (let k = i; k < j; k++) dv[k] = v; i = j - 1; } return order(vis, dv, base); };
  const pieces = q => { const t = q.g.map(g => /[\p{L}\d]/u.test(g.ch)), a = t.indexOf(true), z = t.lastIndexOf(true); if (a < 0) return [q]; return [[q.g.slice(0, a), null], [q.g.slice(a, z + 1), q.d], [q.g.slice(z + 1), null]].filter(x => x[0].length).map(([g, d]) => ({ g, d, x0: g[0].x0, x1: g.at(-1).x1 })); };
  const all = gs.map(g => g.ch === FILL ? '' : g.ch).join(''), nA = (all.match(/[\u0620-\u064A]/g) || []).length, nL = (all.match(/[A-Za-z]/g) || []).length; if (any && RTLDOC && nA >= nL * .4) rtl = true;
  const bases = any && !rtl ? [false, true] : [rtl];
  // code and lists inside an Arabic line, such as ['a', 'b'] or text.split(), read left to right as one piece
  const flat = list.flatMap(q => q.g.map(g => ({ g, q }))).sort((a, b) => at.get(a.g) - at.get(b.g)), str = flat.map(x => x.g.ch.length === 1 ? x.g.ch : 'ـ').join(''), code = new Uint8Array(str.length);
  if (any) for (const re of [/[\[{][^\[\]{}\u0600-\u06FF]*[\]}]/g, /"[^"\u0600-\u06FF]*[A-Za-z][^"\u0600-\u06FF]*"/g, /[A-Za-z_.]\([^()\u0600-\u06FF]*\)/g, /\([^()\u0600-\u06FF]*[A-Za-z][^()\u0600-\u06FF]*[!'"=][^()\u0600-\u06FF]*\)/g]) for (const m of str.matchAll(re)) code.fill(1, m.index, m.index + m[0].length);
  if (code.includes(1)) { for (let i = 1; i < code.length; i++) if (code[i] && !code[i - 1] && /[A-Za-z0-9_.]/.test(str[i]) && /[A-Za-z0-9_.]/.test(str[i - 1])) { let k = i - 1; while (k >= 0 && /[A-Za-z0-9_.]/.test(str[k])) code[k--] = 1; }
    const parts = []; flat.forEach((x, i) => { const l = parts.at(-1); if (l && l.c === code[i] && (code[i] || l.q === x.q)) l.g.push(x.g); else parts.push({ c: code[i], q: x.q, g: [x.g] }); });
    const vis = parts.flatMap(p => { const it = { g: p.g, d: p.c ? 'L' : p.q.d && p.g.some(g => /[\p{L}\d]/u.test(g.ch)) ? p.q.d : null, x0: p.g[0].x0, x1: p.g.at(-1).x1, c: p.c }; return it.c || it.d !== 'L' ? [it] : pieces(it); }), dv = vis.map(q => q.d || (arabicMark(q) ? 'R' : null)), N = vis.length;
    for (let i = 0; i < N; i++) if (!dv[i]) { let j = i; while (j < N && !dv[j]) j++; const a = dv[i - 1], b = dv[j], v = a && a === b && !(vis[i - 1].c || vis[j]?.c) ? a : rtl ? 'R' : 'L'; for (let k = i; k < j; k++) dv[k] = v; i = j - 1; }
    const out = put(...order(vis, dv, rtl)); if (sameAsPage(out, rtl)) return { out, rtl, good: true }; }
  for (strict of [true, false]) for (const b of new Set(bases)) { const c = cand(list, dirs, b) || cand(...geo(b), b) || cand(...geo(b, true), b); if (c) return c; } // first pass: the spaces must fall in their places too
  return first || { out: put(...geo(rtl)), rtl, good: false };
}
const shownAs = (chars, rtl) => { const t = chars.join(''), e = bidi.getEmbeddingLevels(t, rtl ? 'rtl' : 'ltr'), L = []; let u = 0; for (const c of chars) { L.push(e.levels[u]); u += c.length; } const k = [...L.keys()]; for (let m = Math.max(...L, 1); m >= 1; m--) for (let i = 0; i < k.length; i++) if (L[k[i]] >= m) { let j = i; while (j + 1 < k.length && L[k[j + 1]] >= m) j++; k.splice(i, j - i + 1, ...k.slice(i, j + 1).reverse()); i = j; } return k; };
function natural(out, rtl, strict) { const k = shownAs(out.map(g => g.ch[0] || ' '), rtl).map(i => out[i]).filter(g => strict || g.ch.trim()); for (let i = 1; i < k.length; i++) if (k[i].at < k[i - 1].at) return false; return true; }
// levels: right-to-left paragraph = 1, its left-to-right pieces = 2; left-to-right paragraph = 0, its right-to-left pieces = 1
function sameAsPage(out, rtl) {
  const u = out.map(g => ({ at: g.at, l: rtl ? g.dir === 'R' ? 1 : 2 : g.dir === 'R' ? 1 : 0, sp: g.ch === ' ', dig: g.dir === 'R' && DIG.test(g.ch) })); for (const x of u) if (x.dig) x.l = 2;
  for (let L = 2; L >= 1; L--) for (let i = 0; i < u.length; i++) if (u[i].l >= L) { let j = i; while (j + 1 < u.length && u[j + 1].l >= L) j++; u.splice(i, j - i + 1, ...u.slice(i, j + 1).reverse()); i = j; }
  const v = u.filter(x => !x.sp); for (let i = 1; i < v.length; i++) if (v[i].at < v[i - 1].at) return false; return true;
}
// Plain text has no direction settings, so where its default order would differ from the page, invisible direction marks hold it
export function marked(runs, rtl) {
  const parts = []; for (const r of runs) { const l = parts.at(-1); if (l && l.d === r.dir) l.t += r.text; else parts.push({ d: r.dir, t: r.text }); } if (parts.some(p => !p.d)) return runs.map(r => r.text).join('');
  const lv = []; for (const p of parts) for (const c of p.t) lv.push(rtl ? p.d === 'R' ? DIG.test(c) ? 2 : 1 : 2 : p.d === 'R' ? 1 : 0);
  const order = (t, L) => { const k = [...L.keys()]; for (let m = Math.max(...L, 1); m >= 1; m--) for (let i = 0; i < k.length; i++) if (L[k[i]] >= m) { let j = i; while (j + 1 < k.length && L[k[j + 1]] >= m) j++; k.splice(i, j - i + 1, ...k.slice(i, j + 1).reverse()); i = j; } return k; };
  const plain = parts.map(p => p.t).join(''), chars = [...plain], want = order(plain, lv).filter(i => chars[i].trim()).map(i => i).join();
  const shown = (t, skip) => { const e = bidi.getEmbeddingLevels(t, rtl ? 'rtl' : 'ltr'), L = [], id = []; let u = 0, n = 0; for (const c of t) { if (!skip.test(c)) { L.push(e.levels[u]); id.push(n++); } u += c.length; } return order(t, L).filter(i => chars[i].trim()).join(); };
  if (shown(plain, /[\u200e\u200f]/) === want) return plain;
  const t = parts.map(p => { const m = p.d === 'R' ? '\u200f' : '\u200e', a = p.t.trimStart()[0], z = p.t.trimEnd().at(-1), weak = c => c && !/\p{L}/u.test(c); return (weak(a) ? m : '') + p.t + (weak(z) ? m : ''); }).join('');
  marked.n = (marked.n || 0) + 1; if (shown(t, /[\u200e\u200f]/) !== want) (marked.bad ??= []).push(plain); return t;
}
function makeSeg(gs) {
  while (gs.length && gs[0].ch.trim() === '') gs.shift();
  while (gs.length && gs[gs.length - 1].ch.trim() === '') gs.pop();
  if (!gs.length) return null;
  let a = 0, l = 0; for (const g of gs) { for (const c of g.ch) { if (AR.test(c)) a++; if (LAT.test(c)) l++; } }
  const edge = gs.findLast(g => AR.test(g.ch) || LAT.test(g.ch)), rtl = a > 0 && (a >= l * 0.4 || RTLDOC && AR.test(edge.ch)), runs = [];
  const dr = drawnOrder(gs), use = dr && (dr.good || gs.length > 1 && RTLDOC && SPACED) ? dr : null; audit.lines++; if (dr?.good) audit.ok++; else audit.bad.push(dr ? dr.out.map(g => g.ch).join('') : gs.map(g => g.ch).join(''));
  for (const g of use ? use.out : logical(gs, rtl)) {
    const r = runs[runs.length - 1], s = Math.round(g.size * 2) / 2;
    if (g.ch === FILL) continue; if (g.tab) { if (r?.text.endsWith(' ')) r.text = r.text.trimEnd(); runs.push({ text: '\t', size: Math.round(g.size * 2) / 2, bold: g.bold, ital: g.ital, col: g.col, dir: g.dir }); continue; } if (g.ch === ' ' && r?.text === '\t') continue; if (g.ch === ' ' && r?.text.endsWith(' ')) continue;
    if (r && r.text !== '\t' && (g.ch === ' ' || (r.size === s && r.bold === g.bold && r.ital === g.ital && r.col === g.col)) && r.dir === g.dir) r.text += g.ch;
    else runs.push({ text: g.ch, size: s, bold: g.bold, ital: g.ital, col: g.col, dir: g.dir });
  }
  for (const r of runs) r.text = lamAlef(r.text);
  return { gs, x0: gs[0].x0, x1: Math.max(...gs.map(g => g.x1)), rtl: use ? use.rtl : rtl, runs, text: runs.map(r => r.text).join('').replace(/\s+/g, ' ').trim() };
}
// "words only": no bullets, arrows, icons or page numbers, and every printed line stays a line of its own
const ICON = /^(?:[\u2022\u2023\u2043\u204C\u204D\u2190-\u21FF\u2219\u25A0-\u25FF\u2600-\u27BF\u27F0-\u27FF\u2900-\u297F\u2B00-\u2BFF]|(?![©®™])\p{Extended_Pictographic})+$/u;
const tidy = p => { const hasA = p.lines.some(l => l.segs.some(s => /\p{L}/u.test(s.text))), num = l => hasA && l.segs.length === 1 && /^[-–\s]*[\d\u0660-\u0669]{1,4}[-–\s]*$/.test(l.segs[0].text) && (l.y > p.h * .88 || l.y < p.h * .08);
  const keep = p.lines.filter(l => !num(l)), ys = new Set(p.lines.filter(num).map(l => l.y)); return { ...p, lines: keep, images: [], blocks: p.blocks.filter(b => !ys.has(b.y)) }; };
let RTLDOC = false, LINES = false, SPACED = false, PW = 0;
export const audit = { lines: 0, ok: 0, bad: [] };
// some PDF makers write the lam-alef ligature alef-first ("اإلنجليزية", "االقتصاد"); those letter pairs never occur in real words
export const lamAlef = t => t.replace(/\u0627([\u0625\u0623\u0622\u0627])\u0644/g, '\u0627\u0644$1').replace(/(?<![\u0621-\u064A])((?![وف][بكل])[\u0621-\u064A]{2,})\u0627\u0644(?=\u0644)/g, '$1\u0644\u0627');
export function readPage(page, words) {
  const b = page.getBounds(), { glyphs, images, rules } = collect(page); for (const q of rules) { const [d, e] = q.h ? [b[1], b[0]] : [b[0], b[1]]; q.p -= d; q.a -= e; q.b -= e; }
  for (const g of glyphs) { g.x0 -= b[0]; g.x1 -= b[0]; g.y -= b[1]; }
  for (const i of images) { i.x -= b[0]; i.y -= b[1]; }
  const fixed = pairs(glyphs); let gl = fixed.glyphs; if (words) { const tx = gl.filter(g => /[\p{L}\d]/u.test(g.ch)), near = (g, s) => tx.some(t => Math.abs(t.y - g.y) < g.size * .4 && (s < 0 ? g.x0 - t.x1 : t.x0 - g.x1) > -2 && (s < 0 ? g.x0 - t.x1 : t.x0 - g.x1) < g.size * 1.6); gl = gl.filter(g => !g.ding && (!ICON.test(g.ch.trim()) || /[\u2190-\u21FF]/.test(g.ch) && near(g, -1) && near(g, 1))); } // an arrow between two words (cars → car) is part of the text
  const drawn = gl.filter(g => g.ch === ' ').length, solid = gl.length - drawn; SPACED = drawn > solid * .06;
  let a = 0, l = 0; for (const g of gl) { if (AR.test(g.ch)) a++; else if (LAT.test(g.ch)) l++; } RTLDOC = a > l; LINES = !!words; PW = b[2] - b[0];
  const raw = withTables(gl, images, rules, b[2] - b[0], b[3] - b[1]); LINES = false; const out = words ? tidy(raw) : raw; out.bad = fixed.bad; if (words) { out.pics = whole(page, images, b, gl).filter(i => Math.max(i.w, i.h) >= 75 && Math.min(i.w, i.h) >= 18); if (images.length || images.bg) out.images.bg = true; } return out;
}
// A diagram built from several small pictures is taken as one picture, the way the page shows it
function whole(page, images, b, glyphs) {
  const on = i => glyphs.filter(g => g.ch.trim() && g.x0 > i.x && g.x1 < i.x + i.w && g.y > i.y && g.y < i.y + i.h).length, small = i => i.w * i.h < 14000;
  images = images.filter((i, k) => !images.slice(0, k).some(o => Math.abs(o.x - i.x) < 10 && Math.abs(o.y - i.y) < 10 && Math.abs(o.w - i.w) < 10 && Math.abs(o.h - i.h) < 10 && o.png.equals(i.png))); // drawn twice on the same spot
  images = images.filter(i => !(i.h < 60 && i.png.length < i.px * .05 && on(i) > 1)); // an empty frame behind text
  const g = []; for (const i of images) { let n = { x: i.x, y: i.y, r: i.x + i.w, t: i.y + i.h, l: [i] }; for (let again = true; again;) { again = false; for (const o of g) { const m = small(i) && o.l.some(small) ? 60 : 12; if (n.x < o.r + m && o.x < n.r + m && n.y < o.t + m && o.y < n.t + m) { g.splice(g.indexOf(o), 1); n = { x: Math.min(n.x, o.x), y: Math.min(n.y, o.y), r: Math.max(n.r, o.r), t: Math.max(n.t, o.t), l: [...o.l, ...n.l] }; again = true; break; } } } g.push(n); }
  return g.flatMap(c => { if (c.l.filter(small).length < 3 && !(c.l.length === 1 && on(c.l[0]) > 2)) return c.l; const s = 200 / 72, q = [Math.floor((c.x + b[0] - 3) * s), Math.floor((c.y + b[1] - 3) * s), Math.ceil((c.r + b[0] + 3) * s), Math.ceil((c.t + b[1] + 3) * s)];
    try { const px = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, q, false); px.clear(255); const d = new mupdf.DrawDevice(mupdf.Matrix.identity, px); page.run(d, mupdf.Matrix.scale(s, s)); d.close(); const png = Buffer.from(px.asPNG()); px.destroy(); return [{ png, x: c.x, y: c.y, w: c.r - c.x, h: c.t - c.y }]; } catch { return c.l; } });
}
const MARK = /^\p{M}+$/u;
// Vowel signs are drawn with their own offsets, sometimes on another baseline: give each one to the letter under it
function marks(glyphs) {
  const base = glyphs.filter(g => g.ch.trim() && !MARK.test(g.ch)), keep = [];
  for (const g of glyphs) {
    if (!MARK.test(g.ch)) { keep.push(g); continue; }
    const c = (g.x0 + g.x1) / 2; let best = null, d = 1e9;
    for (const b of base) { if (g.y - b.y > b.size * (/[\u0650\u064D]/.test(g.ch) ? .8 : .3) || b.y - g.y > b.size * .9 || !AR.test(b.ch)) continue;
      const out = c < b.x0 ? b.x0 - c : c > b.x1 ? c - b.x1 : 0, near = g.seq === undefined ? 0 : Math.min(3, Math.abs(b.seq - g.seq)) * g.size * .12; // the letter drawn next to it wins a tie
      const left = g.seq !== undefined && b.x1 <= c + g.size * .02 ? g.size * .22 : 0; // right to left: a sign follows its letter, so the one on the right is the owner
      const v = out + near + left + Math.abs(b.y - g.y) * .3; if (v < d) { d = v; best = b; } }
    if (best && d < g.size) (best.mk ??= []).push(g); else keep.push(g);
  }
  for (const b of base) if (b.mk) { // on a ligature (لاً) the sign belongs to the letter at its place
    const L = [...b.ch], at = L.map(() => ''); for (const m of b.mk.sort((p, q) => (q.ch === 'ّ') - (p.ch === 'ّ'))) { const f = (b.x1 - (m.x0 + m.x1) / 2) / Math.max(.1, b.x1 - b.x0); at[Math.max(0, Math.min(L.length - 1, Math.floor(f * L.length)))] += m.ch; }
    b.ch = L.map((c, i) => c + at[i]).join(''); delete b.mk; }
  return keep;
}
// Two text boxes side by side are read one after the other; a table (rows that line up on both sides) is left alone
function columns(glyphs, w, read) { // read: lines come from a page picture, where two columns usually share their baselines
  const rows = []; for (const g of glyphs.filter(g => g.ch.trim()).sort((p, q) => p.y - q.y)) { const r = rows.at(-1); if (r && Math.abs(r.y - g.y) < g.size * .35) r.g.push(g); else rows.push({ y: g.y, size: g.size, g: [g] }); }
  let best = null; const N = Math.ceil(w) + 1;
  for (let i = 0; i < rows.length; i++) { const used = new Uint8Array(N);
    for (let j = i; j < rows.length; j++) { for (const g of rows[j].g) used.fill(1, Math.max(0, Math.floor(g.x0)), Math.max(0, Math.ceil(g.x1) + 1));
      if (j - i < 4) continue; const a = used.indexOf(1), z = used.lastIndexOf(1); let gx = 0, gw = 0;
      for (let x = a, s = -1; x <= z; x++) { if (!used[x]) { if (s < 0) s = x; } else { if (s >= 0 && x - s > gw && s - a > w * .15 && z - x > w * .15) { gw = x - s; gx = (x + s) / 2; } s = -1; } }
      if (gw < rows[i].size * 1.2) { if (used.subarray(a, z).indexOf(0) < 0) break; continue; }
      let L = 0, R = 0, both = 0; for (const r of rows.slice(i, j + 1)) { const l = r.g.find(g => g.x1 <= gx), q = r.g.find(g => g.x0 >= gx); if (l) L++; if (q) R++; if (l && q && Math.abs(l.y - q.y) < r.size * .08) both++; } // only true table rows share a baseline
      const lr = [], rr = []; for (const r of rows.slice(i, j + 1)) { const l = r.g.find(g => g.x1 <= gx), q = r.g.find(g => g.x0 >= gx); if (l) lr.push(l.y); if (q) rr.push(q.y); } const few = lr.length < rr.length ? lr : rr, many = few === lr ? rr : lr, beside = few.filter(y => many.some(v => Math.abs(v - y) < rows[i].size * .95)).length; // lines that only alternate left and right are one column
      if (L < 3 || R < 3 || !read && (both > Math.min(L, R) * .5 || beside < few.length * .6)) continue; if (!best || j - i > best.n) best = { n: j - i, y0: rows[i].y - rows[i].size * .6, y1: rows[j].y + rows[j].size * .5, x: gx }; } }
  return best;
}
function borders(rules) {
  const H = rules.filter(r => r.h), V = rules.filter(r => !r.h), used = new Set(), out = [], uniq = l => l.sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 4);
  for (const h0 of H) { if (used.has(h0)) continue; const hs = new Set([h0]), vs = new Set(); for (let grew = true; grew;) { grew = false;
      for (const v of V) if (!vs.has(v) && [...hs].some(h => v.p > h.a - 4 && v.p < h.b + 4 && v.a < h.p + 4 && v.b > h.p - 4)) { vs.add(v); grew = true; }
      for (const h of H) if (!hs.has(h) && ([...vs].some(v => v.p > h.a - 4 && v.p < h.b + 4 && v.a < h.p + 4 && v.b > h.p - 4) || [...hs].some(q => Math.abs(q.p - h.p) < 2 && h.a < q.b + 4 && h.b > q.a - 4))) { hs.add(h); grew = true; } }
    hs.forEach(h => used.add(h)); const ys = uniq([...hs].map(h => h.p)), xs = uniq([...vs].map(v => v.p)); if (xs.length >= 3 && ys.length >= 3 && xs.length < 30 && ys.length < 120) out.push({ xs, ys, hs: [...hs], vs: [...vs] }); }
  return out;
}
function withTables(glyphs, images, rules, w, h) {
  const tabs = []; let rest = glyphs;
  for (const t of borders(rules)) { const { xs, ys } = t, R = ys.length - 1, C = xs.length - 1, x0 = xs[0], x1 = xs[C], y0 = ys[0], y1 = ys[R], c = g => (g.x0 + g.x1) / 2, inside = rest.filter(g => c(g) > x0 && c(g) < x1 && g.y > y0 && g.y < y1 + 2); if (inside.filter(g => g.ch.trim()).length < 4) continue;
    const up = [...Array(R * C).keys()], find = i => up[i] === i ? i : (up[i] = find(up[i])), id = (r, k) => r * C + k, cover = (l, p, m) => l.some(q => Math.abs(q.p - p) < 4 && q.a < m && q.b > m);
    for (let r = 0; r < R; r++) for (let k = 0; k < C; k++) { const mx = (xs[k] + xs[k + 1]) / 2, my = (ys[r] + ys[r + 1]) / 2; if (k + 1 < C && !cover(t.vs, xs[k + 1], my)) up[find(id(r, k + 1))] = find(id(r, k)); if (r + 1 < R && !cover(t.hs, ys[r + 1], mx)) up[find(id(r + 1, k))] = find(id(r, k)); }
    const cell = new Map(), row = (g) => { let r = 0; while (r < R - 1 && g.y - g.size * .3 > ys[r + 1]) r++; return r; }; for (const g of inside) { let k = 0; while (k < C - 1 && c(g) > xs[k + 1]) k++; const i = find(id(row(g), k)); (cell.get(i) || cell.set(i, []).get(i)).push(g); }
    const a = inside.filter(g => AR.test(g.ch)).length, rtl = a > 0 && (RTLDOC || a > inside.length / 3), grid = Array.from({ length: R }, () => Array(C).fill(null)), lines = [];
    for (const [i, gs] of cell) { const p = flow(marks(gs), [], w, h); if (!p.lines.length) continue; const ls = p.lines.map(l => { const o = l.segs.slice(); if (l.segs.filter(s => s.rtl).length * 2 >= l.segs.length) o.reverse(); return o; }).flat(), runs = []; ls.forEach((s, n) => { if (n) runs.push({ ...s.runs[0], text: ' ' }); runs.push(...s.runs); }); lines.push(...p.lines);
      grid[Math.floor(i / C)][i % C] = { runs, text: runs.map(r => r.text).join('').replace(/\s+/g, ' ').trim(), rtl: ls.filter(s => s.rtl).length * 2 >= ls.length }; }
    const keep = grid.filter(r => r.some(Boolean)), cols = [...Array(C).keys()].filter(k => keep.some(r => r[k])); if (keep.length < 2 || cols.length < 2) continue;
    let rows = keep.map(r => cols.map(k => r[k])), widths = cols.map(k => xs[k + 1] - xs[k]); if (rtl) { rows = rows.map(r => r.reverse()); widths = widths.reverse(); }
    const set = new Set(inside); rest = rest.filter(g => !set.has(g)); tabs.push({ type: 'table', drawn: true, y: y0, y2: y1, rtl, rows, widths, lines }); }
  const p = layout(rest, images, w, h); if (!tabs.length) return p; const bl = [...p.blocks];
  for (const t of tabs) { let i = bl.findIndex(b => b.y > t.y); if (i < 0) i = bl.length; bl.splice(i, 0, t); } return { ...p, blocks: bl, lines: [...p.lines, ...tabs.flatMap(t => t.lines)], cols: p.cols || true };
}
export function layout(glyphs, images, w, h, read) {
  glyphs = marks(glyphs);
  const c = glyphs.length && (glyphs[0].seq !== undefined || read) ? columns(glyphs, w, read) : null; if (!c) return flow(glyphs, images, w, h);
  const ar = glyphs.filter(g => AR.test(g.ch)).length, la = glyphs.filter(g => LAT.test(g.ch)).length, mid = g => g.y >= c.y0 && g.y <= c.y1, left = g => (g.x0 + g.x1) / 2 < c.x;
  const four = [glyphs.filter(g => g.y < c.y0), glyphs.filter(g => mid(g) && !left(g)), glyphs.filter(g => mid(g) && left(g)), glyphs.filter(g => g.y > c.y1)]; if (la > ar) [four[1], four[2]] = [four[2], four[1]];
  const ps = four.map(g => flow(g, [], w, h)); return { w, h, images, lines: ps.flatMap(p => p.lines), blocks: ps.flatMap(p => p.blocks), cols: true };
}
function flow(glyphs, images, w, h) {
  const rows = [];
  for (const g of glyphs.filter(g => g.ch).sort((p, q) => p.y - q.y)) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(r.y - g.y) < Math.min(r.size, g.size) * 0.35) { r.g.push(g); r.size = Math.max(r.size, g.size); } else rows.push({ y: g.y, size: g.size, g: [g] });
  }
  const lines = [];
  for (const r of rows) {
    r.g.sort((p, q) => p.x0 - q.x0 || p.x1 - q.x1);
    // Arabic letters overlap (في، ـًا), so inside one drawn run the drawing order decides, not the edges
    { const by = new Map(); for (const g of r.g) if (g.run !== undefined) (by.get(g.run) || by.set(g.run, []).get(g.run)).push(g);
      for (const l of by.values()) { if (l.length < 2) continue; const s = [...l].sort((p, q) => p.seq - q.seq); let up = 0; for (let i = 1; i < s.length; i++) up += Math.sign(s[i].x0 - s[i - 1].x0); if (up < 0) s.reverse(); const at = r.g.map((g, i) => g.run === l[0].run ? i : -1).filter(i => i >= 0); let ok = true; for (let i = 1; i < s.length; i++) if (s[i].x0 < s[i - 1].x0 - r.size * 1.2) ok = false; if (ok) at.forEach((i, n) => r.g[i] = s[n]); } }
    const seen = r.g.filter((g, i) => !(i && r.g[i - 1].ch === g.ch && g.ch !== ' ' && Math.abs(r.g[i - 1].x0 - g.x0) < 0.4)); // fake bold doubles
    const gaps = []; { let e = null; for (const g of seen) { if (g.ch.trim() === '') continue; if (e !== null && g.x0 - e > r.size * .15) gaps.push(g.x0 - e); e = Math.max(e ?? 0, g.x1); } gaps.sort((p, q) => p - q); } const wide = Math.max(r.size * 1.1, gaps.length > 3 ? gaps[gaps.length >> 1] * 2.4 : 0);
    const parts = [[]]; let end = null;
    for (const g of seen) {
      if (g.ch === ' ') { parts[parts.length - 1].push(g); continue; }
      if (end !== null && g.x0 - end > wide) parts.push([]);
      parts[parts.length - 1].push(g); end = Math.max(end ?? 0, g.x1);
    }
    let segs = parts.map(makeSeg).filter(Boolean);
    // a lone bullet belongs to the text beside it; it is not a table column
    if (segs.length > 1) { const bul = s => s.text.length === 1 && (s.gs[0].sym || !/[\p{L}\p{N}]/u.test(s.text)), rtl = segs.filter(s => s.rtl).length * 2 >= segs.filter(s => !bul(s)).length && segs.some(s => s.rtl); for (const i of [0, segs.length - 1]) { const b = segs[i], n = segs[i ? i - 1 : 1]; if (b && n && segs.length > 1 && bul(b) && (rtl ? i : !i)) { n.runs.unshift({ ...n.runs[0], text: '• ' }); n.text = '• ' + n.text; segs = segs.filter(x => x !== b); break; } } }
    if (segs.length) lines.push({ y: r.y, size: r.size, segs, all: LINES && SPACED && segs.length > 1 ? seen.slice() : null });
  }
  return { w, h, lines, images, blocks: blocks(lines) };
}
// Groups lines into paragraphs and tables
function blocks(lines) {
  const out = []; let i = 0;
  while (i < lines.length) {
    let j = i, multi = 0;
    while (j < lines.length && (lines[j].segs.length > 1 || (multi && lines[j + 1]?.segs.length > 1 && lines[j + 1].y - lines[j].y < lines[j].size * 3)) && (j === i || lines[j].y - lines[j - 1].y < Math.max(lines[j].size, 8) * 4)) { if (lines[j].segs.length > 1) multi++; j++; }
    if (multi >= 2) { const part = lines.slice(i, j), t = table(part); // without drawn borders each line stays a line
      if (!LINES || !part.some(l => l.all)) { out.push(t); i = j; continue; } }
    const L = lines[i].all ? { ...lines[i], segs: [makeSeg(lines[i].all)].filter(Boolean) } : lines[i]; if (L.segs.length) out.push({ type: 'line', y: L.y, line: L }); i++;
  }
  const res = [];
  for (const b of out) {
    const p = res[res.length - 1];
    if (b.type === 'line' && b.line.segs.length === 1 && p?.type === 'para') {
      const s = b.line.segs[0], l = p.last, gap = b.y - p.y2, sz = b.line.size;
      const sameEdge = p.bul && (s.rtl ? p.x1 - s.x1 > 0 && p.x1 - s.x1 < sz * 4 : s.x0 - p.x0 > 0 && s.x0 - p.x0 < sz * 4) ? true : s.rtl ? Math.abs(s.x1 - p.x1) < sz * 2 : Math.abs(s.x0 - p.x0) < sz * 2;
      const full = (l.x1 - l.x0) > 0.82 * p.maxw && (l.x1 - l.x0) > sz * 18;
      if (!LINES && !/^(?:•|[\p{L}\d]{1,2}\s?[)\-.–]\s)/u.test(s.text) && gap < sz * 1.9 && s.rtl === l.rtl && Math.abs(p.size - sz) < 0.6 && sameEdge && full) {
        p.runs.push({ ...s.runs[0], text: ' ' }, ...s.runs); p.y2 = b.y; p.last = s; p.maxw = Math.max(p.maxw, s.x1 - s.x0); continue;
      }
    }
    if (b.type === 'line') {
      const segs = b.line.segs, rtl = segs.filter(s => s.rtl).length * 2 >= segs.length && segs.some(s => s.rtl);
      const ord = rtl ? segs.slice().reverse() : segs, runs = [];
      ord.forEach((s, n) => { if (n) runs.push({ ...s.runs[0], text: '\t' }); runs.push(...s.runs); });
      const x0 = segs[0].x0, x1 = segs[segs.length - 1].x1;
      res.push({ type: segs.length === 1 ? 'para' : 'tabbed', y: b.y, y2: b.y, x0, x1, maxw: x1 - x0, size: b.line.size, rtl, runs, last: segs[0] });
    } else res.push(b);
  }
  return res;
}
function table(lines) {
  let cols = [];
  for (const s of lines.flatMap(l => l.segs).sort((a, b) => (a.x1 - a.x0) - (b.x1 - b.x0))) {
    const hit = cols.filter(c => s.x0 < c.x1 - 1 && s.x1 > c.x0 + 1);
    if (!hit.length) cols.push({ x0: s.x0, x1: s.x1 });
    else if (hit.length === 1) { hit[0].x0 = Math.min(hit[0].x0, s.x0); hit[0].x1 = Math.max(hit[0].x1, s.x1); }
  }
  cols.sort((a, b) => a.x0 - b.x0);
  const merged = []; for (const c of cols) { const l = merged[merged.length - 1]; if (l && c.x0 < l.x1) l.x1 = Math.max(l.x1, c.x1); else merged.push({ ...c }); }
  cols = merged;
  for (const l of lines) l.segs = l.segs.flatMap(s => { // a header cell glued to its neighbour is split at the column gap
    const hit = cols.filter(c => s.x0 < c.x1 - 1 && s.x1 > c.x0 + 1); if (hit.length < 2) return [s];
    const parts = [[]]; let n = 0;
    for (let i = 0; i < s.gs.length; i++) { const g = s.gs[i], a = hit[n], b = hit[n + 1];
      if (b && i && (g.x0 + s.gs[i - 1].x1) / 2 > a.x1 - g.size * 0.6 && (s.gs[i - 1].ch === ' ' || g.x0 - s.gs[i - 1].x1 > g.size * 0.17) && (g.x0 + s.gs[i - 1].x1) / 2 < b.x0 + g.size * 0.6) { parts.push([]); n++; }
      parts[parts.length - 1].push(g); }
    return n === hit.length - 1 ? parts.map(makeSeg).filter(Boolean) : [s]; });
  const segs = lines.flatMap(l => l.segs), rtl = segs.filter(s => s.rtl).length > segs.filter(s => /[A-Za-z]/.test(s.text) && !s.rtl).length;
  const rows = lines.map(l => { const r = cols.map(() => null);
    for (const s of l.segs) { let k = 0, best = -1e9; cols.forEach((c, n) => { const o = Math.min(s.x1, c.x1) - Math.max(s.x0, c.x0); if (o > best) { best = o; k = n; } });
      if (r[k]) r[k] = rtl ? { ...s, text: s.text + ' ' + r[k].text, runs: [...s.runs, { ...s.runs[0], text: ' ' }, ...r[k].runs] } : { ...r[k], text: r[k].text + ' ' + s.text, runs: [...r[k].runs, { ...s.runs[0], text: ' ' }, ...s.runs] }; else r[k] = s; }
    return rtl ? r.reverse() : r; });
  const widths = cols.map((c, n) => (cols[n + 1]?.x0 ?? c.x1 + 8) - c.x0); if (rtl) widths.reverse();
  return { type: 'table', y: lines[0].y, rtl, rows, widths };
}
export function renderPng(page, dpi) {
  const s = dpi / 72, px = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false, true);
  const out = Buffer.from(px.asPNG()); px.destroy?.(); return out;
}
// the same clean-up for pages read with OCR
export function onlyWords(p) { const bare = t => t.replace(/^\s*(?:[\u2022\u2023\u2043\u2190-\u21FF\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF]\s*)+/u, ''); for (const l of p.lines) for (const s of l.segs) { s.runs = s.runs.map((r, i) => i ? r : { ...r, text: bare(r.text) }); s.text = bare(s.text); } const lines = p.lines.map(l => ({ ...l, segs: l.segs.filter(s => s.text) })).filter(l => l.segs.length); LINES = true; const b = blocks(lines); LINES = false; return { ...tidy({ ...p, lines, blocks: b }), ocr: p.ocr }; }
