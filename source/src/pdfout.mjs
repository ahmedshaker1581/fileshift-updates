// PDF -> Word / Excel / PowerPoint / HTML / text
import crypto from 'crypto'; import * as D from 'docx'; import XLSX from 'xlsx'; import PptxGenJS from 'pptxgenjs';
import { openPdf, prepare, readPage, renderPng, clean, onlyWords, marked } from './pdfread.mjs';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function pages(buf, progress, words, how) { // how: 'all' reads every page as a picture, 'none' never does // a page with no text layer is a scan: it is read with OCR
  const d = openPdf(buf), n = d.countPages(), out = []; let ocr = null;
  const render = i => dpi => { const pg = d.loadPage(i); try { return renderPng(pg, dpi); } finally { pg.destroy(); } };
  try { for (let i = 0; i < n; i++) { prepare(d, i); const pg = d.loadPage(i); let p; try { p = readPage(pg, words); } finally { pg.destroy(); } const pic = p.images.length || p.images.bg; if (how === 'all' || how !== 'none' && (!p.lines.length && pic || p.bad > 4 || garbled(p))) { ocr ??= await (await import('./ocr.mjs')).open(); const r = await ocr.read(render(i)(300), p.w, p.h); if (r.lines.length) p = words ? onlyWords({ ...r, ocr: true }) : { ...r, ocr: true }; } delete p.images.bg; for (const l of p.lines) for (const s of l.segs) delete s.gs; out.push({ ...p, render: render(i) }); if (i % 20 === 19) clean(); progress?.((i + 1) / n * .95, `صفحة ${i + 1} من ${n}`); if (i % 4 === 3) await new Promise(setImmediate); } } finally { await ocr?.close(); }
  if (words) place(out); return out;
}
// Pictures inside the text: a logo repeated over the pages is decoration; every other picture goes after the lines it sits beside, before the lines under it
function place(ps) {
  const seen = new Map(), key = i => i.key ??= crypto.createHash('md5').update(i.png).digest('hex'); let no = 0;
  for (const p of ps) for (const k of new Set((p.pics || []).map(key))) seen.set(k, (seen.get(k) || 0) + 1);
  for (const p of ps) { const l = p.ocr || !p.lines.length ? [] : (p.pics || []).filter(i => seen.get(key(i)) <= Math.max(3, ps.length * .1)).sort((a, b) => Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x); delete p.pics; if (!l.length) continue;
    const at = l.map(i => { let n = 0; p.blocks.forEach((b, k) => { if (b.y <= i.y + i.h) n = k + 1; }); return n; }), bl = [];
    p.blocks.forEach((b, k) => { l.forEach((i, j) => { if (at[j] === k) bl.push({ type: 'pic', ...i, no: ++no }); }); bl.push(b); }); l.forEach((i, j) => { if (at[j] === p.blocks.length) bl.push({ type: 'pic', ...i, no: ++no }); }); p.blocks = bl; }
}
const hasText = ps => ps.some(p => p.lines.length);
const cellVal = t => /^-?[\d,]*\.?\d+$/.test(t) && !/^0\d/.test(t) && t.replace(/\D/g, '').length < 16 ? Number(t.replace(/,/g, '')) : t;

// Arabic written by some Word versions (justified text with stretched letters) comes out of the file with the
// stretch marks turned into extra letters (دراسدة، التتدين، أشاالا); such pages are read from their picture instead
const AR = /[\u0621-\u064A]{2,}/g;
function garbled(p) { let w = 0, b = 0; for (const l of p.lines) for (const sg of l.segs) for (const x of (sg.runs || []).map(r => r.text || '').join('').match(AR) || []) { w++; if (/([\u0621-\u064A])\1/.test(x.replace(/لل/g, '')) || /\u0627\u0627/.test(x)) b++; } return w >= 40 && b / w > .18; }
export async function toDocx(buf, progress, words, how) {
  const ps = await pages(buf, progress, words, how), K = words ? .8 : 1, scan = !hasText(ps);
  const one = (r, ar) => new D.TextRun({ text: r.text, size: Math.round(r.size * 2 * K), sizeComplexScript: Math.round(r.size * 2 * K), bold: r.bold, boldComplexScript: r.bold, italics: r.ital, color: words || r.col === 'FFFFFF' ? undefined : r.col, rightToLeft: ar || undefined, language: ar ? { value: 'ar-SA', bidirectional: 'ar-SA' } : { value: 'en-US' }, font: 'Arial' });
  // English stays a real English run (left to right, English language) even inside an Arabic line, so typing next to it continues in English
  const run = rtl => r => { if (r.dir) return [one(r, r.dir === 'R')]; const ar = /[\u0590-\u08FF]/.test(r.text); if (!rtl && !ar) return [one(r, false)]; return (r.text.match(/[A-Za-z\u00C0-\u024F](?:[^\u0590-\u08FF()\[\]«»"،؛؟]*[A-Za-z0-9\u00C0-\u024F+#])?|(?:(?![A-Za-z\u00C0-\u024F])[\s\S])+/g) || [r.text]).map(t => one({ ...r, text: t }, !/^[A-Za-z\u00C0-\u024F]/.test(t))); };
  const sections = ps.map((p, pi) => {
    const L = [], R = []; for (const l of p.lines) { L.push(l.segs[0].x0); R.push(l.segs[l.segs.length - 1].x1); }
    const ml = words ? 24 : scan ? 0 : Math.min(90, Math.max(20, Math.min(...L, 72))), mr = words ? 24 : scan ? 0 : Math.min(90, Math.max(20, p.w - Math.max(...R, p.w - 72)));
    const tw = v => Math.round(v * 20), width = p.w - ml - mr, children = [];
    const pic = (png, w, h, x) => { const k = Math.min(1, width / w, (p.h - (scan ? 2 : 80)) / h); const c = x + w / 2;
      return new D.Paragraph({ alignment: Math.abs(c - p.w / 2) < p.w * .08 ? D.AlignmentType.CENTER : undefined, children: [new D.ImageRun({ type: 'png', data: png, transformation: { width: w * k * 96 / 72, height: h * k * 96 / 72 } })] }); };
    const items = [...p.blocks.map(b => ({ y: b.y, b })), ...p.images.filter(i => !(p.lines.length && i.w > p.w * .95 && i.h > p.h * .95)).map(i => ({ y: i.y + 4, i }))].sort((a, b) => a.y - b.y);
    if (!p.lines.length) children.push(pic(p.render(200), p.w, p.h, 0));
    let py = null; if (p.lines.length) for (const { b, i } of p.cols ? [...p.blocks.map(b => ({ b })), ...items.filter(x => x.i)] : items) {
      if (i) { children.push(pic(i.png, i.w, i.h, i.x)); continue; }
      if (b.type === 'pic') { const all = p.blocks.filter(x => x.type === 'pic').reduce((a, x) => a + x.h * Math.min(1, width / x.w) + 6, 0), text = p.lines.reduce((a, l) => a + l.size * K * 1.55 * Math.max(1, Math.ceil(l.segs.reduce((n, s) => n + s.text.length, 0) * l.size * K * .5 / width)), 0), k = Math.min(1, width / b.w, Math.max(p.h - 105 - text * 1.08, p.h * .45) / all);
        children.push(new D.Paragraph({ pageBreakBefore: py === null && pi > 0 || undefined, alignment: D.AlignmentType.CENTER, spacing: { before: 60, after: 60 }, children: [new D.ImageRun({ type: 'png', data: b.png, transformation: { width: b.w * k * 96 / 72, height: b.h * k * 96 / 72 }, altText: { name: 'صورة ' + b.no, title: 'صورة ' + b.no, description: 'صورة ' + b.no } })] })); py ??= b.y; continue; }
      if (b.type === 'table') {
        const sum = b.widths.reduce((a, c) => a + c, 0), ws = b.widths.map(w => tw(w / sum * Math.min(width, sum * 1.1)));
        children.push(new D.Table({ visuallyRightToLeft: b.rtl, columnWidths: ws, width: { size: ws.reduce((a, c) => a + c, 0), type: D.WidthType.DXA }, rows: b.rows.map(r => new D.TableRow({ cantSplit: true, children: r.map((c, n) => new D.TableCell({ width: { size: ws[n], type: D.WidthType.DXA }, margins: { left: 70, right: 70 }, children: [new D.Paragraph({ bidirectional: b.rtl || c?.rtl || undefined, children: c ? c.runs.flatMap(run(c.rtl)) : [] })] })) })) }), new D.Paragraph({ spacing: { after: 0 }, children: [] }));
        continue;
      }
      const mid = (b.x0 + b.x1) / 2, narrow = b.x1 - b.x0 < width * .85, centered = b.type === 'para' && narrow && Math.abs(mid - (ml + width / 2)) < width * .03;
      const farEdge = b.type === 'para' && narrow && !centered && (b.rtl ? b.x0 - ml < width * .03 : p.w - mr - b.x1 < width * .03);
      children.push(new D.Paragraph({ bidirectional: b.rtl || undefined, pageBreakBefore: words && py === null && pi > 0 || undefined, alignment: words ? (b.rtl ? undefined : D.AlignmentType.LEFT) : centered ? D.AlignmentType.CENTER : farEdge ? D.AlignmentType.END : D.AlignmentType.START, spacing: words ? { line: 310, lineRule: D.LineRuleType.AUTO, after: 0, before: py !== null && b.y - py > b.size * 2.15 ? 100 : 0 } : { after: 100 },
        tabStops: b.type === 'tabbed' ? [{ type: D.TabStopType.END, position: tw(width) }] : undefined, children: b.runs.flatMap(r => r.text === '\t' ? new D.TextRun({ children: [new D.Tab()] }) : run(b.rtl)(r)) })); py = b.y2 ?? b.y;
    }
    return { properties: { page: { size: { width: tw(p.w), height: tw(p.h) }, margin: { left: tw(ml), right: tw(mr), top: tw(scan ? 0 : 45), bottom: tw(scan ? 0 : 36), header: 0, footer: 0 } } }, children };
  });
  // one section with page breaks: some viewers (Quick Look, Pages) draw a section break as a small box
  if (words && sections.length > 1 && ps.every(p => p.lines.length && p.w === ps[0].w && p.h === ps[0].h)) sections.splice(0, sections.length, { properties: sections[0].properties, children: sections.flatMap(x => x.children) });
  return Buffer.from(await D.Packer.toBuffer(new D.Document({ sections })));
}
const rowsOf = p => p.blocks.filter(b => b.type !== 'pic').flatMap(b => b.type === 'table' ? [...b.rows.map(r => r.map(c => c ? cellVal(c.text) : null)), []] : b.type === 'tabbed' ? [b.runs.map(r => r.text).join('').split('\t').map(t => cellVal(t.trim()))] : [[b.runs.map(r => r.text).join('').trim()]]);
export async function toXlsx(buf, progress) {
  const ps = await pages(buf, progress); if (!hasText(ps)) throw new Error('لم أجد نصًا مقروءًا في الملف');
  const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: ps.some(p => p.blocks.some(b => b.rtl)) }] };
  ps.forEach((p, i) => { const rows = rowsOf(p); if (!rows.length) return; const ws = XLSX.utils.aoa_to_sheet(rows);
    const n = Math.max(...rows.map(r => r.length)); ws['!cols'] = Array.from({ length: n }, (_, c) => ({ wch: Math.min(45, Math.max(9, ...rows.filter(r => r.length > 1).map(r => String(r[c] ?? '').length + 2))) }));
    XLSX.utils.book_append_sheet(wb, ws, 'Page ' + (i + 1)); });
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
export async function toTxt(buf, progress, words, how) {
  const ps = await pages(buf, progress, words, how); if (!hasText(ps)) throw new Error('لم أجد نصًا مقروءًا في الملف');
  const t = (runs, rtl) => marked(runs, rtl).replace(/ {2,}/g, ' ').trim();
  const pics = ps.flatMap(p => p.blocks.filter(b => b.type === 'pic'));
  const out = Buffer.from(ps.map(p => p.blocks.flatMap(b => b.type === 'pic' ? [`[صورة ${b.no}]`] : b.type === 'table' ? b.rows.map(r => r.map(c => c ? t(c.runs, c.rtl) : '').join('\t')) : [t(b.runs, b.rtl)]).join('\n')).join('\n\n'), 'utf8');
  out.pics = pics.map(b => ({ name: `صورة ${b.no}`, data: b.png })); return out; // a text file can't hold pictures: they go in a folder beside it
}
export async function toHtml(buf, progress, words, bare) {
  const ps = await pages(buf, progress, words); if (bare) for (const p of ps) p.blocks = p.blocks.filter(b => b.type !== 'pic'); const body = ps.map(p => !p.lines.length ? `<img style="max-width:100%" src="data:image/png;base64,${p.render(130).toString('base64')}">` : p.blocks.map(b => {
    const rs = a => a.map(r => r.bold ? `<b>${esc(r.text)}</b>` : esc(r.text)).join('');
    if (b.type === 'table') return `<table dir="${b.rtl ? 'rtl' : 'ltr'}">${b.rows.map(r => '<tr>' + r.map(c => `<td>${c ? rs(c.runs) : ''}</td>`).join('') + '</tr>').join('')}</table>`;
    if (b.type === 'pic') return `<p style="text-align:center"><img alt="صورة ${b.no}" style="max-width:100%" src="data:image/png;base64,${b.png.toString('base64')}"></p>`;
    const t = b.size > 15 ? 'h2' : 'p'; return `<${t} dir="${b.rtl ? 'rtl' : 'ltr'}">${rs(b.runs)}</${t}>`; }).join('\n')).join('\n<hr>\n');
  return Buffer.from(`<!doctype html><meta charset="utf-8"><style>body{font:16px/1.6 -apple-system,Arial;max-width:800px;margin:40px auto}table{border-collapse:collapse}td{border:1px solid #bbb;padding:4px 8px}</style>\n${body}`);
}
export async function toPptx(buf) {
  const d = openPdf(buf), x = new PptxGenJS(), n = d.countPages(), b0 = d.loadPage(0).getBounds(), W = 13.333, H = W * (b0[3] - b0[1]) / (b0[2] - b0[0]);
  x.defineLayout({ name: 'P', width: W, height: H }); x.layout = 'P';
  for (let i = 0; i < n; i++) { const pg = d.loadPage(i), b = pg.getBounds(), w = b[2] - b[0], h = b[3] - b[1], k = Math.min(W / w, H / h);
    x.addSlide().addImage({ data: 'image/png;base64,' + renderPng(pg, 180).toString('base64'), x: (W - w * k) / 2, y: (H - h * k) / 2, w: w * k, h: h * k }); }
  return x.write({ outputType: 'nodebuffer' });
}
export function pageCount(buf) { return openPdf(buf).countPages(); }
export function* toPngs(buf, dpi = 200) { const d = openPdf(buf); for (let i = 0; i < d.countPages(); i++) { const pg = d.loadPage(i); let b; try { b = renderPng(pg, dpi); } finally { pg.destroy(); } if (i % 20 === 19) clean(); yield b; } }
