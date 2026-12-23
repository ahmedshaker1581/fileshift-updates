// Windows: notices a file being dragged from Explorer or the desktop while Shift / Ctrl / Alt is pressed.
const { spawn } = require('child_process'), path = require('path');
module.exports = function watch({ keys, onWheel, onRelease, onMove, onCancel }, log = () => {}) {
  const k = require('koffi'), u = k.load('user32.dll'); k.struct('FS_POINT', { x: 'long', y: 'long' });
  const key = u.func('short __stdcall GetAsyncKeyState(int vk)'), pos = u.func('bool __stdcall GetCursorPos(_Out_ FS_POINT *p)'), at = u.func('void * __stdcall WindowFromPoint(FS_POINT p)'), root = u.func('void * __stdcall GetAncestor(void *w, uint flags)');
  const cls = u.func('int __stdcall GetClassNameW(void *w, _Out_ uint16_t *buf, int n)'), find = u.func('void * __stdcall FindWindowW(str16 c, str16 n)'), visible = u.func('bool __stdcall IsWindowVisible(void *w)'), title = u.func('int __stdcall GetWindowTextW(void *w, _Out_ uint16_t *buf, int n)');
  const text = (f, w) => { const b = new Uint16Array(512), n = f(w, b, 512); return Buffer.from(b.buffer, 0, n * 2).toString('utf16le'); }, held = v => (key(v) & 0x8000) !== 0;
  // a small helper asks Explorer which files are selected
  let ps, buf = '', wait = []; const start = () => { ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'select.ps1')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); buf = '';
    ps.stdout.setEncoding('utf8'); ps.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); let r = []; try { r = JSON.parse(l); } catch {} wait.shift()?.([].concat(r).filter(x => typeof x === 'string' && /^([A-Za-z]:|\\\\)/.test(x))); } });
    ps.on('error', e => log('helper', e.message)); ps.on('exit', () => { const w = wait; wait = []; w.forEach(f => f([])); if (!stopped) setTimeout(start, 3000); }); ps.stdin.on('error', () => {}); };
  let stopped = false; start(); process.on('exit', () => { stopped = true; ps?.kill(); });
  const ask = (h, name) => new Promise(ok => { wait.push(ok); try { ps.stdin.write(`${h}\t${name.replace(/[\t\r\n]/g, ' ')}\n`); } catch { ok([]); } setTimeout(() => ok([]), 1500); });
  const vk = t => ({ shift: 0x10, ctrl: 0x11, alt: 0x12, space: 0x20 })[t] || (/^F\d/.test(t) ? 0x6F + +t.slice(1) : t.charCodeAt(0));
  let down = false, from = null, p0 = null, drag = null, files = [], shown = false, prev = {}, busy = false, n = 0;
  const tick = async () => {
    const d = held(1); const p = {}; pos(p);
    if (!d) { if (shown) onRelease(files); down = false; from = null; drag = null; files = []; shown = false; prev = {}; busy = false; return; }
    if (!down) { down = true; n++; p0 = p; const w = root(at(p), 2), c = w ? text(cls, w) : ''; from = /^(CabinetWClass|ExploreWClass|Progman|WorkerW)$/.test(c) ? { h: k.address(w), desk: /Progman|WorkerW/.test(c), t: text(title, w) } : null; drag = false; return; }
    if (!from || held(0x1B) && (shown && onCancel(), shown = false, from = null, true)) return;
    if (!drag) { if (Math.abs(p.x - p0.x) + Math.abs(p.y - p0.y) < 12) return; const im = find('SysDragImage', null); if (!im || !visible(im)) return; drag = true; const id = n; files = await ask(from.desk ? 0 : from.h, from.t); if (id !== n) return; log('drag', files.length); }
    if (shown) onMove();
    const K = keys(), m = {}; for (const q in K) m[q] = held(vk(K[q]));
    if (!busy) for (const q in m) if (m[q] && !prev[q]) { if (!files.length) { busy = true; const id = n; files = await ask(from.desk ? 0 : from.h, from.t); busy = false; if (id !== n || !down) return; } onWheel(files, q, !shown); shown = true; break; }
    prev = m;
  };
  return setInterval(() => tick().catch(e => log('tick', e.message)), 40);
};
