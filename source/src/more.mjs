// E-books and archives
import fs from 'fs'; import path from 'path'; import os from 'os'; import { createRequire } from 'module'; import { execFile } from 'child_process'; import { promisify } from 'util';
const require = createRequire(import.meta.url), run = (c, a, o) => promisify(execFile)(c, a, { windowsHide: true, ...o }), MAC = process.platform === 'darwin', E = m => { throw new Error(m); };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- e-books ----------
export async function epub(html, title) {
  const Z = require('jszip'), z = new Z(), rtl = /[\u0600-\u06FF]/.test(html); let n = 0; const imgs = [];
  let body = html.replace(/src="data:image\/(png|jpe?g|gif|svg\+xml);base64,([^"]+)"/g, (_, t, d) => { const e = t === 'svg+xml' ? 'svg' : t.replace('jpeg', 'jpg'), f = `img${++n}.${e}`; imgs.push([f, 'image/' + t.replace('jpg', 'jpeg')]); z.file('OEBPS/' + f, d, { base64: true }); return `src="${f}"`; });
  body = body.replace(/<(img|br|hr|col)\b([^>]*?)\/?>/g, '<$1$2/>').replace(/&nbsp;/g, '&#160;');
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' }); z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const x = b => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" dir="${rtl ? 'rtl' : 'ltr'}"><head><title>${esc(title)}</title><style>body{line-height:1.6}img{max-width:100%}td{border:1px solid #999;padding:4px}table{border-collapse:collapse}</style></head><body>${b}</body></html>`;
  z.file('OEBPS/c.xhtml', x(body)); z.file('OEBPS/nav.xhtml', x(`<nav epub:type="toc"><ol><li><a href="c.xhtml">${esc(title)}</a></li></ol></nav>`));
  z.file('OEBPS/b.opf', `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">urn:uuid:${require('crypto').randomUUID()}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:language>${rtl ? 'ar' : 'en'}</dc:language><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata><manifest><item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/>${imgs.map(([f, t], i) => `<item id="m${i}" href="${f}" media-type="${t}"/>`).join('')}</manifest><spine${rtl ? ' page-progression-direction="rtl"' : ''}><itemref idref="c"/></spine></package>`);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
export async function toMd(html) { const T = require('turndown'), t = new T({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' }); t.remove(['style', 'script', 'title']); t.addRule('img', { filter: 'img', replacement: () => '' });
  t.addRule('table', { filter: 'table', replacement: (_, n) => { const r = Array.prototype.slice.call(n.getElementsByTagName('tr')).map(tr => Array.prototype.slice.call(tr.childNodes).filter(c => /^T[DH]$/i.test(c.nodeName)).map(c => c.textContent.trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|'))); if (!r.length) return ''; const w = Math.max(...r.map(x => x.length)), l = x => '| ' + Array.from({ length: w }, (_, i) => x[i] || '').join(' | ') + ' |'; return '\n\n' + [l(r[0]), '|' + ' --- |'.repeat(w), ...r.slice(1).map(l)].join('\n') + '\n\n'; } });
  return t.turndown(html); }

// ---------- archives ----------
const WIN = process.platform === 'win32', TAR = MAC ? '/usr/bin/tar' : WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
// Windows has no zip command, so zip files are read and written here; nothing is ever written outside the target folder
async function unzipJs(src, d) { const z = await (await import('jszip')).default.loadAsync(fs.readFileSync(src)); for (const f of Object.values(z.files)) { const n = f.name.replace(/\\/g, '/').split('/').filter(s => s && s !== '.' && s !== '..').map(s => s.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || '_'); if (!n.length) continue; const p = path.join(d, ...n); if (f.dir) fs.mkdirSync(p, { recursive: true }); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await f.async('nodebuffer')); } } }
async function zipJs(dir, items, out) { const z = new (await import('jszip')).default(), add = (p, n) => { const s = fs.statSync(p); if (s.isDirectory()) { z.folder(n); for (const f of fs.readdirSync(p)) add(path.join(p, f), n + '/' + f); } else z.file(n, fs.createReadStream(p), { date: s.mtime }); }; for (const i of items) { const n = i.replace(/^\.[\\/]/, ''); add(path.join(dir, n), n.replace(/\\/g, '/')); } const { pipeline } = await import('stream/promises'); await pipeline(z.generateNodeStream({ streamFiles: true, compression: 'DEFLATE' }), fs.createWriteStream(out)); }
export async function extract(src, d) {
  const e = path.extname(src).toLowerCase(), inner = path.basename(src).replace(/\.[^.]+$/, '');
  if (['.gz', '.bz2', '.xz'].includes(e) && !/\.tar$/i.test(inner)) { const out = path.join(d, inner || 'file'); if (e === '.gz') { const z = await import('zlib'), p = await import('stream/promises'); return p.pipeline(fs.createReadStream(src), z.createGunzip(), fs.createWriteStream(out)); } if (e === '.bz2' && WIN) E('فك BZ2 منفردًا غير مدعوم على ويندوز'); if (e === '.bz2') { const { stdout } = await run('/usr/bin/bunzip2', ['-c', src], { encoding: 'buffer', maxBuffer: 2e9 }); return fs.writeFileSync(out, stdout); } E('فك XZ منفردًا غير مدعوم'); }
  if (['.zip', '.jar'].includes(e)) return WIN ? unzipJs(src, d) : MAC ? run('/usr/bin/ditto', ['-x', '-k', src, d], { maxBuffer: 1e8 }) : run('unzip', ['-q', src, '-d', d]);
  if (WIN || process.env.FS_TARJS) { if (await sz(['x', '-y', '-bd', '/src/' + path.basename(src), '-o/out'], { src: path.dirname(src), out: d })) E('الملف تالف أو صيغته غير مدعومة');
    const l = fs.readdirSync(d); if (l.length === 1 && /\.tar$/i.test(l[0]) && /\.(t[gbx]z2?|gz|bz2|xz)$/.test(e)) { const t = 'fs-inner.tmp'; fs.renameSync(path.join(d, l[0]), path.join(d, t)); try { if (await sz(['x', '-y', '-bd', '-ttar', '/out/' + t, '-o/out'], { out: d })) E('الملف تالف أو صيغته غير مدعومة'); } finally { fs.rmSync(path.join(d, t), { force: true }); } } return; }
  await run(TAR, ['-xf', src, '-C', d], { maxBuffer: 1e8 });
}
// Windows' own tar.exe can't read or write names with Arabic letters, so 7-Zip (built in, as WebAssembly) does the work there. Answers its exit code
async function sz(args, dirs, cwd) { const err = [], z = await require('module').createRequire(new URL('../vendor/node_modules/', import.meta.url))('7z-wasm')({ print: () => {}, printErr: t => err.push(t) }); for (const k in dirs) { z.FS.mkdir('/' + k); z.FS.mount(z.NODEFS, { root: dirs[k] }, '/' + k); } if (cwd) z.FS.chdir(cwd);
  let c; try { c = z.callMain(args) ?? 0; } catch (e) { c = e?.status ?? 2; err.push(String(e?.message || e)); } if (c > 1) console.error('7z', c, err.join(' ').slice(-400)); return c > 1 ? c : 0; }
// a .tar written here: names in UTF-8 (pax), one file after another, so size is no problem
async function* tarJs(dir, items) {
  const head = (n, size, type, t) => { const b = Buffer.alloc(512), put = (s, at, l) => b.write(s, at, l, 'latin1'), oct = (v, at, l) => put(v.toString(8).padStart(l - 1, '0'), at, l); Buffer.from(n).copy(b, 0, 0, 100); oct(type === '5' ? 0o755 : 0o644, 100, 8); oct(0, 108, 8); oct(0, 116, 8); oct(Math.min(size, 0o77777777777), 124, 12); oct(Math.max(0, Math.floor(t / 1000)), 136, 12); b.fill(32, 148, 156); put(type, 156, 1); put('ustar\x0000', 257, 8); let c = 0; for (const x of b) c += x; put(c.toString(8).padStart(6, '0') + '\0 ', 148, 8); return b; }, pad = n => Buffer.alloc((512 - n % 512) % 512);
  const rec = (k, v) => { const r = ` ${k}=${v}\n`, l = Buffer.byteLength(r); let n = l; while (n !== l + String(n).length) n = l + String(n).length; return Buffer.from(n + r); };
  async function* add(p, n) { const s = fs.statSync(p), d = s.isDirectory(), name = d ? n + '/' : n, size = d ? 0 : s.size; if (Buffer.byteLength(name) > 100 || /[^\x20-\x7e]/.test(name) || size > 0o77777777777) { const x = Buffer.concat([rec('path', name), ...(size > 0o77777777777 ? [rec('size', size)] : [])]); yield head('PaxHeader', x.length, 'x', s.mtimeMs); yield x; yield pad(x.length); }
    yield head(/[^\x20-\x7e]/.test(name) ? 'file' : name, size, d ? '5' : '0', s.mtimeMs); if (d) for (const f of fs.readdirSync(p)) yield* add(path.join(p, f), n + '/' + f); else if (size) { let got = 0; for await (const c of fs.createReadStream(p, { end: size - 1 })) { got += c.length; yield c; } if (got !== size) E('تعذّر ضغط الملف'); yield pad(size); } }
  for (const i of items) { const n = i.replace(/^\.[\\/]/, '').replace(/\\/g, '/'); yield* add(path.join(dir, n), n); } yield Buffer.alloc(1024);
}
async function tarPack(dir, items, out, type) { const { pipeline } = await import('stream/promises'), { Readable } = await import('stream'), src = () => Readable.from(tarJs(dir, items), { objectMode: false });
  if (type === 'tgz') return pipeline(src(), (await import('zlib')).createGzip(), fs.createWriteStream(out)); return pipeline(src(), fs.createWriteStream(out));
}
export async function pack(dir, items, out, type) {
  if (type === 'zip') return WIN ? zipJs(dir, items, out) : MAC ? run('/usr/bin/zip', ['-qryX', out, ...items], { cwd: dir, maxBuffer: 1e8 }) : run('zip', ['-qry', out, ...items], { cwd: dir });
  if (type === '7z' && (WIN || process.env.FS_TARJS)) { if (await sz(['a', '-y', '-bd', '-mx5', '/out/' + path.basename(out), ...items.map(i => './' + i.replace(/^\.[\\/]/, '').replace(/\\/g, '/'))], { in: dir, out: path.dirname(out) }, '/in')) E('تعذّر ضغط الملف'); return; }
  if (WIN || process.env.FS_TARJS) return tarPack(dir, items, out, type);
  return run(TAR, [type === '7z' ? '-cf' : type === 'tgz' ? '-czf' : '-cf', out, ...(type === '7z' ? ['--format=7zip'] : []), ...items], { cwd: dir, maxBuffer: 1e8, env: { ...process.env, COPYFILE_DISABLE: '1' } });
}
