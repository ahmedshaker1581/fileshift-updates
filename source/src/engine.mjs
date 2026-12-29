// Conversion engine. Runs in its own process; everything happens on this computer.
import * as JOB from './jobctx.mjs'; // first: it wraps spawn so each job's programs can be stopped on their own
import fs from 'fs'; import path from 'path'; import os from 'os'; import { spawn, execFile } from 'child_process'; import { promisify } from 'util'; import { createRequire } from 'module'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url), run = (c, a, o) => promisify(execFile)(c, a, { windowsHide: true, ...o }), here = path.dirname(fileURLToPath(import.meta.url)), MAC = process.platform === 'darwin', WIN = process.platform === 'win32';
const { extOf, kindOf } = require('./formats.cjs');
const FFMPEG = process.env.FFMPEG || path.join(here, '..', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const lazy = f => { let p; return () => p ??= Promise.resolve(f()).catch(e => { p = null; throw e; }); };
const X = lazy(async () => (await import('xlsx')).default), P = lazy(() => import('./pdfout.mjs')), S = lazy(async () => (await import('sharp')).default), M = lazy(() => import('./more.mjs'));
export const C = { q: 92, dpi: 200, vq: 20, words: true }; // user settings
let officeP = null, officeUsed = 0, officeT; const REST = +process.env.FS_REST || 5 * 60e3; // the Word/Excel engine holds 700 MB: started when a document needs it, let go after five minutes without one
const office = () => officeP ??= officeNew().catch(e => { officeP = null; throw e; });
async function officeReset() { const p = officeP; officeP = null; officeUsed = 0; try { const o = await p; if (o?.child) o.killWorker(); else o?.destroy(); } catch {} } // stopped at once: after an OpenDocument file it never answers, and left running it held the next file back
const officeNew = (async () => {
  const fonts = []; let total = 0;
  if (WIN) { const dir = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'); let l = []; try { l = fs.readdirSync(dir); } catch {} for (const f of l) if (/^(arial|arialbd|ariali|arialbi|times|timesbd|timesi|timesbi|tahoma|tahomabd|calibri|calibrib|calibrii|calibriz|verdana|verdanab|georgia|georgiab|cour|courbd|trebuc|trebucbd)\.ttf$/i.test(f)) try { const data = fs.readFileSync(path.join(dir, f)); if ((total += data.length) > 40e6) break; fonts.push({ filename: f, data }); } catch {} }
  if (MAC) for (const [dir, re] of [['/System/Library/Fonts/Supplemental', /^(Arial|Times New Roman|Tahoma|Verdana|Georgia|Courier New|Trebuchet MS)( Bold| Italic| Bold Italic)?\.ttf$/], [os.homedir() + '/Library/Fonts', /\.(ttf|otf)$/i], ['/Library/Fonts', /\.(ttf|otf)$/i]]) {
    let l = []; try { l = fs.readdirSync(dir); } catch {}
    for (const f of l) if (re.test(f)) try { const data = fs.readFileSync(path.join(dir, f)); if ((total += data.length) > 40e6) break; fonts.push({ filename: f.replace(/[^\w.-]/g, '_'), data }); } catch {}
  }
  // about one new engine in four freezes for good while starting or on its first sheet, never later (its threads wait for each other). A healthy one is ready in 2-3 seconds, so when nothing is heard for a while
  // another is started beside it, and the first that converts two tiny files is kept. A slow computer loses nothing: the slow one goes on and may still win
  const { SubprocessConverter: SC } = await import('@matbee/libreoffice-converter/server'), all = [], xl = await X(), wb = xl.utils.book_new(); xl.utils.book_append_sheet(wb, xl.utils.aoa_to_sheet([['a', 1]]), 'a'); const tiny = xl.write(wb, { type: 'buffer', bookType: 'xlsx' }); let won = null, err;
  const one = () => { const c = new SC({ wasmPath: path.join(here, '..', 'node_modules', '@matbee', 'libreoffice-converter', 'wasm'), fonts }), a = { c, dead: false, t0: Date.now() }; all.push(a); a.p = c.initialize().then(() => c.convert(Buffer.from('a,b\n1,2\n'), { inputFormat: 'csv', outputFormat: 'pdf' }, 'a.csv')).then(() => c.convert(tiny, { inputFormat: 'xlsx', outputFormat: 'pdf' }, 'a.xlsx')).then(() => { a.end = Date.now(); won ||= c; }, e => { a.dead = true; err = e; }); return a; };
  // how long a healthy one takes differs a lot between computers: learned from the last start
  const mark = path.join(os.tmpdir(), 'fileshift-office-ms'); let ms = 0; try { ms = +fs.readFileSync(mark, 'utf8') || 0; } catch {} const calm = ms ? Math.min(30e3, Math.max(4e3, ms * 1.8)) : MAC ? 16e3 : 8e3;
  const T = Date.now(); try { for (const wait of [calm, calm, calm * 1.5, calm * 2, 240e3]) { const n = one(), end = Date.now() + wait; if (all.length > 1) console.error('office start', all.length, 'after', Date.now() - T, 'ms'); for (const a of all.slice(0, -2)) if (!a.dead) { a.dead = true; a.c.killWorker(); } /* two at a time at most */
      while (!won && Date.now() < end) { let t; await Promise.race([...all.filter(a => !a.dead).map(a => a.p), new Promise(ok => { t = setTimeout(ok, end - Date.now()); })]); clearTimeout(t); if (all.every(a => a.dead)) break; } if (won) { const a = all.find(a => a.c === won); try { fs.writeFileSync(mark, String(a.end - a.t0)); } catch {} return won; } }
    throw err || new Error('office did not start'); } finally { for (const a of all) if (a.c !== won) try { a.c.killWorker(); } catch {} }
});
let loChain = Promise.resolve(); // the office engine takes one document at a time, even when several jobs run together
// a document that hangs the office engine (seen after saving to OpenDocument) restarts it and is tried once more
async function lo(buf, from, to, opts) { const run = loChain.then(async () => { clearTimeout(officeT);
  for (let tryNo = 0, early = true; ; tryNo++) { let timer; const c = await office(), young = early && officeUsed < 2, t = (young ? 20e3 : 60e3) + Math.min(240e3, buf.length / 1e6 * 20e3) * (tryNo ? 2 : 1); /* the rare freeze comes on a new engine's first files: noticed sooner, and not counted as a try */ // starting it has its own limits, so a stuck document is noticed within a minute, not five
    try { const r = await Promise.race([c.convert(buf, { inputFormat: from, outputFormat: to, ...opts }, 'file.' + from), new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('office-timeout'), { hang: true })), t); })]); clearTimeout(timer); officeUsed++;
      if (/^od[tsp]$/.test(to) || /^od[tsp]$/.test(from)) await officeReset(); return Buffer.from(r.data); }
    catch (e) { clearTimeout(timer); if (!e.hang && !/no process|not initiali[sz]ed|terminated|exited|closed|EPIPE|^Exit -?\d|ECONNRESET|destroyed/i.test(String(e?.message))) throw e; console.error('office down, restarting', e.message); await officeReset(); if (young && e.hang) { early = false; tryNo--; continue; } if (tryNo) E('تعذّر تحويل الملف، حاول مرة أخرى'); } } });
  loChain = run.catch(() => {}).then(restOffice); return run; }
function restOffice() { clearTimeout(officeT); officeT = setTimeout(() => { if (officeP) { console.error('office engine let go'); officeReset(); } }, REST); officeT.unref?.(); }

// ---------- output naming: never overwrites ----------
// English: the words FileShift adds to a file name (« - أبيض وأسود») are written in English too; the user's own name is kept
const I18 = require('../ui/i18n.js'), ARC = /[\u0600-\u06FF]/;
const enName = n => C.uiLang !== 'en' ? n : n.split(' - ').map((p, i) => { if (!i || !ARC.test(p)) return p; const t = I18.tr(p); return t !== p && !ARC.test(t) ? t.toLowerCase() : p; }).join(' - ');
function free(dir, name, ext) { name = enName(name); let p = path.join(dir, name + (ext ? '.' + ext : '')); for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${name} (${i})` + (ext ? '.' + ext : '')); return p; }
const put = (job, data, ext) => { const p = free(job.dir, job.name, ext); fs.writeFileSync(p, data, { flag: 'wx' }); return p; };
async function putMany(job, gen, ext, count) {
  if (count === 1) for await (const b of gen) return put(job, b.data ?? b, ext);
  const d = free(job.dir, job.name, ''); fs.mkdirSync(d); let i = 0;
  for await (const b of gen) { i++; const n = (b.name || String(i).padStart(String(count).length, '0')).replace(/[\/:\\]/g, '-'); fs.writeFileSync(free(d, n, ext), b.data ?? b); job.progress?.(i / count, count > 1 ? `${i} من ${count}` : ''); await new Promise(setImmediate); }
  return d;
}
// LibreOffice may declare a sheet as a million empty rows; shrink it to the cells that hold data
function trim(x, wb) { for (const n of wb.SheetNames) { const ws = wb.Sheets[n]; let r = -1, c = -1; for (const a in ws) if (a[0] !== '!' && ws[a].v !== undefined && ws[a].v !== '') { const q = x.utils.decode_cell(a); if (q.r > r) r = q.r; if (q.c > c) c = q.c; } if (r < 0) delete ws['!ref']; else ws['!ref'] = x.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c } }); } return wb; }
const decode = b => { if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1256').decode(b); } };

// ---------- Apple iWork (Numbers / Pages / Keynote) ----------
const filled = d => !!d && d.wb.SheetNames.some(n => Object.keys(d.wb.Sheets[n]).some(a => a[0] !== '!' && d.wb.Sheets[n][a].v !== undefined && d.wb.Sheets[n][a].v !== ''));
async function numbersDirect(src) { const x = await X(), wb = x.read(fs.readFileSync(src)); for (const n of wb.SheetNames) for (const a in wb.Sheets[n]) { const c = wb.Sheets[n][a]; if (c.t === 'n') { const r = Number(c.v.toPrecision(13)); if (Math.abs(c.v - r) < Math.abs(c.v) * 1e-13) c.v = r; } } return { x, wb }; }
const IWORK = { numbers: ['Numbers', 'Microsoft Excel', 'xlsx'], pages: ['Pages', 'Microsoft Word', 'docx'], key: ['Keynote', 'Microsoft PowerPoint', 'pptx'] };
async function iwork(src, ext) {
  const [app, as, out] = IWORK[ext]; let found = null;
  for (const d of ['/Applications', os.homedir() + '/Applications', '/System/Applications']) { let l = []; try { l = fs.readdirSync(d); } catch {} const f = l.find(n => n.startsWith(app) && n.endsWith('.app')); if (f) { found = path.join(d, f); break; } }
  let err = null;
  if (MAC && found) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-')), dst = path.join(tmp, 'out.' + out);
    const script = `on run argv
set src to POSIX file (item 1 of argv)
set dst to POSIX file (item 2 of argv)
set was to running of application "${found}"
with timeout of 240 seconds
tell application "${found}"
if not was then launch
set d to open src
try
export d to dst as ${as}
on error m number n
close d saving no
error m number n
end try
close d saving no
if not was then quit
end tell
end timeout
end run`;
    try { await run('/usr/bin/osascript', ['-e', script, src, dst], { timeout: 250000 }); const b = fs.readFileSync(dst);
      if (ext === 'numbers' && !filled({ wb: (await X()).read(b) }) && filled(await numbersDirect(src).catch(() => null))) throw new Error('empty export'); // never hand back a blank sheet for a file that has data
      return [b, out]; }
    catch (e) { err = String(e.stderr || e.message); console.error('iwork', err); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  if (ext === 'numbers') { const d = await numbersDirect(src); if (filled(d)) return [d.x.write(d.wb, { type: 'buffer', bookType: 'xlsx' }), 'xlsx']; }
  if (err && /-1743|not auth/i.test(err)) throw new Error(`اسمح للتطبيق بالتحكم في ${app}: إعدادات النظام ‹ الخصوصية والأمن ‹ التشغيل الآلي`);
  throw new Error(found ? `تعذّر على ${app} فتح الملف` : `يلزم تطبيق ${app} من Apple لفتح هذا الملف`);
}

// ---------- converters ----------
async function fromPdf(job, buf, to) {
  const p = await P(), t = { docx: p.toDocx, xlsx: p.toXlsx, pptx: p.toPptx, txt: p.toTxt, html: p.toHtml }[to];
  if (t) { const b = await t(buf, job.progress, C.words !== false, job.ocr ?? { text: 'none', ocr: 'all' }[C.pdfWord]), out = put(job, b, to); if (b.pics?.length) { const d = free(job.dir, path.basename(out, '.' + to) + ' - صور', ''); fs.mkdirSync(d); for (const i of b.pics) fs.writeFileSync(path.join(d, i.name + '.png'), i.data); } return out; }
  if (to === 'md') return put(job, await (await M()).toMd(String(await p.toHtml(buf, job.progress, C.words !== false, true))), to); if (to === 'epub') return put(job, await (await M()).epub(bodyOf(String(await p.toHtml(buf, job.progress, C.words !== false, true))), job.name), to);
  const n = p.pageCount(buf), sharp = await S();
  if (to === 'tiff') { const l = [...p.toPngs(buf, C.dpi)]; return put(job, await (l.length > 1 ? sharp(l, { join: { animated: true } }) : sharp(l[0])).flatten({ background: '#fff' }).tiff({ compression: 'lzw' }).toBuffer(), to); }
  if (to === 'svg') { const mu = await import('mupdf'), d = mu.Document.openDocument(buf, 'application/pdf'); return putMany(job, (function* () { for (let i = 0; i < n; i++) { const o = new mu.Buffer(), w = new mu.DocumentWriter(o, 'svg', 'text=path'), pg = d.loadPage(i), dv = w.beginPage(pg.getBounds()); pg.run(dv, mu.Matrix.identity); w.endPage(); w.close(); yield Buffer.from(o.asUint8Array()); } })(), to, n); }
  return putMany(job, (async function* () { for (const png of p.toPngs(buf, C.dpi)) yield to === 'jpg' ? await sharp(png).jpeg({ quality: C.q }).toBuffer() : to === 'webp' ? await sharp(png).webp({ quality: C.q }).toBuffer() : png; })(), to, n);
}
const bodyOf = h => h.replace(/^[\s\S]*?<\/style>/, '').replace(/^\s*<\/head>\s*<body[^>]*>/, '').replace(/<\/body>[\s\S]*$/, '');
const page = (b, t) => `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title><style>body{font:16px/1.7 -apple-system,Arial,sans-serif;max-width:820px;margin:40px auto;padding:0 16px}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px}img{max-width:100%}</style></head><body dir="auto">${b}</body></html>`;
async function doc(job, to) {
  let buf = fs.readFileSync(job.src), from = extOf(job.src);
  if (from === 'pages') [buf, from] = await iwork(job.src, from);
  if (from === 'docm' || from === 'dotx') from = 'docx'; if (from === 'ott' || from === 'fodt') from = 'odt';
  if (['epub', 'fb2', 'mobi', 'cbz', 'xps'].includes(from)) { const mu = await import('mupdf'); buf = await epubPdf(mu, buf, from); return to === 'pdf' ? put(job, buf, 'pdf') : to === 'docx' || !['odt', 'rtf', 'doc'].includes(to) ? fromPdf(job, buf, to) : put(job, await lo(await (await P()).toDocx(buf), 'docx', to), to); }
  if (from === 'md' || from === 'markdown') { const { marked } = await import('marked'); const h = marked.parse(decode(buf)); const rtl = /[\u0600-\u06FF]/.test(h);
    buf = Buffer.from(page(h, '').replace('dir="auto"', rtl ? 'dir="rtl"' : 'dir="ltr"')); from = 'html'; }
  if (from === 'htm') from = 'html';
  if (from === 'txt') { const D = await import('docx'); const lines = decode(buf).replace(/^\uFEFF/, '').split(/\r?\n/);
    buf = Buffer.from(await D.Packer.toBuffer(new D.Document({ sections: [{ children: lines.map(l => { const r = /[\u0600-\u06FF]/.test(l); return new D.Paragraph({ bidirectional: r || undefined, children: [new D.TextRun({ text: l, font: 'Arial', rightToLeft: r || undefined })] }); }) }] }))); from = 'docx'; }
  if (from === to) return put(job, buf, to);
  if (['html', 'md', 'epub'].includes(to)) { const m = (await import('mammoth')).default; const r = await m.convertToHtml({ buffer: from === 'docx' ? buf : await lo(buf, from, 'docx') });
    if (to === 'md') return put(job, await (await M()).toMd(r.value), to); if (to === 'epub') return put(job, await (await M()).epub(r.value, job.name), to); return put(job, page(r.value, job.name).replace('dir="auto"', /[\u0600-\u06FF]/.test(r.value) ? 'dir="rtl"' : 'dir="ltr"'), to); }
  if (to === 'txt') { const d = from === 'docx' ? buf : await lo(buf, from, 'docx'), t = await (await import('./crossdoc.mjs')).docText(d); if (t != null) return put(job, t, to); } // LibreOffice can freeze writing a document of tables as plain text
  if (to === 'xlsx') return put(job, await (await import('./crossdoc.mjs')).docXlsx(from === 'docx' ? buf : await lo(buf, from, 'docx'), await X()), to);
  if (to === 'png' || to === 'jpg') return fromPdf(job, await lo(buf, from, 'pdf'), to);
  return put(job, await lo(buf, from, to), to);
}
async function epubPdf(mu, buf, e) { const d = mu.Document.openDocument(buf, 'book.' + e); if (d.isReflowable()) d.layout(420, 595, 12); const o = new mu.Buffer(), w = new mu.DocumentWriter(o, 'pdf', ''); for (let i = 0; i < d.countPages(); i++) { const p = d.loadPage(i), dev = w.beginPage(p.getBounds()); p.run(dev, mu.Matrix.identity); w.endPage(); } w.close(); return Buffer.from(o.asUint8Array()); }
async function sheet(job, to) {
  const x = await X(); let buf = fs.readFileSync(job.src), from = extOf(job.src);
  if (from === 'numbers') [buf, from] = await iwork(job.src, from);
  if (from === 'xlt') from = 'xls'; if (from === 'ots' || from === 'fods') from = 'ods';
  if (from === 'csv' || from === 'tsv') {
    let wb; const text = decode(buf).replace(/^\uFEFF/, '');
    { wb = x.read(text, { type: 'string', raw: true, ...(from === 'tsv' ? { FS: '\t' } : {}) }); const ws = wb.Sheets[wb.SheetNames[0]]; // keep phone numbers and long ids as text
      for (const a in ws) if (a[0] !== '!') { const c = ws[a], v = String(c.v).trim(); if (/^-?\d+(\.\d+)?$/.test(v) && !/^-?0\d/.test(v) && v.replace(/\D/g, '').length <= 15) { c.t = 'n'; c.v = Number(v); delete c.w; } } }
    if (wb.SheetNames.some(n => /[\u0600-\u06FF]/.test(JSON.stringify(wb.Sheets[n]['A1'] || '')))) wb.Workbook = { Views: [{ RTL: true }] };
    buf = x.write(wb, { type: 'buffer', bookType: 'xlsx' }); from = 'xlsx';
  }
  if (from === 'xlsm' && to === 'xlsx') return put(job, await lo(buf, 'xlsx', 'xlsx'), to);
  if (from === 'xlsb') { buf = x.write(x.read(buf), { type: 'buffer', bookType: 'xlsx' }); from = 'xlsx'; }
  if (from === 'xlsm') from = 'xlsx';
  if (from === to) return put(job, buf, to);
  if (to === 'csv' || to === 'tsv' || to === 'json') {
    const wb = trim(x, x.read(await lo(buf, from, 'xlsx'), { cellDates: false })), names = wb.SheetNames.filter(n => wb.Sheets[n]['!ref']);
    if (!names.length) throw new Error('الملف فارغ');
    if (to === 'json') { const all = Object.fromEntries(names.map(n => [n, x.utils.sheet_to_json(wb.Sheets[n], { defval: null, raw: true })])); return put(job, JSON.stringify(names.length === 1 ? all[names[0]] : all, null, 2), to); }
    return putMany(job, (function* () { for (const n of names) yield { name: n, data: '\uFEFF' + x.utils.sheet_to_csv(wb.Sheets[n], { FS: to === 'tsv' ? '\t' : ',' }) }; })(), to, names.length);
  }
  if (to === 'md') { // each sheet as a Markdown table under its name; a merged cell's value repeats over the cells it covers
    const wb = trim(x, x.read(await lo(buf, from, 'xlsx'), { cellDates: false })), names = wb.SheetNames.filter(n => wb.Sheets[n]['!ref']); if (!names.length) throw new Error('الملف فارغ');
    const esc = c => String(c ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').trim();
    const md = names.map(n => { const s = wb.Sheets[n]; for (const m of s['!merges'] || []) { const v = s[x.utils.encode_cell(m.s)]; if (v) for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) { const a = x.utils.encode_cell({ r, c }); if (!s[a]) s[a] = { ...v }; } }
      const rows = x.utils.sheet_to_json(s, { header: 1, defval: '', raw: false, blankrows: false }).filter(r => r.some(c => esc(c))); if (!rows.length) return ''; const w = Math.max(...rows.map(r => r.length)), line = r => '| ' + Array.from({ length: w }, (_, i) => esc(r[i])).join(' | ') + ' |';
      return `## ${n}\n\n${line(rows[0])}\n|${' --- |'.repeat(w)}\n${rows.slice(1).map(line).join('\n')}`; }).filter(Boolean).join('\n\n');
    return put(job, md + '\n', 'md'); }
  if (to === 'txt') { const wb = trim(x, x.read(await lo(buf, from, 'xlsx'), { cellDates: false })), names = wb.SheetNames.filter(n => wb.Sheets[n]['!ref']); if (!names.length) throw new Error('الملف فارغ'); return put(job, '\uFEFF' + names.map(n => (names.length > 1 ? n + '\n\n' : '') + x.utils.sheet_to_csv(wb.Sheets[n], { FS: '\t', blankrows: false })).join('\n\n'), to); }
  if (to === 'docx') return put(job, await (await import('./crossdoc.mjs')).sheetDocx(await lo(buf, from, 'xlsx'), x), to);
  // a sheet becomes one page as big as its content, so it looks the way it does in Excel (not cut over A4 pages)
  const SHEET_PDF = { filterOptions: JSON.stringify({ SinglePageSheets: { type: 'boolean', value: 'true' } }) };
  // rows get the height Excel gives them, so letters are not cut; hidden sheets stay out, as they do when Excel prints
  const pdf = async () => { let b = buf; if (from === 'xlsx' || from === 'xlsm') try { b = await require('./rowfit.cjs')(buf, true); } catch {} return seen(await lo(b, from, 'pdf', SHEET_PDF), buf, x); };
  if (to === 'png') return fromPdf(job, await pdf(), to);
  return put(job, to === 'pdf' ? await pdf() : await lo(buf, from, to), to);
}
async function seen(pdf, buf, x) { // the PDF has a page for each sheet: take out the pages of the hidden ones, only when it is certain which they are
  try { const wb = x.read(buf), hid = wb.SheetNames.map(n => !!wb.Workbook?.Sheets?.find(s => s.name === n)?.Hidden); if (!hid.some(Boolean) || hid.every(Boolean)) return pdf;
    const { PDFDocument } = await import('pdf-lib'), d = await PDFDocument.load(pdf), full = hid.filter((_, i) => wb.Sheets[wb.SheetNames[i]]['!ref']), n = d.getPageCount(), list = n === hid.length ? hid : n === full.length ? full : null; if (!list || list.every(Boolean) || !list.some(Boolean)) return pdf;
    const o = await PDFDocument.create(); for (const p of await o.copyPages(d, list.flatMap((h, i) => h ? [] : [i]))) o.addPage(p); return Buffer.from(await o.save()); } catch (e) { console.error('hidden sheets', e?.message); return pdf; } }
async function slide(job, to) {
  let buf = fs.readFileSync(job.src), from = extOf(job.src);
  if (from === 'key') [buf, from] = await iwork(job.src, from);
  if (from === 'pptm' || from === 'ppsx') from = 'pptx';
  if (from === to) return put(job, buf, to);
  if (to === 'png' || to === 'jpg') return fromPdf(job, await lo(buf, from, 'pdf'), to);
  return put(job, await lo(buf, from, to), to);
}
const RAW = new Set('cr2 cr3 crw nef nrw arw sr2 dng raf orf rw2 pef srw'.split(' '));
const bigIcns = b => { let best = null; for (let p = 8; p + 8 < b.length;) { const n = b.readUInt32BE(p + 4); if (n < 8) break; const d = b.subarray(p + 8, p + n); if (d.length > 24 && d.readUInt32BE(0) === 0x89504e47 && (!best || d.readUInt32BE(16) > best.readUInt32BE(16))) best = d; p += n; } if (!best) throw new Error('صيغة هذه الأيقونة قديمة وغير مدعومة'); return best; };
async function loadImage(src) { // -> sharp pipeline, oriented
  const sharp = await S(), e = extOf(src), opt = { limitInputPixels: false };
  if (e === 'heic' || e === 'heif') { const dec = (await import('heic-decode')).default, { width, height, data } = await dec({ buffer: fs.readFileSync(src) }); return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { ...opt, raw: { width, height, channels: 4 } }); }
  if (['bmp', 'ico', 'psd', 'tga', 'dds', 'pcx', 'ppm', 'pgm', 'pbm', 'qoi', 'exr', 'hdr', 'icns', 'jp2', 'j2k', 'jxl'].includes(e) || RAW.has(e)) {
    const tmp = path.join(os.tmpdir(), `c${process.pid}-${Date.now()}.png`);
    try { if (!MAC && e === 'icns') return sharp(bigIcns(fs.readFileSync(src))); if (MAC && (['icns', 'jp2', 'j2k', 'jxl'].includes(e) || RAW.has(e))) await run('/usr/bin/sips', ['-s', 'format', 'png', src, '--out', tmp]); else await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-frames:v', '1', tmp]); return sharp(fs.readFileSync(tmp)); } finally { fs.rmSync(tmp, { force: true }); }
  }
  if (e === 'svg') { const m = await sharp(src, opt).metadata(); return sharp(src, { ...opt, density: Math.min(600, Math.max(72, 72 * 2000 / Math.max(m.width || 1, m.height || 1))) }); }
  return sharp(src, opt).rotate();
}
async function bmp(s) { const { data, info } = await s.flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true }); const { width: w, height: h, channels: c } = info, row = (w * 3 + 3) & ~3, o = Buffer.alloc(54 + row * h);
  o.write('BM'); o.writeUInt32LE(o.length, 2); o.writeUInt32LE(54, 10); o.writeUInt32LE(40, 14); o.writeInt32LE(w, 18); o.writeInt32LE(h, 22); o.writeUInt16LE(1, 26); o.writeUInt16LE(24, 28); o.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) for (let x = 0, p = 54 + (h - 1 - y) * row, q = y * w * c; x < w; x++, p += 3, q += c) { o[p] = data[q + (c > 2 ? 2 : 0)]; o[p + 1] = data[q + (c > 2 ? 1 : 0)]; o[p + 2] = data[q]; } return o; }
async function ico(s) { const base = await s.png().toBuffer(), sharp = await S(), sizes = [16, 32, 48, 256], im = await Promise.all(sizes.map(z => sharp(base).resize(z, z, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer())); const h = Buffer.alloc(6 + 16 * im.length); h.writeUInt16LE(1, 2); h.writeUInt16LE(im.length, 4); let off = h.length;
  im.forEach((b, i) => { const p = 6 + 16 * i; h[p] = h[p + 1] = sizes[i] % 256; h.writeUInt16LE(1, p + 4); h.writeUInt16LE(32, p + 6); h.writeUInt32LE(b.length, p + 8); h.writeUInt32LE(off, p + 12); off += b.length; }); return Buffer.concat([h, ...im]); }
async function icns(s) { const sharp = await S(), b = await s.png().toBuffer(), parts = []; for (const [t, z] of [['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]]) { const d = await sharp(b).resize(z, z, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), h = Buffer.alloc(8); h.write(t); h.writeUInt32BE(d.length + 8, 4); parts.push(h, d); } const body = Buffer.concat(parts), h = Buffer.alloc(8); h.write('icns'); h.writeUInt32BE(body.length + 8, 4); return Buffer.concat([h, body]); }
async function imagesPdf(srcs) { const { PDFDocument } = await import('pdf-lib'), d = await PDFDocument.create();
  for (const f of srcs) { const s = await loadImage(f), m = await s.clone().png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true }), sharp = await S(), st = await sharp(m.data).stats();
    const im = st.isOpaque ? await d.embedJpg(await sharp(m.data).jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer()) : await d.embedPng(m.data); const k = Math.min(1, 842 / Math.max(im.width, im.height)), p = d.addPage([im.width * k, im.height * k]); p.drawImage(im, { x: 0, y: 0, width: im.width * k, height: im.height * k }); }
  return Buffer.from(await d.save()); }
async function image(job, to) {
  if (to === 'pdf') return put(job, await imagesPdf(job.srcs || [job.src]), 'pdf');
  if (to === 'heic') { const tmp = path.join(os.tmpdir(), `h${process.pid}-${Date.now()}`); try { fs.writeFileSync(tmp + '.png', await (await loadImage(job.src)).png().toBuffer()); await run('/usr/bin/sips', ['-s', 'format', 'heic', '-s', 'formatOptions', '85', tmp + '.png', '--out', tmp + '.heic']); return put(job, fs.readFileSync(tmp + '.heic'), to); } finally { fs.rmSync(tmp + '.png', { force: true }); fs.rmSync(tmp + '.heic', { force: true }); } }
  if (to === 'docx') { const D = await import('docx'), { data, info } = await (await loadImage(job.src)).png().toBuffer({ resolveWithObject: true }), k = Math.min(1, 600 / info.width, 900 / info.height);
    return put(job, await D.Packer.toBuffer(new D.Document({ sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children: [new D.Paragraph({ alignment: 'center', children: [new D.ImageRun({ type: 'png', data, transformation: { width: info.width * k, height: info.height * k } })] })] }] })), to); }
  const e = extOf(job.src), sharp = await S();
  let s = ['gif', 'webp'].includes(e) && ['gif', 'webp'].includes(to) ? sharp(job.src, { animated: true, limitInputPixels: false }) : await loadImage(job.src);
  s = s.keepIccProfile();
  const b = to === 'bmp' ? await bmp(s) : to === 'ico' ? await ico(s) : to === 'icns' ? await icns(s) : await ({ jpg: () => s.flatten({ background: '#fff' }).jpeg({ quality: C.q, mozjpeg: true }), png: () => s.png(), webp: () => s.webp({ quality: C.q - 4 }), gif: () => s.gif(), tiff: () => s.tiff({ compression: 'lzw' }), avif: () => s.avif({ quality: 62 }) })[to]().toBuffer();
  return put(job, b, to);
}
const H264 = ['-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '192k'];
const FF = {
  mp4: [...H264, '-movflags', '+faststart'], mov: [...H264, '-movflags', '+faststart'], mkv: H264,
  webm: ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '128k'],
  avi: ['-c:v', 'mpeg4', '-q:v', '3', '-c:a', 'libmp3lame', '-b:a', '192k'],
  wmv: ['-c:v', 'wmv2', '-q:v', '3', '-c:a', 'wmav2', '-b:a', '192k'], flv: ['-c:v', 'libx264', '-crf', '21', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100'],
  mpg: ['-c:v', 'mpeg2video', '-q:v', '3', '-c:a', 'mp2', '-b:a', '224k', '-f', 'vob'], '3gp': ['-c:v', 'libx264', '-profile:v', 'baseline', '-crf', '24', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-vf', "scale='min(640,iw)':-2,scale=trunc(iw/2)*2:trunc(ih/2)*2", '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-ar', '22050'],
  gif: ['-an', '-vf', "fps=12,scale='min(640,iw)':-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse"],
  mp3: ['-vn', '-c:a', 'libmp3lame', '-b:a', '256k'], m4a: ['-vn', '-c:a', 'aac', '-b:a', '256k'], wav: ['-vn', '-c:a', 'pcm_s16le'], flac: ['-vn', '-c:a', 'flac'],
  ogg: ['-vn', '-c:a', 'libvorbis', '-q:a', '6'], opus: ['-vn', '-c:a', 'libopus', '-b:a', '160k'], aiff: ['-vn', '-c:a', 'pcm_s16be'], srt: [], vtt: [], ass: [], aac: ['-vn', '-c:a', 'aac', '-b:a', '256k'], ac3: ['-vn', '-c:a', 'ac3', '-b:a', '448k'],
  hevc: ['-c:v', 'libx265', '-crf', '24', '-preset', 'fast', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'],
  '720p': ['-c:v', 'libx264', '-crf', '21', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-vf', "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'", '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart']
};
function media(job, to, custom, more = []) {
  if (to === 'txt') return put(job, decode(fs.readFileSync(job.src)).replace(/^\uFEFF?WEBVTT.*?\r?\n\r?\n/s, '').split(/\r?\n/).filter(l => l.trim() && !/-->/.test(l) && !/^\d+$/.test(l)).join('\n').replace(/<[^>]+>/g, ''), 'txt');
  const ext = { hevc: 'mp4', '720p': 'mp4' }[to] || to; if (ext !== to) job.name += ' - ' + (to === 'hevc' ? 'HEVC' : to);
  const out = free(job.dir, job.name, ext), part = path.join(job.dir, `.${path.basename(out, '.' + ext)}.part.${ext}`), args = (custom || FF[to]).map((v, i, a) => a[i - 1] === '-crf' && !custom && a.includes('libx264') ? String(C.vq + (to === '720p' ? 1 : 0)) : v);
  return new Promise((ok, no) => {
    const p = job.proc = spawn(FFMPEG, ['-hide_banner', '-y', '-i', job.src, ...more.flatMap(f => ['-i', f]), ...(custom ? custom.includes('-map') || more.length ? [] : ['-map', '0:v:0?', '-map', '0:a?', '-sn', '-dn'] : kindOf(job.src) === 'video' && !['gif', 'mp3', 'm4a', 'wav'].includes(to) ? ['-map', '0:v:0', '-map', '0:a?', '-sn', '-dn'] : []), ...args, '-progress', 'pipe:1', part], { windowsHide: true });
    let err = '', dur = 0;
    p.stderr.on('data', d => { err = (err + d).slice(-6000); const m = !dur && /Duration: (\d+):(\d+):([\d.]+)/.exec(err); if (m) dur = m[1] * 3600 + m[2] * 60 + +m[3]; });
    p.stdout.on('data', d => { const m = [...String(d).matchAll(/out_time_us=(\d+)/g)].pop(); if (m && dur) job.progress(Math.min(.99, m[1] / 1e6 / dur)); });
    p.on('error', no); p.on('close', c => { if (c === 0) { fs.renameSync(part, out); ok(out); } else { fs.rmSync(part, { force: true }); console.error(err); no(new Error(/does not contain any stream|matches no streams/.test(err) ? 'لا يحتوي هذا الفيديو على صوت' : 'الملف تالف أو صيغته غير مدعومة')); } });
  });
}
// ---------- tools ----------
const E = m => { throw new Error(m); };
async function pdfSquash(buf, Q = 65, MX = 1600) {
  const mu = await import('mupdf'), sharp = await S(), d = mu.Document.openDocument(buf, 'application/pdf'); if (d.needsPassword()) E('الملف محمي بكلمة سر');
  for (let i = 1, n = d.countObjects(); i < n; i++) try {
    const ref = d.newIndirect(i), o = ref.resolve(); if (!ref.isStream() || o.get('Subtype').toString() !== '/Image' || o.get('ImageMask').toString() === 'true' || !o.get('Mask').isNull()) continue;
    const old = ref.readRawStream().getLength(); if (old < 25000) continue;
    const px = d.loadImage(ref).toPixmap(), rgb = px.getColorSpace()?.getNumberOfComponents() === 3 && !px.getAlpha() ? px : px.convertToColorSpace(mu.ColorSpace.DeviceRGB);
    const { data, info } = await sharp(Buffer.from(rgb.asPNG())).flatten({ background: '#fff' }).resize(MX, MX, { fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').jpeg({ quality: Q, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    if (data.length >= old * 0.95 || info.channels !== 3) continue;
    ref.writeRawStream(data); ref.put('Filter', d.newName('DCTDecode')); ref.put('ColorSpace', d.newName('DeviceRGB')); ref.put('BitsPerComponent', 8); ref.put('Width', info.width); ref.put('Height', info.height); ref.delete('DecodeParms'); ref.delete('Decode');
  } catch (e) { console.error('img', i, String(e)); }
  return Buffer.from(d.saveToBuffer('garbage=compact,compress,compress-images=no,compress-fonts').asUint8Array());
}
async function openLib(buf) { const { PDFDocument } = await import('pdf-lib'); return PDFDocument.load(buf); }
async function asPdf(src) { const k = kindOf(src); if (k === 'pdf') return fs.readFileSync(src); const t = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-')); try { return fs.readFileSync(await convert({ src, to: 'pdf', outDir: t })); } finally { fs.rmSync(t, { recursive: true, force: true }); } }
async function unpack(job) { const d = free(job.dir, job.name.replace(/\.tar$/i, ''), ''); fs.mkdirSync(d); try { await (await M()).extract(job.src, d); } catch (x) { fs.rmSync(d, { recursive: true, force: true }); throw x; } return d; }
async function other(job, k, to) {
  const m = await M(), src = job.src, from = extOf(src);
  if (k === 'arch') { if (to === 'extract') return unpack(job); const t = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-')); try { await m.extract(src, t); const ext = { tgz: 'tar.gz' }[to] || to, out = free(job.dir, job.name.replace(/\.tar$/i, ''), ext); await m.pack(t, fs.readdirSync(t).map(f => './' + f), out, to); return out; } finally { fs.rmSync(t, { recursive: true, force: true }); } }
  if (k === 'font') return font(job, from, to);
  if (k === 'data') return data(job, from, to);
  E('هذه الصيغة غير مدعومة');
}
// fonts: any of ttf/otf/woff/woff2/eot to another, glyphs and names kept
async function font(job, from, to) {
  const F = require('fonteditor-core'), buf = fs.readFileSync(job.src), type = { yml: 'yaml' }[from] || from;
  if (from === 'woff2' || to === 'woff2') await F.woff2.init(path.join(path.dirname(require.resolve('fonteditor-core')), '..', 'woff2', 'woff2.wasm'));
  // keep hinting and kerning when the format takes them; fall back to less if writing comes out empty
  let b; for (const o of [{ hinting: true, kerning: true }, { hinting: true }, { kerning: true }, {}]) { try { const f = F.Font.create(buf, { type, compound2simple: false, ...o }); let r = to === 'woff2' ? F.ttftowoff2(f.write({ type: 'ttf', ...o })) : f.write({ type: to, ...o }); if (typeof r === 'string') r = Buffer.from(r); b = r && Buffer.from(r.buffer ? new Uint8Array(r.buffer, r.byteOffset, r.byteLength) : r); if (b?.length) break; } catch (e) { console.error('font', o, e.message); } }
  if (!b?.length) E('تعذّر تحويل هذا الخط');
  return put(job, b, to);
}
// data: json, yaml and xml into each other; a list of records also into csv and Excel
async function data(job, from, to) {
  const txt = fs.readFileSync(job.src, 'utf8').replace(/^\uFEFF/, ''), X = require('fast-xml-parser'), Y = require('js-yaml'), xo = { ignoreAttributes: false, attributeNamePrefix: '@_', format: true, indentBy: '  ' };
  let v; try { v = from === 'json' ? JSON.parse(txt) : from === 'xml' ? new X.XMLParser(xo).parse(txt) : Y.load(txt); } catch (e) { E('في الملف خطأ ولا يمكن قراءته: ' + String(e.message).split('\n')[0]); }
  if (to === 'json') return put(job, Buffer.from(JSON.stringify(v, null, 2) + '\n'), 'json');
  if (to === 'yaml') return put(job, Buffer.from(Y.dump(v, { lineWidth: 120, noRefs: true })), 'yaml');
  if (to === 'xml') { const root = v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 ? v : { root: Array.isArray(v) ? { item: v } : v }; return put(job, Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n' + new X.XMLBuilder(xo).build(root)), 'xml'); }
  // table: the first list of records found inside, nested values flattened as a.b
  const find = o => Array.isArray(o) ? o : o && typeof o === 'object' ? Object.values(o).map(find).find(Boolean) : null, rows = find(v); if (!rows?.length) E('لم أجد جدولًا في الملف (يجب أن يحتوي على قائمة عناصر)');
  const flat = (o, p = '', r = {}) => { if (o && typeof o === 'object' && !Array.isArray(o)) { for (const [k, x] of Object.entries(o)) flat(x, p + k + '.', r); } else r[p.slice(0, -1) || 'value'] = Array.isArray(o) ? JSON.stringify(o) : o; return r; }, recs = rows.map(x => flat(x)), cols = [...new Set(recs.flatMap(Object.keys))];
  if (to === 'csv') { const q = x => x == null ? '' : /[",\n]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : String(x); return put(job, Buffer.from('\uFEFF' + [cols, ...recs.map(r => cols.map(c => r[c]))].map(r => r.map(q).join(',')).join('\r\n')), 'csv'); }
  const X2 = await import('xlsx'), XL = X2.default || X2, ws = XL.utils.aoa_to_sheet([cols, ...recs.map(r => cols.map(c => r[c] ?? null))]), wb = XL.utils.book_new(); ws['!cols'] = cols.map(() => ({ wch: 18 })); if (recs.some(r => Object.values(r).some(x => /[\u0600-\u06FF]/.test(String(x))))) wb.Workbook = { Views: [{ RTL: true }] }; XL.utils.book_append_sheet(wb, ws, 'Data');
  return put(job, Buffer.from(XL.write(wb, { type: 'buffer', bookType: 'xlsx' })), 'xlsx');
}
async function tool(job, t) {
  const src = job.src, k = kindOf(src), e = extOf(src), base = job.name, srcs = job.srcs || [src]; const small = (b, n) => b.length < n ? b : E('الملف مضغوط بالفعل، ولا يوجد فرق');
  if (t === 'zip') { if (srcs.length > 1) job.name = path.basename(job.dir) || 'ملفات'; else if (fs.statSync(src).isDirectory()) job.name = path.basename(src); const out = free(job.dir, job.name, 'zip'); await (await M()).pack(job.from, srcs.map(f => './' + path.relative(job.from, f)), out, 'zip'); return out; }
  if (t === 'unzip') return unpack(job);
  if (t === 'mergepdf') { const { PDFDocument } = await import('pdf-lib'), o = await PDFDocument.create(); let i = 0; for (const f of srcs) { const d = await openLib(await asPdf(f)); for (const p of await o.copyPages(d, d.getPageIndices())) o.addPage(p); job.progress(++i / srcs.length); } job.name += ' - مدموج'; return put(job, Buffer.from(await o.save()), 'pdf'); }
  if (t === 'images') { const list = [];
    if (k === 'pdf') { const { openPdf, readPage } = await import('./pdfread.mjs'), d = openPdf(fs.readFileSync(src)); for (let i = 0; i < d.countPages(); i++) for (const m of readPage(d.loadPage(i)).images) list.push([m.png, 'png']); }
    else { const Z = require('jszip'), z = await Z.loadAsync(fs.readFileSync(src)); for (const n of Object.keys(z.files)) if (/\.(png|jpe?g|gif|bmp|tiff?|webp|svg)$/i.test(n) && !/^docProps\/|thumbnail/i.test(n)) list.push([await z.file(n).async('nodebuffer'), extOf(n)]); }
    if (!list.length) E('لا يحتوي الملف على صور'); const d = free(job.dir, base + ' - صور', ''); fs.mkdirSync(d); list.forEach(([b, x], i) => fs.writeFileSync(path.join(d, `${i + 1}.${x}`), b)); return d; }
  const sfx = { gray: ' - أبيض وأسود', hq: ' - جودة عالية', dedupe: ' - بدون تكرار', clean: ' - منظف', vreverse: ' - معكوس', areverse: ' - معكوس', vertical: ' - طولي', green: ' - بدون خلفية خضراء', sq: ' - مربع', story: ' - قصة', post: ' - منشور', trim: ' - بدون أطراف', wmark: ' - علامة مائية', ocrimg: '', silence: ' - بدون صمت', pretty: ' - منسق', minify: ' - مضغوط', compress: ' - مضغوط', resize: ' - مصغر', rotate: ' - مدوّر', strip: ' - بدون بيانات', mute: ' - بدون صوت', frame: ' - لقطة', split: ' - مقسم', merge: ' - مدموج' }[t] || ''; job.name = base + sfx;
  if (k === 'sheet' && (t === 'dedupe' || t === 'clean') && e === 'xlsx') { const X = await import('./sheetfix.mjs'), r = await X.fix(src, t); if (!r.removed && t === 'dedupe') E('لا توجد صفوف مكررة'); if (!r.removed && !r.cols && t === 'clean') job.note = 'لم أجد صفوفًا فارغة، نُظّفت المسافات فقط'; return put(job, await X.save(r), 'xlsx'); }
  if (k === 'sheet' && (t === 'dedupe' || t === 'clean')) { const X2 = await import('xlsx'), x = X2.default || X2, wb = x.read(fs.readFileSync(src), { cellDates: true }); let removed = 0;
    for (const n of wb.SheetNames) { let rows = x.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null, raw: true }); const before = rows.length;
      if (t === 'clean') { rows = rows.map(r => r.map(v => typeof v === 'string' ? (v.replace(/\s+/g, ' ').trim() || null) : v)).filter(r => r.some(v => v !== null && v !== '')); const w = Math.max(0, ...rows.map(r => r.length)), keep = [...Array(w).keys()].filter(c => rows.some(r => r[c] !== null && r[c] !== undefined && r[c] !== '')); rows = rows.map(r => keep.map(c => r[c] ?? null)); }
      else { const seen = new Set(); rows = rows.filter((r, i) => { const key = JSON.stringify(r.map(v => typeof v === 'string' ? v.trim() : v)); if (i > 0 && seen.has(key)) return false; seen.add(key); return true; }); }
      removed += before - rows.length; const ws = x.utils.aoa_to_sheet(rows, { cellDates: true }); if (wb.Sheets[n]['!cols']) ws['!cols'] = wb.Sheets[n]['!cols']; wb.Sheets[n] = ws; }
    if (!removed && t === 'dedupe') E('لا توجد صفوف مكررة'); const bt = { csv: 'csv', xls: 'xlsx', ods: 'ods' }[e] || 'xlsx'; return put(job, x.write(wb, { type: 'buffer', bookType: bt }), bt === 'xlsx' ? 'xlsx' : bt); }
  if (k === 'font' && t === 'webfont') { const out = []; for (const to of ['woff2', 'woff']) if (e !== to) out.push(await font({ ...job }, e, to)); return out[0]; }
  if (k === 'data' && (t === 'pretty' || t === 'minify')) { const txt = fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, ''), X = require('fast-xml-parser'), Y = require('js-yaml'), xo = { ignoreAttributes: false, attributeNamePrefix: '@_', format: t === 'pretty', indentBy: '  ', suppressEmptyNode: false };
    let v; try { v = e === 'json' ? JSON.parse(txt) : e === 'xml' ? new X.XMLParser({ ...xo, commentPropName: '#c' }).parse(txt) : Y.load(txt); } catch (er) { E('في الملف خطأ: ' + String(er.message).split('\n')[0]); }
    const out = e === 'json' ? JSON.stringify(v, null, t === 'pretty' ? 2 : 0) : e === 'xml' ? (txt.startsWith('<?xml') ? txt.split('?>')[0] + '?>' + (t === 'pretty' ? '\n' : '') : '') + new X.XMLBuilder({ ...xo, commentPropName: '#c' }).build(v) : t === 'pretty' ? Y.dump(v, { lineWidth: 120 }) : Y.dump(v, { flowLevel: 1, lineWidth: -1 }); return put(job, Buffer.from(out), e === 'yml' ? 'yml' : e); }
  // green screen: the screen colour is read from the edges of the first frame, then made see-through
  if (t === 'green' && (k === 'video' || k === 'image')) { const sh = await S(), still = k === 'image' ? await (await loadImage(src)).rotate().png().toBuffer() : await (async () => { const f = path.join(os.tmpdir(), `fs-g-${process.pid}-${Date.now()}.png`); await run(FFMPEG, ['-v', 'error', '-y', '-ss', '0.3', '-i', src, '-frames:v', '1', f]); try { return fs.readFileSync(f); } finally { fs.rmSync(f, { force: true }); } })();
    const { data, info } = await sh(still).removeAlpha().raw().toBuffer({ resolveWithObject: true }), W = info.width, H = info.height, px = []; const at = (x, y) => { const i = (y * W + x) * 3; px.push([data[i], data[i + 1], data[i + 2]]); };
    for (let x = 0; x < W; x += Math.max(1, W >> 6)) { at(x, 0); at(x, H - 1); } for (let y = 0; y < H; y += Math.max(1, H >> 6)) { at(0, y); at(W - 1, y); }
    const g = px.filter(([r, gg, b]) => gg > r * 1.25 && gg > b * 1.25 && gg > 60); if (g.length < px.length * .3) E('لم أجد خلفية خضراء في أطراف الصورة'); const med = i => g.map(p => p[i]).sort((a, b) => a - b)[g.length >> 1], [kr, kg, kb] = [med(0), med(1), med(2)], hex = '0x' + [kr, kg, kb].map(v => v.toString(16).padStart(2, '0')).join('');
    if (k === 'image') { const o = Buffer.alloc(W * H * 4); for (let i = 0, j = 0; i < data.length; i += 3, j += 4) { const r = data[i], gg = data[i + 1], b = data[i + 2], d = Math.hypot(r - kr, gg - kg, b - kb), a = Math.max(0, Math.min(255, (d - 55) * 4)), sp = gg > Math.max(r, b) ? Math.max(r, b) : gg; o[j] = r; o[j + 1] = a < 255 ? sp : gg; o[j + 2] = b; o[j + 3] = a; }
      return put(job, await sh(o, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(), 'png'); }
    return media(job, 'mov', ['-vf', `chromakey=${hex}:0.13:0.07,despill=type=green:mix=0.5,format=yuva444p10le`, '-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-c:a', 'aac', '-b:a', '192k']); }
  if ((k === 'video' || k === 'audio') && (t === 'vreverse' || t === 'areverse' || t === 'vertical' || t === 'silence')) { const { probe } = await import('./ops.mjs'), info = await probe(src), V = k === 'video', c = ['mp4', 'mov', 'mkv', 'm4v'].includes(e) ? e : 'mp4', ac = V ? ['-c:a', 'aac', '-b:a', '192k'] : ['wav', 'flac'].includes(e) ? [] : ['-c:a', 'aac', '-b:a', '256k'], ae = V ? c : ['wav', 'flac'].includes(e) ? e : 'm4a', vc = ['-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p'];
    if (t === 'vreverse' || t === 'areverse') { if (info.dur > 180) E('العكس متاح حتى 3 دقائق'); return media(job, ae, V ? [...vc, '-vf', 'reverse', '-af', 'areverse', ...ac, '-movflags', '+faststart'] : ['-vn', '-af', 'areverse', ...ac]); }
    if (t === 'vertical') return media(job, 'mp4', ['-filter_complex', "[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2,eq=brightness=-0.05[bg];[b]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]", '-map', '[v]', '-map', '0:a?', ...vc, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']);
    // silences: find quiet stretches, keep the rest with a little air around the words
    const r = await new Promise(ok => { const p = spawn(FFMPEG, ['-hide_banner', '-i', src, '-vn', '-af', 'silencedetect=noise=-35dB:d=0.6', '-f', 'null', '-'], { windowsHide: true }); let s = ''; p.stderr.on('data', d => s += d); p.on('close', () => ok(s)); });
    const quiet = [...r.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map(m => [+m[1] + .15, +m[2] - .15]).filter(([a, b]) => b - a > .3); if (!quiet.length) E('لم أجد فترات صمت لحذفها');
    const keep = []; let at = 0; for (const [a, b] of quiet) { if (a > at) keep.push([at, a]); at = b; } if (at < info.dur) keep.push([at, info.dur]);
    const on = keep.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+'), sc = path.join(os.tmpdir(), `sil${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(sc, (V ? `[0:v]select='${on}',setpts=N/FRAME_RATE/TB[v];` : '') + `[0:a]aselect='${on}',asetpts=N/SR/TB[a]`);
    try { return await media(job, ae, ['-filter_complex_script', sc, ...(V ? ['-map', '[v]', ...vc] : []), '-map', '[a]', ...ac, ...(V ? ['-movflags', '+faststart'] : [])]); } finally { fs.rmSync(sc, { force: true }); } }
  if (k === 'image') { const n = fs.statSync(src).size, s = (await loadImage(src)), q = { png: 'png', webp: 'webp', avif: 'avif', gif: 'gif', tif: 'tiff', tiff: 'tiff', svg: 'png', ico: 'png', icns: 'png', psd: 'png' }[e] || 'jpg';
    const enc = (x, lo) => ({ png: () => x.png(lo ? { palette: true, quality: 80, effort: 8 } : {}), webp: () => x.webp({ quality: lo ? 68 : 90 }), avif: () => x.avif({ quality: lo ? 45 : 65 }), gif: () => x.gif(), tiff: () => x.tiff({ compression: 'lzw' }), jpg: () => x.flatten({ background: '#fff' }).jpeg({ quality: lo ? 68 : 94, mozjpeg: true }) })[q]().toBuffer();
    if (t === 'compress') return put(job, small(await enc(s.keepIccProfile(), true), n), q);
    if (t === 'hq') { // twice the size (up to 8000px), noise smoothed, edges sharpened, colours lifted a little
      const m = await s.metadata(), long = Math.max(m.width || 1, m.height || 1), k = Math.min(2, 8000 / long), raw = await s.rotate().png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true }), sh = await S();
      let x = sh(raw.data); if (k > 1.05) x = x.resize(Math.round(raw.info.width * k), Math.round(raw.info.height * k), { kernel: 'lanczos3' });
      x = x.median(k > 1.05 ? 3 : 1).sharpen({ sigma: k > 1.05 ? 1.2 : .8, m1: .6, m2: 2.2 }).modulate({ saturation: 1.08 }).linear(1.04, -4);
      return put(job, q === 'jpg' ? await x.flatten({ background: '#fff' }).jpeg({ quality: 95, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer() : await enc(x, false), q); }
    // social sizes: cover the frame, keeping the part of the picture that draws the eye (faces, the product)
    if (['sq', 'story', 'post'].includes(t)) { const [W, H] = { sq: [1080, 1080], story: [1080, 1920], post: [1080, 1350] }[t]; return put(job, await enc(s.rotate().resize(W, H, { fit: 'cover', position: 'attention' }), false), q); }
    if (t === 'trim') { const raw = await s.rotate().png().toBuffer(); let x; try { x = await (await S())(raw).trim({ threshold: 18 }).toBuffer({ resolveWithObject: true }); } catch { E('لا توجد أطراف فارغة لقصها'); } const m = await (await S())(raw).metadata(); if (x.info.width >= m.width - 2 && x.info.height >= m.height - 2) E('لا توجد أطراف فارغة لقصها'); return put(job, await enc((await S())(x.data), false), q); }
    if (t === 'wmark') { const txt = String(C.wm || '').trim(); if (!txt) E('اكتب نص العلامة المائية أولًا في الإعدادات'); const r = await s.rotate().png().toBuffer({ resolveWithObject: true }), W = r.info.width, H = r.info.height, fz = Math.max(14, Math.round(Math.min(W, H) * .045)), esc = txt.replace(/&/g, '&amp;').replace(/</g, '&lt;'), pos = C.wmPos || 'br';
      const [x, an, y] = { br: [W - fz, 'end', H - fz], bl: [fz, 'start', H - fz], c: [W / 2, 'middle', H / 2 + fz / 3], tr: [W - fz, 'end', fz * 1.8], tl: [fz, 'start', fz * 1.8] }[pos] || [W - fz, 'end', H - fz];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><text x="${x}" y="${y}" text-anchor="${an}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${fz}" fill="#fff" fill-opacity=".62" stroke="#000" stroke-opacity=".28" stroke-width="${Math.max(1, fz / 22)}">${esc}</text></svg>`;
      return put(job, await enc((await S())(r.data).composite([{ input: Buffer.from(svg) }]), false), q); }
    if (t === 'ocrimg') { const O = await import('./ocr.mjs'), o = await O.open(); try { const m = await s.metadata(), k = (await O.engine()) === 'apple' ? 1 : Math.max(1, Math.min(3, 5600 / Math.max(m.width || 1, 1), Math.sqrt(4e7 / Math.max(1, (m.width || 1) * (m.height || 1))))); /* the built-in reader (Windows) misses small screen text: the picture is enlarged up to 3 times first */ const png = await (k > 1.05 ? s.rotate().flatten({ background: '#fff' }).resize({ width: Math.round(m.width * k), kernel: 'lanczos3' }).grayscale() : s.rotate().flatten({ background: '#fff' })).png().toBuffer(), ls = await o.lines(png); const txt = ls.sort((a, b) => a.y0 - b.y0).map(l => l.t).join('\n').trim(); if (!txt) E('لم أجد كلامًا في الصورة'); job.text = txt; return put(job, Buffer.from(txt + '\n'), 'txt'); } finally { await o.close(); } }
    if (t === 'strip') return put(job, await enc(s, false), q); if (t === 'gray') return put(job, await enc(s.grayscale(), false), q);
    const raw = await s.png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true }), x = (await S())(raw.data);
    return put(job, await enc(t === 'resize' ? x.resize(Math.max(1, Math.round(raw.info.width / 2))) : x.rotate(90), false), q); }
  if (k === 'pdf') { const buf = fs.readFileSync(src);
    if (t === 'compress') return put(job, small(await pdfSquash(buf), buf.length * .98), 'pdf');
    const d = await openLib(buf); if (t === 'rotate') { const { degrees } = await import('pdf-lib'); for (const p of d.getPages()) p.setRotation(degrees((p.getRotation().angle + 90) % 360)); return put(job, Buffer.from(await d.save()), 'pdf'); }
    const { PDFDocument } = await import('pdf-lib'), n = d.getPageCount(); if (n < 2) E('الملف صفحة واحدة فقط');
    return putMany(job, (async function* () { for (let i = 0; i < n; i++) { const o = await PDFDocument.create(); o.addPage((await o.copyPages(d, [i]))[0]); yield Buffer.from(await o.save()); } })(), 'pdf', n); }
  if (k === 'sheet') { const x = await X(), load = async f => { const q = extOf(f), b = q === 'numbers' ? (await iwork(f, q))[0] : fs.readFileSync(f); return ['csv', 'tsv'].includes(q) ? x.read(decode(b).replace(/^\uFEFF/, ''), { type: 'string', raw: true }) : x.read(b, { cellStyles: true }); };
    if (t === 'split') { const wb = await load(src), names = wb.SheetNames.filter(n => wb.Sheets[n]['!ref']); if (names.length < 2) E('الملف يحتوي على ورقة واحدة فقط');
      return putMany(job, (function* () { for (const n of names) { const o = x.utils.book_new(); x.utils.book_append_sheet(o, wb.Sheets[n], n); o.Workbook = { Views: wb.Workbook?.Views }; yield { name: n, data: x.write(o, { type: 'buffer', bookType: 'xlsx' }) }; } })(), 'xlsx', names.length); }
    const o = x.utils.book_new(), used = new Set(); for (const f of srcs) { const wb = await load(f), b = path.basename(f).replace(/\.[^.]+$/, ''); if (wb.Workbook?.Views?.[0]?.RTL) o.Workbook = { Views: [{ RTL: true }] };
      for (const n of wb.SheetNames) { const want = (wb.SheetNames.length > 1 ? `${b} ${n}` : b).replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 28); let nm = want; for (let i = 2; used.has(nm.toLowerCase()); i++) nm = want.slice(0, 25) + ' ' + i; used.add(nm.toLowerCase()); x.utils.book_append_sheet(o, wb.Sheets[n], nm); } }
    return put(job, x.write(o, { type: 'buffer', bookType: 'xlsx' }), 'xlsx'); }
  if (k === 'video') { const c = ['mp4', 'mov', 'mkv', 'm4v'].includes(e) ? e : 'mp4';
    if (t === 'compress') { const out = await media(job, 'mp4', ['-c:v', 'libx264', '-crf', '28', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-vf', "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2", '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart']); if (fs.statSync(out).size >= fs.statSync(src).size) { fs.rmSync(out); E('الفيديو مضغوط بالفعل، ولا يوجد فرق'); } return out; }
    if (t === 'hq') { // on a Mac the graphics chip encodes (many times faster); elsewhere, or if that fails, the processor does
      const rest = ['-vf', "hqdn3d=1.5:1.5:6:6,scale='if(gt(iw,ih),min(iw*2,3840),-2)':'if(gt(iw,ih),-2,min(ih*2,3840))':flags=lanczos,scale=trunc(iw/2)*2:trunc(ih/2)*2,unsharp=5:5:0.7:5:5:0,eq=contrast=1.04:saturation=1.08", '-af', 'highpass=f=70,afftdn=nf=-25:tn=1,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=200,loudnorm=I=-14:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'];
      if (MAC) try { return await media(job, 'mp4', ['-c:v', 'h264_videotoolbox', '-q:v', '72', '-allow_sw', '1', '-pix_fmt', 'yuv420p', ...rest]); } catch (e) { console.error('vt', e.message); }
      return media(job, 'mp4', ['-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', ...rest]); }
    if (t === 'mute') return media(job, e === 'webm' ? 'webm' : ['mp4', 'mov', 'mkv', 'm4v'].includes(e) ? c : 'mkv', ['-c:v', 'copy', '-an']);
    if (t === 'rotate') return media(job, c, ['-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-vf', 'transpose=1,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'copy']);
    return media(job, 'jpg', ['-map', '0:v:0', '-vf', 'thumbnail=60', '-frames:v', '1', '-q:v', '2', '-update', '1']); }
  if (k === 'audio') { if (t === 'hq') return media(job, ['wav', 'flac'].includes(e) ? e : 'm4a', ['-vn', '-af', 'highpass=f=70,afftdn=nf=-25:tn=1,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=200,loudnorm=I=-14:TP=-1.5:LRA=11', ...(['wav', 'flac'].includes(e) ? [] : ['-c:a', 'aac', '-b:a', '256k'])]);
    if (t === 'merge') return media(job, 'mp3', ['-filter_complex', srcs.map((_, i) => `[${i}:a:0]aresample=44100,aformat=channel_layouts=stereo[a${i}]`).join(';') + ';' + srcs.map((_, i) => `[a${i}]`).join('') + `concat=n=${srcs.length}:v=0:a=1[o]`, '-map', '[o]', '-c:a', 'libmp3lame', '-b:a', '192k'], srcs.slice(1));
    const out = await media(job, 'mp3', ['-vn', '-c:a', 'libmp3lame', '-b:a', '96k']); if (fs.statSync(out).size >= fs.statSync(src).size) { fs.rmSync(out); E('الملف مضغوط بالفعل، ولا يوجد فرق'); } return out; }
  E('هذه الأداة غير متاحة لهذا الملف');
}
// a protected PDF is worked on only with its password; the opened copy is temporary
export async function unlocked(f, pw) { const { lockState, unlock } = await import('./pdfread.mjs'), b = fs.readFileSync(f); if (!lockState(b)) return f; if (!pw) throw Object.assign(new Error('الملف محمي، اكتب كلمة السر'), { pw: true, file: f }); const t = path.join(os.tmpdir(), `u${process.pid}-${Date.now()}-${++tmpN}.pdf`); let d; try { d = unlock(b, pw); } catch (e) { throw Object.assign(e, { pw: true, file: f }); } fs.writeFileSync(t, d, { mode: 0o600 }); return t; }
let tmpN = 0;
export async function convert({ src, srcs, to, outDir, opts, cfg, pws }, progress = () => {}) {
  let one = src || srcs[0]; const job = { src: one, srcs, ocr: opts?.ocr, dir: path.resolve(outDir || path.dirname(one)), name: path.basename(one).replace(/\.[^.]+$/, ''), progress };
  if (!fs.existsSync(one)) throw new Error('الملف غير موجود');
  Object.assign(C, cfg); if (to === 'e:pdfedit') return (await import('./pdfedit.mjs')).save(job, opts || {});
  if (to === 'e:montage') return (await import('./montage.mjs')).render(job, opts || {});
  if (/^[et]:(pdf(num|wm|crop|protect|unlock|redact|cmp|repair|ocr|a)|scanpdf)$/.test(to)) { if (srcs) job.srcs = srcs; return (await import('./pdftools.mjs')).run(job, to.slice(2), opts || {}, pws); }
  if (to.startsWith('e:')) { job.from = path.dirname(one); job.srcs = srcs; return (await import('./ops.mjs')).op(job, to.slice(2), opts || {}); }
  if (to.startsWith('s:')) { const S = await import('./speech.mjs'), segs = await S.transcribe(await S.pcm(FFMPEG, one), { lang: C.lang || 'ar', model: C.model, progress }); if (!segs.length) throw new Error('لم أجد كلامًا في الملف'); const ext = to.slice(2); return put(job, ext === 'docx' ? await S.toDocx(segs) : ext === 'srt' ? S.toSrt(segs) : S.toTxt(segs), ext); }
  const ALIAS = { 't:topdf': 'pdf', 't:toword': 'docx', 't:totext': 'txt', 't:toimg': 'png', 't:tojpg': 'jpg', 't:towebp': 'webp', 't:gif': 'gif', 't:mp3': 'mp3', 't:tomp4': 'mp4', 't:to7z': '7z', 't:tocsv': 'csv', 't:toxlsx': 'xlsx', 't:tojson': 'json', 't:tosrt': 's:srt', 't:totxt': 's:txt' };
  if (to === 't:ocrword' || to === 't:textword') { const r = convert({ src, srcs, to: 'docx', outDir, opts: { ...opts, ocr: to === 't:ocrword' ? 'all' : 'none' }, cfg, pws }, progress); return r; }
  if (ALIAS[to]) return convert({ src, srcs, to: ALIAS[to], outDir, opts, cfg, pws }, progress);
  if (to.startsWith('t:')) { if (srcs) job.srcs = srcs; job.from = path.dirname(one); return tool(job, to.slice(2)); }
  if (to === 'pdf1') { to = 'pdf'; job.name += ' - مجمع'; } else delete job.srcs;
  const temps = []; if (!['t:zip', 'e:unlock'].includes(to)) { const list = srcs || [one], next = []; for (const f of list) { if (extOf(f) !== 'pdf' || !fs.existsSync(f)) { next.push(f); continue; } const u = await unlocked(f, pws?.[f]); if (u !== f) temps.push(u); next.push(u); } if (temps.length) { job.src = one = next[0]; if (srcs) srcs = next; if (job.srcs) job.srcs = next; } }
  try { return await go(); } finally { for (const t of temps) fs.rmSync(t, { force: true }); }
  async function go() {
  const k = kindOf(one); if (!k) throw new Error('هذه الصيغة غير مدعومة');
  if (!fs.existsSync(one)) throw new Error('الملف غير موجود');
  // no straight way between the two: through the format in the middle
  const mid = (await import('./crossdoc.mjs')).VIA[k]?.[to];
  if (mid) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-via-')), half = (a, b) => (p, ...r) => progress(typeof p === 'number' ? a + p * (b - a) : p, ...r); try { const r = await convert({ src: one, to: mid, outDir: d, opts, cfg, pws }, half(0, .5)), all = [r].flat().flatMap(f => fs.statSync(f).isDirectory() ? fs.readdirSync(f).sort().map(n => path.join(f, n)) : f), got = [];
    for (const [i, g] of all.entries()) { const f = path.join(d, `${job.name}${all.length > 1 ? ' ' + (i + 1) : ''}.${mid}`); if (g !== f) fs.renameSync(g, f); got.push(await convert({ src: f, to, outDir: job.dir, opts, cfg }, half(.5, 1))); } return got.length > 1 ? got.flat() : got[0]; } finally { fs.rmSync(d, { recursive: true, force: true }); } }
  return k === 'pdf' ? fromPdf(job, fs.readFileSync(one), to) : ({ doc, sheet, slide, image, video: media, audio: media, sub: media })[k]?.(job, to) ?? other(job, k, to);
}
}
const friendly = e => { const m = String(e?.message || e); return /[\u0600-\u06FF]/.test(m) ? m : /EACCES|EPERM|EROFS/.test(m) ? 'لا يوجد إذن بالكتابة في هذا المجلد' : /ENOSPC/.test(m) ? 'نفدت المساحة' : /password|encrypt/i.test(m) ? 'الملف محمي بكلمة سر' : 'تعذّر تحويل الملف، قد يكون تالفًا' + (m && m !== 'undefined' ? ` (${m.replace(/\s+/g, ' ').slice(0, 90)})` : ''); };
if (process.send) {
  const wait = []; let active = 0; const MAXJ = 3; // up to three conversions at once
  const pump = () => { while (active < MAXJ && wait.length) { const job = wait.shift(); active++; job().finally(() => { active--; pump(); }); } };
  // memory taken for a big PDF or picture never goes back to the computer while this process lives: when it has rested, main is asked for a fresh one
  let last = Date.now(); setInterval(() => { const mb = process.memoryUsage().rss / 1048576; if (Date.now() - last > REST * .4 && !officeP && !globalThis.fsHeld?.() && mb > 350) process.send({ tired: Math.round(mb) }); }, Math.min(30e3, REST / 4)).unref();
  process.on('message', m => { last = Date.now();
    if (m.rpc) { import('./ops.mjs').then(o => o.rpc[m.fn](...m.args)).then(r => process.send({ rpc: m.rpc, r }), e => { console.error('rpc', m.fn, e); process.send({ rpc: m.rpc, e: friendly(e), pw: !!e.pw }); }); return; }
    if (m.speech) { import('./speech.mjs').then(async S => { let last = 0; const tell = (p, note) => { const n = Date.now(); if (n - last > 150) { last = n; process.send({ speech: m.speech, p, note }); } }; const d = fs.readFileSync(m.pcm); fs.rmSync(m.pcm, { force: true }); if (m.live) return { live: await S.live(d, { model: m.mk, prompt: m.prompt, lang: m.lang, part: m.part, fix: m.fix }) }; const segs = await S.transcribe(d, { lang: m.lang, model: m.mk, progress: tell }); return segs; }).then(text => process.send(text?.live ? { speech: m.speech, live: text.live } : { speech: m.speech, segs: text }), e => { console.error('speech', e); process.send({ speech: m.speech, e: friendly(e) }); }); return; }
    if (m.translate) { import('./speech.mjs').then(S => S.translate(m.text, m.to, m.lang)).then(ar => process.send({ translate: m.translate, ar }), e => { console.error('translate', e?.message); process.send({ translate: m.translate, e: friendly(e) }); }); return; }
    if (m.trstop) { import('./speech.mjs').then(S => S.stopHy()); return; }
    if (m.dl) return; // news of a download, for speech.mjs
    if (m.hyget) { import('./speech.mjs').then(S => S.getHy(p => process.send({ hy: true, p }))).then(() => process.send({ hy: true, done: true }), e => process.send({ hy: true, e: friendly(e) })); return; }
    if (m.model) { import('./speech.mjs').then(S => S.getModel(m.mk, (p, note) => process.send({ model: true, p, note }))).then(() => process.send({ model: true, done: true }), e => process.send({ model: true, e: friendly(e) })); return; }
    if (m.warm) { process.send({ warm: true }); return; }
    if (m.prep) { if (!officeP) loChain = loChain.then(office).catch(() => {}).then(restOffice); return; } // a Word or Excel file is being dragged: its engine gets ready meanwhile
    if (m.cancel) { if (JOB.cancel(m.cancel)) import('./speech.mjs').then(S => S.cancelFor?.(m.cancel)); return; } // stop one job: its programs are killed, the others go on
    wait.push(() => JOB.run(m.id, async () => { const st = JOB.current(); if (st.cancelled) return; process.send({ id: m.id, state: 'run' }); let last = 0;
      try { const out = await convert(m, (p, note) => { if (st.cancelled) return; const n = Date.now(); if (n - last > 100) { last = n; process.send({ id: m.id, state: 'run', p, note }); } }); if (st.cancelled) { for (const f of [].concat(out || [])) try { fs.rmSync(f, { force: true }); } catch {} return; } process.send({ id: m.id, state: 'done', out }); }
      catch (e) { if (st.cancelled) return; console.error(e); process.send({ id: m.id, state: 'err', msg: friendly(e), pw: e.pw && e.file }); } })); pump();
  });
  process.on('disconnect', () => process.exit());
}

export { lo, put, putMany, free, decode, loadImage, iwork, media, pdfSquash, openLib, asPdf, imagesPdf, FFMPEG, S, X, P, M };
