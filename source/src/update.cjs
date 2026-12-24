// Updates from github.com/ahmedshaker1581/fileshift-updates. latest.json there names the newest version.
// A code update (the usual kind) is downloaded, checked against its SHA-256, unpacked beside the app's data and
// used from the next start (see boot.cjs). When an update needs a new installer, the app only says so and opens
// the download page, because it cannot replace itself.
const { app, net, shell } = require('electron'), path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFile } = require('child_process');
const FEED = process.env.FS_FEED || 'https://raw.githubusercontent.com/ahmedshaker1581/fileshift-updates/main/latest.json', PAGE = 'https://github.com/ahmedshaker1581/fileshift-updates';
const here = path.join(__dirname, '..'), ver = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version; } catch { return '0'; } };
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const shellVer = () => global.FS_SHELL ? ver(global.FS_SHELL) : ver(path.join(process.resourcesPath || here, 'app')) !== '0' ? ver(path.join(process.resourcesPath, 'app')) : ver(here);
// while this code runs from update/current, a new version waits in update/pending and takes its place when the app quits;
// the folder in use is never touched, and its links to the installed app's libraries and ffmpeg are never followed when deleting
const UP = () => path.join(app.getPath('userData'), 'update'), running = () => path.resolve(here) === path.resolve(UP(), 'current');
const target = () => path.join(UP(), running() ? 'pending' : 'current');
function unlinkTree(d) { if (!fs.existsSync(d)) return; for (const n of ['node_modules', 'bin', 'data']) { const l = path.join(d, n); try { if (fs.lstatSync(l).isSymbolicLink()) fs.unlinkSync(l); } catch {} try { fs.rmdirSync(l); } catch {} } fs.rmSync(d, { recursive: true, force: true }); }
// the version being replaced is kept as update/prev if it worked (see boot.cjs), so the app can go back to it
function swap() { const p = path.join(UP(), 'pending'), c = path.join(UP(), 'current'), pv = path.join(UP(), 'prev'); if (!fs.existsSync(path.join(p, 'src', 'main.cjs'))) return; try { const old = path.join(UP(), 'old-' + Date.now()); if (fs.existsSync(c)) { if (fs.existsSync(path.join(c, '.ok')) && ver(c) !== ver(p)) { unlinkTree(pv); fs.renameSync(c, pv); } else fs.renameSync(c, old); } fs.renameSync(p, c); try { unlinkTree(old); } catch {} } catch (e) { console.error('update swap', e.message); } }
const skipped = () => { try { return fs.readFileSync(path.join(UP(), 'skip'), 'utf8').trim(); } catch { return ''; } }, prevVer = () => { const d = path.join(UP(), 'prev'); return fs.existsSync(path.join(d, 'src', 'main.cjs')) ? ver(d) : ''; };
let state = { state: 'idle' }, tell = () => {}, busy = null;
let size = 0; const set = s => { state = { size, ...s, current: ver(here) }; tell({ ...state, prev: prevVer(), cur: running(), shell: shellVer() }); };

async function get(url, bin, prog) { const r = await net.fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); if (!bin) return r.json();
  // read piece by piece so the user sees how far the download has got
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = []; let got = 0, last = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(Buffer.from(value)); got += value.length; const n = Date.now(); if (prog && n - last > 250) { last = n; prog(got, total); } } prog?.(got, total); return Buffer.concat(parts); }
// unpacks the .tar.gz in JavaScript, so it does not depend on Windows' own tar.exe (which failed on some computers); only files and folders, nothing outside d
function untarJs(gz, d) { const data = require('zlib').gunzipSync(gz), root = path.resolve(d); let off = 0, long = null, pax = null;
  while (off + 512 <= data.length) { const h = data.subarray(off, off + 512); if (h.every(b => b === 0)) break; const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0[\s\S]*$/, '');
    let name = str(0, 100); const pre = str(345, 500), size = parseInt(str(124, 136).trim() || '0', 8) || 0, type = String.fromCharCode(h[156] || 48); if (pre) name = pre + '/' + name; off += 512; const body = data.subarray(off, off + size); off += Math.ceil(size / 512) * 512;
    if (type === 'L') { long = body.toString('utf8').replace(/\0[\s\S]*$/, ''); continue; } if (type === 'x') { const m = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8')); pax = m ? m[1] : null; continue; } if (type === 'g') continue;
    if (long) { name = long; long = null; } if (pax) { name = pax; pax = null; } name = name.replace(/^\.\//, ''); if (!name || name === '.') continue; const t = path.resolve(root, name); if (t !== root && !t.startsWith(root + path.sep)) throw new Error('bad path ' + name);
    if (type === '5') fs.mkdirSync(t, { recursive: true }); else if (type === '0' || type === '7' || type === '\0') { fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, body); } } }
const ulog = (...a) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'log.txt'), new Date().toISOString() + ' update ' + a.join(' ') + '\n'); } catch {} };
const untar = (f, d) => new Promise((ok, no) => execFile(process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar', ['-xzf', f, '-C', d], { windowsHide: true }, e => e ? no(e) : ok()));

// repair: download the newest version again even if it is already here, and use it from the next start
async function check(manual, repair) {
  if (busy) return busy; busy = (async () => { try {
    set({ state: 'checking' }); const L = await get(FEED), cur = ver(here);
    if (manual) try { fs.rmSync(path.join(UP(), 'skip'), { force: true }); } catch {}
    if (!repair && !manual && L?.version && L.version === skipped()) return set({ state: 'none', latest: cur, manual, skipped: L.version }); // the user went back from this version, or it did not start
    if (!L?.version || (repair ? !newer(L.version, shellVer()) : !newer(L.version, cur))) return set({ state: repair ? 'fresh' : 'none', latest: L?.version || cur, manual });
    const ready = target(); if (!repair && ver(ready) === L.version) return set({ state: 'ready', latest: L.version, notes: L.notes, notes_en: L.notes_en });
    // an update that needs a newer installer than this one
    if (L.shell && newer(L.shell, shellVer())) return set({ state: 'full', latest: L.version, notes: L.notes, notes_en: L.notes_en, url: (process.platform === 'win32' ? L.full?.win : L.full?.mac) || PAGE });
    size = +L.code?.size || 0; if (!L.code?.url || !L.code?.sha256) return set({ state: 'none', latest: cur, manual });
    set({ state: 'downloading', latest: L.version, notes: L.notes, notes_en: L.notes_en, p: 0 }); const buf = await get(L.code.url, true, (got, total) => set({ state: 'downloading', latest: L.version, notes: L.notes, notes_en: L.notes_en, p: total ? got / total : 0, mb: +(got / 1048576).toFixed(1), tmb: total ? +(total / 1048576).toFixed(1) : 0 }));
    if (crypto.createHash('sha256').update(buf).digest('hex') !== String(L.code.sha256).toLowerCase()) throw new Error('الملف الذي تم تنزيله غير سليم');
    set({ state: 'unpacking', latest: L.version, notes: L.notes, notes_en: L.notes_en });
    const up = path.join(app.getPath('userData'), 'update'), tmp = path.join(up, 'new-' + Date.now()), tgz = tmp + '.tar.gz'; fs.mkdirSync(tmp, { recursive: true }); fs.writeFileSync(tgz, buf);
    try { try { untarJs(buf, tmp); } catch (j) { ulog('unpack (js)', j.code || '', j.message); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); await untar(tgz, tmp); } }
    catch (x) { ulog('unpack (tar)', x.code || '', x.message); fs.rmSync(tmp, { recursive: true, force: true }); throw new Error('تعذّر فك ملف التحديث، سيُعاد المحاولة لاحقًا' + (x.code ? ` (${x.code})` : '')); } finally { fs.rmSync(tgz, { force: true }); }
    if (ver(tmp) !== L.version || !fs.existsSync(path.join(tmp, 'src', 'main.cjs'))) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error('ملف التحديث ناقص'); }
    unlinkTree(ready); fs.renameSync(tmp, ready); for (const n of fs.readdirSync(up)) if (/^(failed|new|old)-/.test(n)) try { unlinkTree(path.join(up, n)); } catch {}
    set({ state: 'ready', latest: L.version, notes: L.notes, notes_en: L.notes_en, repaired: !!repair });
  } catch (e) { if (e.status === 404 && state.state === 'checking') return set({ state: 'none', latest: ver(here), manual }); set({ state: 'error', msg: /^[\u0600-\u06FF]/.test(e.message) ? e.message : 'تعذّر التحقق من التحديثات، تأكد من الاتصال بالإنترنت', manual }); } finally { busy = null; } })(); return busy; }

module.exports = {
  start(onState) { tell = onState; setTimeout(() => check(false), 12e3); setInterval(() => check(false), 6 * 3600e3).unref(); },
  check: () => check(true), repair: () => check(true, true), state: () => ({ ...state, current: ver(here), prev: prevVer(), cur: running(), shell: shellVer() }),
  // the new process waits for this one to close (see boot.cjs) instead of giving up
  restart() { app.relaunch({ args: [...process.argv.slice(1).filter(a => a !== '--fs-relaunch'), '--fs-relaunch'] }); app.quit(); },
  rollback() { if (!running()) return false; fs.writeFileSync(path.join(UP(), 'rollback'), '1'); try { unlinkTree(path.join(UP(), 'pending')); } catch {} this.restart(); return true; },
  swap, open: u => shell.openExternal(u || PAGE)
};
