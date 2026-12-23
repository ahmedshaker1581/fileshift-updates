// Reads scanned pages (Arabic + English) on this computer. Returns the same page shape as readPage().
import fs from 'fs'; import os from 'os'; import path from 'path'; import { execFile } from 'child_process'; import { fileURLToPath } from 'url'; import { layout } from './pdfread.mjs';
const DATA = process.env.OCR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'), AR = /[\u0600-\u06FF]/;
const strip = s => s.replace(/[\u200e\u200f\u202a-\u202e|]/g, '').trim(), med = a => [...a].sort((x, y) => x - y)[a.length >> 1];

// page tilt: the angle whose row sums are the sharpest
async function tilt(sharp, g) {
  const score = async a => { const { data, info } = await sharp(g).resize({ width: 700 }).rotate(a, { background: '#fff' }).grayscale().raw().toBuffer({ resolveWithObject: true }), { width: w, height: h, channels: c } = info; let s = 0, p = 0; for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) r += 255 - data[(y * w + x) * c]; if (y) s += (r - p) ** 2; p = r; } return s / (w * h); };
  let best = 0, bs = await score(0); for (const step of [1, .25]) { const c = best; for (let k = -3; k <= 3; k++) if (k) { const s = await score(c + k * step); if (s > bs * 1.02) { bs = s; best = c + k * step; } } } return best;
}
// long straight lines = table borders. They are erased (they confuse the reader) and used to find the cells.
function rules(px, w, h) {
  const dark = (x, y) => px[y * w + x] < 225, H = [], V = [], min = 130;
  const scan = (n, m, at, out) => { for (let i = 0; i < n; i++) { let s = -1, miss = 0, last = 0; for (let j = 0; j <= m; j++) { const d = j < m && (at(i, j) || (i > 0 && at(i - 1, j)) || (i + 1 < n && at(i + 1, j))); if (d) { if (s < 0) s = j; last = j; miss = 0; } else if (s >= 0 && (++miss > 8 || j === m)) { if (last - s >= min) out.push({ p: i, a: s, b: last }); s = -1; miss = 0; } } } };
  scan(h, w, (y, x) => dark(x, y), H); scan(w, h, (x, y) => dark(x, y), V);
  const merge = l => { const o = []; for (const r of l) { const g = o.find(q => r.p - q.p1 <= 3 && r.a < q.b + 60 && r.b > q.a - 60); if (g) { g.p1 = r.p; g.a = Math.min(g.a, r.a); g.b = Math.max(g.b, r.b); } else o.push({ p0: r.p, p1: r.p, a: r.a, b: r.b }); } return o.filter(q => q.p1 - q.p0 < 16); };
  return { H: merge(H), V: merge(V) };
}
const uniq = (l, t) => l.sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > t);
function grids({ H, V }) {
  const out = [], used = new Set();
  for (const h0 of H) { if (used.has(h0)) continue; const hs = [h0], vs = new Set(); let grew = true; while (grew) { grew = false; for (const v of V) if (!vs.has(v) && hs.some(h => v.p0 > h.a - 12 && v.p0 < h.b + 12 && v.a < h.p0 + 12 && v.b > h.p0 - 12)) { vs.add(v); grew = true; } for (const h of H) if (!hs.includes(h) && [...vs].some(v => v.p0 > h.a - 12 && v.p0 < h.b + 12 && v.a < h.p0 + 12 && v.b > h.p0 - 12)) { hs.push(h); grew = true; } }
    hs.forEach(h => used.add(h)); const ys = uniq(hs.map(h => (h.p0 + h.p1) >> 1), 20), xs = uniq([...vs].map(v => (v.p0 + v.p1) >> 1), 25); if (ys.length >= 3 && xs.length >= 3) out.push({ ys, xs, vs: [...vs] }); }
  return out;
}
// Apple's own reader (Vision), used when this macOS version reads Arabic; otherwise the bundled reader does the work
const JXA = `ObjC.import('Vision'); ObjC.import('Foundation');
function run(a) { const q = $.VNRecognizeTextRequest.alloc.init; q.recognitionLevel = 0; const all = ObjC.deepUnwrap(q.supportedRecognitionLanguagesAndReturnError(null)) || []; if (a[0] === 'langs') return JSON.stringify(all);
  q.recognitionLanguages = $(all.filter(l => /^ar/.test(l)).slice(0, 1).concat(['en-US'])); q.usesLanguageCorrection = true;
  return JSON.stringify(a.map(p => { const h = $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(p), $.NSDictionary.dictionary); h.performRequestsError($.NSArray.arrayWithObject(q), null); const r = q.results, out = []; for (let i = 0; i < r.count; i++) { const o = r.objectAtIndex(i), c = o.topCandidates(1).objectAtIndex(0), b = o.boundingBox; out.push([ObjC.unwrap(c.string), c.confidence, b.origin.x, b.origin.y, b.size.width, b.size.height]); } return out; })); }`;
const jxa = (...a) => new Promise((ok, no) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', JXA, ...a], { maxBuffer: 1e8, timeout: 120000 }, (e, o, er) => e ? no(new Error(er || e.message)) : ok(JSON.parse(o))));
// Windows' own reader (Windows.Media.Ocr, the one in the Snipping Tool), used when Windows has its Arabic reader; it reads screen text far better than the bundled one
const WINPS = String.raw`param([string]$img)
$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
  $as = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1' })[0]
  function Wait-Op($op, $t) { $k = $as.MakeGenericMethod($t).Invoke($null, @($op)); $k.Wait(-1) | Out-Null; $k.Result }
  $langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
  $ar = $langs | Where-Object { $_ -like 'ar*' } | Select-Object -First 1
  if (-not $img) { @{ langs = $langs; ar = [bool]$ar; max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension } | ConvertTo-Json -Compress; exit 0 }
  if (-not $ar) { '{"err":"nolang"}'; exit 0 }
  $file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($img)) ([Windows.Storage.StorageFile])
  $st = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $out = @()
  foreach ($tag in @($ar) + @($langs | Where-Object { $_ -like 'en*' } | Select-Object -First 1)) { if (-not $tag) { continue }
    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new($tag))
    $res = Wait-Op ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $out += @{ lang = $tag; lines = @($res.Lines | ForEach-Object { @{ w = @($_.Words | ForEach-Object { @{ t = $_.Text; x = $_.BoundingRect.X; y = $_.BoundingRect.Y; w = $_.BoundingRect.Width; h = $_.BoundingRect.Height } }) } }) } }
  $st.Dispose(); ConvertTo-Json -InputObject @{ res = $out } -Depth 8 -Compress
} catch { @{ err = $_.Exception.Message } | ConvertTo-Json -Compress }`;
// a number read with letters that look like digits («IOO%» for 100%, «l5» for 15): only in a word that is otherwise a number
const digitsFix = t => /^[\dIlOo.,%:٫+\-]+$/.test(t) && /[\d%]/.test(t) && /[IlOo]/.test(t) ? t.replace(/[Il]/g, '1').replace(/[Oo]/g, '0') : t;
let psFile; const ps = (...a) => new Promise((ok, no) => { if (!psFile) { psFile = path.join(os.tmpdir(), `fileshift-ocr-${process.pid}.ps1`); fs.writeFileSync(psFile, '\ufeff' + WINPS); }
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psFile, ...a], { windowsHide: true, maxBuffer: 1e8, timeout: 120000, encoding: 'utf8' }, (e, o, er) => { if (e) return no(new Error(er || e.message)); try { ok(JSON.parse(String(o).trim().replace(/^\ufeff/, ''))); } catch { no(new Error('bad reader output ' + String(o).slice(0, 200))); } }); });
let winP; const winOcr = () => winP ??= process.platform !== 'win32' || process.env.NO_WINOCR ? Promise.resolve(null) : ps().then(r => { console.error('windows reader', JSON.stringify(r)); return r?.ar ? r : null; }, e => (console.error('windows reader', e.message), null));
// one picture read by Windows: every line in reading order (an Arabic line right to left, with English and numbers inside it left to right)
async function winLines(sharp, png) {
  const info = await winOcr(); if (!info) return null; let img = png, m = await sharp(png).metadata(), k = 1; const max = info.max || 10000;
  if (Math.max(m.width, m.height) > max) { k = max / Math.max(m.width, m.height); img = await sharp(png).resize({ width: Math.floor(m.width * k) }).png().toBuffer(); }
  const p = path.join(os.tmpdir(), `w${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`); fs.writeFileSync(p, img);
  try { const r = await ps(p); if (r.err) throw new Error(r.err);
    const pass = (r.res || []).map(x => ({ lang: x.lang, lines: (x.lines || []).flatMap(l => cells((l.w || []).filter(w => w.t).map(w => ({ ...w, x0: w.x / k, x1: (w.x + w.w) / k, y0: w.y / k, y1: (w.y + w.h) / k }))).map(w => ({ w }))).map(l => { const ws = (l.w || []).map(w => ({ t: digitsFix(strip(w.t || '')), x0: w.x / k, x1: (w.x + w.w) / k, y0: w.y / k, y1: (w.y + w.h) / k })).filter(w => w.t);
      const ar = ws.filter(w => AR.test(w.t)).length >= ws.filter(w => /[A-Za-z]/.test(w.t)).length && ws.some(w => AR.test(w.t)); let order = [...ws].sort((a, b) => a.x0 - b.x0);
      if (ar) { const runs = []; for (const w of order.reverse()) { const lat = !AR.test(w.t), last = runs.at(-1); if (last && last.lat && lat) last.w.unshift(w); else runs.push({ lat, w: [w] }); } order = runs.flatMap(r => r.w); }
      return { t: order.map(w => w.t).join(' '), x0: Math.min(...ws.map(w => w.x0)), x1: Math.max(...ws.map(w => w.x1)), y0: Math.min(...ws.map(w => w.y0)), y1: Math.max(...ws.map(w => w.y1)), ar }; }).filter(l => l.t) }));
    const A = pass.find(x => /^ar/.test(x.lang))?.lines || [], E = pass.find(x => /^en/.test(x.lang))?.lines || [];
    // the Arabic reader also reads English, but the English one spells it better: a line with no Arabic letters is taken from the English pass where the two overlap
    const over = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)) / Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
    return A.map(l => { if (AR.test(l.t)) return l; const e = E.find(x => !AR.test(x.t) && over(l, x) > .5); return e ? { ...l, t: e.t } : l; });
  } finally { fs.rmSync(p, { force: true }); }
}
// words of one row that stand far apart are cells of a table: each cell is a line of its own
const cells = ws => { const q = [...ws].sort((a, b) => a.x0 - b.x0), h = q.map(w => w.y1 - w.y0).sort((a, b) => a - b)[q.length >> 1] || 1, out = []; let g = [], end = -1e9; for (const w of q) { if (g.length && w.x0 - end > h * 1.8) { out.push(g); g = []; } g.push(w); end = Math.max(end, w.x1); } if (g.length) out.push(g); return out.length < 2 ? [ws] : out.map(c => ws.filter(w => c.includes(w))); };
export const engine = async () => await vision() ? 'apple' : await winOcr() ? 'windows' : 'tesseract';
let vis; const vision = () => vis ??= process.platform !== 'darwin' || process.env.NO_VISION ? Promise.resolve(false) : jxa('langs').then(l => l.some(x => /^ar/.test(x)), e => (console.error('vision', e.message), false));
// a mixed line sometimes comes back in screen order ("0501234567 :رقم الجوال"); put it in reading order
export function reading(t) {
  if (!/(^|\s)[:؛،]\s?[\u0600-\u06FF]/.test(t) || /[\u0600-\u06FF]:(\s|$)/.test(t)) return t;
  const runs = []; for (const w of t.split(/\s+/)) { const a = AR.test(w), l = runs[runs.length - 1]; if (l && l.a === a && !(a && /^[:؛،]/.test(w))) l.w.push(w); else runs.push({ a, w: [w] }); }
  return runs.reverse().map(r => { const x = r.w.join(' '), m = /^([:؛،])\s?(.+)$/.exec(x); return m ? m[2] + m[1] : x; }).join(' ');
}
async function look(sharp, img) { const p = path.join(os.tmpdir(), `v${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`); fs.writeFileSync(p, img); try { const m = await sharp(img).metadata(), [r] = await jxa(p); return r.map(([t, c, x, y, w, h]) => ({ t: reading(strip(t)), c: c * 100, x0: x * m.width, x1: (x + w) * m.width, y0: (1 - y - h) * m.height, y1: (1 - y) * m.height })).filter(v => v.t); } finally { fs.rmSync(p, { force: true }); } }
export async function open() {
  const sharp = (await import('sharp')).default, { createWorker } = (await import('tesseract.js')).default, opt = { langPath: DATA, cacheMethod: 'none', gzip: true, errorHandler: e => console.error('ocr', e) };
  let w, num, ara; let mkP; const T = async () => { if (!w) await (mkP ??= mk()); }; const mk = async () => { [w, num, ara] = await Promise.all([createWorker(['ara', 'eng'], 1, opt), createWorker('eng', 1, opt), createWorker('ara', 1, opt)]); await w.setParameters({ preserve_interword_spaces: '1' }); await ara.setParameters({ tessedit_pageseg_mode: '7' }); await num.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789.,:/%-+' }); };
  let apple = await vision(), winOk = null; if (!apple && !(await winOcr())) await T();
  return { close: () => Promise.all([w, num, ara].map(x => x?.terminate())),
  // text lines of a picture with where they sit (pixels), for copying from scanned pages
  async lines(png) { if (winOk !== false && process.platform === 'win32') try { const r = await winLines(sharp, png); if (r) return r; winOk = false; } catch (e) { console.error('windows reader', e.message); winOk = false; }
    if (apple) try { return (await look(sharp, png)).filter(v => v.t?.trim()).map(v => ({ t: v.t, x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1 })); } catch (e) { console.error('vision', e.message); apple = false; await T(); }
    await (await T(), w).setParameters({ tessedit_pageseg_mode: '3' }); const { data } = await (await T(), w).recognize(png, {}, { blocks: true, text: false });
    return (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).flatMap(l => { const c = cells(l.words.map(x => ({ x, x0: x.bbox.x0, x1: x.bbox.x1, y0: x.bbox.y0, y1: x.bbox.y1 }))); return c.length < 2 ? [l] : c.map(g => ({ words: g.map(q => q.x), confidence: l.confidence, bbox: { x0: Math.min(...g.map(q => q.x0)), x1: Math.max(...g.map(q => q.x1)), y0: Math.min(...g.map(q => q.y0)), y1: Math.max(...g.map(q => q.y1)) } })); }).map(l => ({ t: reading(strip(l.words.map(x => x.text).join(' '))), x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1, c: l.confidence })).filter(l => l.t.trim() && (l.c ?? 99) > 35); },
  async boxes(png) { if (apple) return look(sharp, png); await (await T(), w).setParameters({ tessedit_pageseg_mode: '11' }); const { data } = await (await T(), w).recognize(png, {}, { blocks: true, text: false }); return (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).map(l => l.words.filter(x => strip(x.text).length > 1 && x.confidence > 45)).filter(ws => ws.length).map(ws => ({ x0: Math.min(...ws.map(x => x.bbox.x0)), y0: Math.min(...ws.map(x => x.bbox.y0)), x1: Math.max(...ws.map(x => x.bbox.x1)), y1: Math.max(...ws.map(x => x.bbox.y1)) })); }, async read(png, pw, ph, dpi = 300) {
    const k = 72 / dpi, a = await tilt(sharp, png), { data: px, info } = await sharp(png).rotate(a, { background: '#fff' }).flatten({ background: '#fff' }).grayscale().median(3).raw().toBuffer({ resolveWithObject: true }), W = info.width, H = info.height; let g = px;
    if (info.channels > 1) { g = Buffer.alloc(W * H); for (let i = 0; i < g.length; i++) g[i] = px[i * info.channels]; }
    { const n = new Uint32Array(256); for (const v of g) n[v]++; let bg = 200; for (let v = 120; v < 250; v++) if (n[v] > n[bg]) bg = v; if (n[255] > W * H * .4) bg = 255; let ink = 0, c = 0; while (ink < 100 && (c += n[ink]) < W * H * .002) ink++; // paper to white, ink to black
      const top = Math.max(ink + 30, bg - 30), lut = Uint8Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, (v - ink) * 255 / (top - ink)))); for (let i = 0; i < g.length; i++) g[i] = lut[g[i]]; }
    const all = rules(g, W, H); const tables = grids(all), near = (v, l) => l.some(x => Math.abs(x - v) < 24), inT = (q, f) => tables.some(t => near((q.p0 + q.p1) / 2, f ? t.ys : t.xs)), r = { H: all.H.filter(q => q.b - q.a > 600 || inT(q, 1)), V: all.V.filter(q => q.b - q.a > 400 || inT(q, 0)) }, paint = (x0, y0, x1, y1) => { for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) g.fill(255, y * W + Math.max(0, x0), y * W + Math.min(W, x1 + 1)); };
    for (const h of r.H) paint(h.a - 2, h.p0 - 3, h.b + 2, h.p1 + 3); for (const v of r.V) paint(v.p0 - 3, v.a - 2, v.p1 + 3, v.b + 2);
    const obs = apple ? await (async () => { // Apple's reader does best on the untouched page
      try { const { data, info: i } = await sharp(png).rotate(a, { background: '#fff' }).flatten({ background: '#fff' }).png().toBuffer({ resolveWithObject: true }); return { list: await look(sharp, data), page: data, w: i.width, h: i.height }; } catch (e) { console.error('vision', e.message); apple = false; await T(); return null; } })() : null;
    const raw = { raw: { width: W, height: H, channels: 1 } }, crop = (src, x, y, cw, ch, pad = 20) => sharp(src, raw).extract({ left: x, top: y, width: cw, height: ch }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#fff' }).png().toBuffer();
    const full = Buffer.from(g); for (const t of tables) for (let y = t.ys[0]; y <= t.ys.at(-1); y++) full.fill(255, y * W + t.xs[0], y * W + t.xs.at(-1));
    const words = async (img, psm, ox, oy) => { if (apple) try { return (await look(sharp, img)).map(v => ({ ws: [{ ...v, x0: v.x0 + ox, x1: v.x1 + ox, y0: v.y0 + oy, y1: v.y1 + oy }], y: v.y1 - (v.y1 - v.y0) * .22 + oy })); } catch (e) { console.error('vision', e.message); apple = false; await T(); } await (await T(), w).setParameters({ tessedit_pageseg_mode: psm }); const { data } = await (await T(), w).recognize(img, {}, { blocks: true, text: false }), out = []; for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) { const ws = l.words.filter(x => strip(x.text) && x.confidence > 25).map(x => ({ t: strip(x.text), c: x.confidence, x0: x.bbox.x0 + ox, x1: x.bbox.x1 + ox, y0: x.bbox.y0 + oy, y1: x.bbox.y1 + oy })); if (ws.length) out.push({ ws, y: (l.baseline ? (l.baseline.y0 + l.baseline.y1) / 2 : l.bbox.y1) + oy }); } return out; };
    const one = async (src, x, y, cw, ch) => { // one line on its own, cropped tight; used where the normal reader saw nothing
      let X0 = cw, X1 = -1, Y0 = ch, Y1 = -1; for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) if (src[(y + j) * W + x + i] < 130) { if (i < X0) X0 = i; if (i > X1) X1 = i; if (j < Y0) Y0 = j; if (j > Y1) Y1 = j; } if (X1 < 0) return [];
      const l = Math.max(0, x + X0 - 6), t = Math.max(0, y + Y0 - 6), r = Math.min(W, x + X1 + 7), b = Math.min(H, y + Y1 + 7), img = await crop(src, l, t, r - l, b - t, 30); let o = await words(img, '7', l - 30, t - 30); if (o.length) return o;
      await (await T(), ara).setParameters({ tessedit_pageseg_mode: '13' }); const { data } = await (await T(), ara).recognize(img); await (await T(), ara).setParameters({ tessedit_pageseg_mode: '7' }); const s = strip(data.text).split(/\s+/).filter((v, i, a) => !(/^[0٠.,'`]+$/.test(v) && a.length > 1)).join(' '); return s && data.confidence > 30 ? [{ ws: [{ t: s, c: data.confidence, x0: l, x1: r, y0: t, y1: b }], y: b }] : []; };
    // figures are read a second time with a digits-only reader: amounts matter most
    const digits = async ls => { if (apple) return ls;
      // a stray Latin scrap inside an Arabic line is usually a misread Arabic word: ask the Arabic-only reader
      for (const l of ls) if (l.ws.some(x => AR.test(x.t))) for (const x of l.ws) if (/[A-Za-z]/.test(x.t) && (AR.test(x.t) || x.t.length < 4 || x.c < 60)) { const X = Math.max(0, x.x0 - 8), Y = Math.max(0, x.y0 - 14), { data } = await (await T(), ara).recognize(await crop(g, X, Y, Math.min(W - X, x.x1 - X + 9), Math.min(H - Y, x.y1 - Y + 15), 30)), t = strip(data.text).replace(/\s+/g, ' '); if (AR.test(t) && data.confidence > 40) x.t = t; else if (x.c < 60) x.t = ''; }
      for (const l of ls) l.ws = l.ws.filter(x => x.t); ls = ls.filter(l => l.ws.length); for (const l of ls) for (const x of l.ws) if (/\d/.test(x.t) && !AR.test(x.t) && !/[A-Za-z]/.test(x.t)) { const X = Math.max(0, x.x0 - 4), Y = Math.max(0, x.y0 - 6), { data } = await (await T(), num).recognize(await crop(g, X, Y, Math.min(W - X, x.x1 - X + 5), Math.min(H - Y, x.y1 - Y + 7))); const t = data.text.replace(/\s/g, ''); if (t && data.confidence > 70 && /\d/.test(t)) x.t = t; x.t = x.t.replace(/^%([\d.,]+)$/, '$1%'); } return ls; };
    const row = v => ({ ws: [v], y: v.y1 - (v.y1 - v.y0) * .22 }), inside = (v, t) => { const x = (v.x0 + v.x1) / 2, y = (v.y0 + v.y1) / 2; return x > t.xs[0] && x < t.xs.at(-1) && y > t.ys[0] && y < t.ys.at(-1); };
    let lines = obs ? obs.list.filter(v => !tables.some(t => inside(v, t))).map(row) : await words(await sharp(full, raw).png().toBuffer(), '3', 0, 0);
    // lines the page analysis skipped (often headings) are found by their ink and read on their own
    if (!obs) { const got = new Uint8Array(H); for (const l of lines) for (const x of l.ws) got.fill(1, Math.max(0, x.y0 - 4), Math.min(H, x.y1 + 4)); let s = -1; for (let y = 0; y <= H; y++) { let n = 0; if (y < H && !got[y]) for (let x = 0; x < W; x++) if (full[y * W + x] < 130) n++; if (n > 3) { if (s < 0) s = y; } else if (s >= 0) { if (y - s > 22 && y - s < 400) { const t = Math.max(0, s - 6), h = Math.min(H, y + 6) - t; lines.push(...y - s > 130 ? await words(await crop(full, 0, t, W, h, 30), '6', -30, t - 30) : await one(full, 0, t, W, h)); } s = -1; } } }
    lines = await digits(lines); const glyphs = [], hs = lines.map(l => med(l.ws.map(x => x.y1 - x.y0)) * k * (obs ? .74 : 1.08)), m = hs.length ? med(hs) : 11;
    lines.forEach((l, i) => { const size = Math.max(7, Math.round(hs[i] > m * .65 && hs[i] < m * 1.35 ? m : hs[i])); for (const x of l.ws) glyphs.push({ ch: x.t, x0: x.x0 * k, x1: x.x1 * k, y: l.y * k, size, bold: false, ital: false, col: '000000' }); });
        const page = layout(glyphs, [], pw, ph, true);
    for (const t of tables) { const rows = []; let ar = 0, la = 0;
      for (let i = 0; i + 1 < t.ys.length; i++) { const row = []; for (let j = 0; j + 1 < t.xs.length; j++) { const x = t.xs[j] + 5, y = t.ys[i] + 5, cw = t.xs[j + 1] - x - 5, ch = t.ys[i + 1] - y - 5; let cell = null;
          if (cw > 12 && ch > 12) { let ink = 0; for (let q = y; q < y + ch; q++) for (let z = x; z < x + cw; z++) if (g[q * W + z] < 140) ink++;
            const hit = obs?.list.filter(v => { const mx = (v.x0 + v.x1) / 2, my = (v.y0 + v.y1) / 2; return my > y - 5 && my < y + ch + 5 && mx > x - 5 && mx < x + cw + 5 && v.x0 > x - 25 && v.x1 < x + cw + 25; });
            if (hit?.length) { const l = hit.sort((p, q) => Math.abs(p.y0 - q.y0) < 12 ? (AR.test(p.t + q.t) ? q.x0 - p.x0 : p.x0 - q.x0) : p.y0 - q.y0).map(v => v.t).join(' ').replace(/^[\s،\\|]+|[\s،\\|]+$/g, ''); if (l) cell = { text: l, rtl: AR.test(l), runs: [{ text: l, size: 11, bold: false, ital: false, col: '000000' }] }; }
            else if (ink > 25) { let ls = await digits(await words(await crop(g, x, y, cw, ch, 24), '6', x - 24, y - 24)); if (!ls.length || med(ls.flatMap(l => l.ws.map(v => v.c))) < 60) { const q = await one(g, x, y, cw, ch); if (q.length) ls = await digits(q); } if (ls.length) { const sg = ls.flatMap(l => { const q = layout(l.ws.map(v => ({ ch: v.t, x0: v.x0 * k, x1: v.x1 * k, y: l.y * k, size: 11, bold: false, ital: false, col: '000000' })), [], pw, ph).lines[0]; const o = q ? q.segs : []; return o.some(s => s.rtl) ? o.reverse() : o; }), runs = sg.flatMap((s, n) => n ? [{ ...s.runs[0], text: ' ' }, ...s.runs] : s.runs); const text = runs.map(v => v.text).join('').trim(); cell = text ? { text, runs, rtl: sg.some(s => s.rtl) } : null; } } }
          if (cell) cell.rtl ? ar++ : /[A-Za-z]/.test(cell.text) && la++; row.push(cell); } rows.push(row); }
      const rtl = ar > 0 && ar >= la, widths = t.xs.slice(1).map((x, j) => (x - t.xs[j]) * k); if (rtl) { rows.forEach(v => v.reverse()); widths.reverse(); }
      if (rows.some(v => v.some(Boolean))) { page.blocks.push({ type: 'table', y: t.ys[0] * k, rtl, rows, widths }); page.lines.push({ y: t.ys[0] * k, size: 11, segs: [{ x0: t.xs[0] * k, x1: t.xs.at(-1) * k, rtl, runs: [], text: '' }] }); } }
    if (!page.cols) { page.blocks.sort((p, q) => p.y - q.y); page.lines.sort((p, q) => p.y - q.y); } return page; // two columns keep their reading order
  } };
}
