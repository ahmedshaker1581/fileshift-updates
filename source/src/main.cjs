const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, clipboard, screen, shell, dialog, powerSaveBlocker, globalShortcut, systemPreferences, desktopCapturer, session, protocol, net, nativeTheme } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), { fork } = require('child_process');
const F = require('./formats.cjs');
const MAC = process.platform === 'darwin', WIN = process.platform === 'win32', UI = path.join(__dirname, '..', 'ui');
let win, wheel, hud, tray, engine, quitting = false, pending = [];
const cfgFile = () => path.join(app.getPath('userData'), 'settings.json');
// ---------- the app's language: Arabic, or English (the windows translate themselves with ui/i18n.js; menus and dialogs are translated here) ----------
const I18N = require('../ui/i18n.js'), EN = () => cfg.uiLang === 'en', TR = s => EN() ? I18N.tr(s) : s;
const trMenu = t => (t || []).map(i => ({ ...i, ...(i.label ? { label: TR(i.label) } : {}), ...(Array.isArray(i.submenu) ? { submenu: trMenu(i.submenu) } : {}) }));
{ const b = Menu.buildFromTemplate.bind(Menu); Menu.buildFromTemplate = t => b(trMenu(t)); }
const trOpts = o => ({ ...o, ...['title', 'buttonLabel', 'message', 'detail', 'checkboxLabel'].reduce((a, k) => (typeof o[k] === 'string' ? { ...a, [k]: TR(o[k]) } : a), {}), ...(Array.isArray(o.buttons) ? { buttons: o.buttons.map(TR) } : {}), ...(Array.isArray(o.filters) ? { filters: o.filters.map(f => ({ ...f, name: TR(f.name) })) } : {}) });
for (const k of ['showOpenDialog', 'showSaveDialog', 'showMessageBox', 'showOpenDialogSync', 'showSaveDialogSync', 'showMessageBoxSync']) { const f = dialog[k].bind(dialog); dialog[k] = (...a) => f(...a.map(o => o && typeof o === 'object' && !(o instanceof BrowserWindow) ? trOpts(o) : o)); }
ipcMain.on('ui-lang', e => { e.returnValue = EN() ? 'en' : 'ar'; });
let menus = () => {};
// Windows: the «Open with FileShift» line of the right-click menu follows the app's language (the installer wrote it in Arabic)
function winMenuLabel() { if (!WIN) return; const k = 'HKCU\\Software\\Classes\\*\\shell\\FileShift', want = TR('فتح بـ FileShift');
  require('child_process').execFile('reg', ['query', k, '/ve'], { windowsHide: true, encoding: 'utf8' }, (e, o) => { if (e || String(o).includes(want)) return; require('child_process').execFile('reg', ['add', k, '/ve', '/d', want, '/f'], { windowsHide: true }, er => log('right-click label', want, er ? er.message : 'set')); }); }
let cfg = { outDir: null, q: 92, dpi: 200, vq: 20, words: true, watch: [], lang: 'auto', model: 'turbo', wm: '', wmPos: 'br' };
const save = () => fs.writeFileSync(cfgFile(), JSON.stringify(cfg));
const D = require('./download.cjs'), electronFetch = (u, o) => require('electron').net.fetch(u, o);
const BUNDLED = path.join(__dirname, '..', 'data', 'models'); // models that come inside the installer
global.FS_MAIN_LOADED = true; // tells boot.cjs the app has started, whatever happens after
const log = (...a) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'log.txt'), new Date().toISOString() + ' ' + a.join(' ') + '\n'); } catch {} };
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // sound capture in windows that were never clicked must run at once
// right after "restart to update" the old FileShift may still be closing: wait for it rather than quitting. Installers from before 1.9.18 don't wait in boot.cjs,
// and quitting here made them take the new version for a broken one
let gotLock = app.requestSingleInstanceLock(); if (!gotLock && (process.argv.includes('--fs-relaunch') || global.FS_STARTED)) { const z = new Int32Array(new SharedArrayBuffer(4)); for (let i = 0; !gotLock && i < 60; i++) { Atomics.wait(z, 0, 0, 250); gotLock = app.requestSingleInstanceLock(); } }
if (!gotLock) { try { fs.rmSync(path.join(app.getPath('userData'), 'update', 'starting'), { force: true }); } catch {} app.quit(); }

// ---------- queue ----------
const jobs = []; let seq = 0; const running = new Set(); const calls = new Map(); // up to three conversions run at once
const rpc = (fn, ...args) => new Promise((ok, no) => { const id = ++seq; calls.set(id, [ok, no]); engine.send({ rpc: id, fn, args }); });
const EDIT_BATCH = {};
function startEngine() {
  engine = fork(path.join(__dirname, 'engine.mjs'), [], { execPath: process.execPath, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', FS_MODELS: path.join(app.getPath('userData'), 'models'), FS_MODELS2: BUNDLED }, detached: !WIN, windowsHide: true, serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const me = engine; let t0 = Date.now();
  me.stderr.on('data', d => log('engine', String(d).slice(0, 2000))); me.stdout.resume();
  let used = Date.now(); me.on('message', m => { if (m.tired) return fresh(me, m.tired, used); used = Date.now(); if (m.rpc) { const c = calls.get(m.rpc); calls.delete(m.rpc); return c && (m.e ? c[1](new Error(m.e)) : c[0](m.r)); } if (m.warm) { log('warm', Date.now() - t0); global.FS_STARTED?.(); return send(win, 'warm'); } if (m.speech) return heard(m); if (m.translate) return translated(m); if (m.dl) return D.download(m.url, m.dest, { fetch: electronFetch, log, tell: (p, got, total) => { try { me.send({ dl: m.dl, p, got, total }); } catch {} } }).then(() => me.send({ dl: m.dl }), e => { log('download failed', e.message, String(e.detail || '').slice(0, 400)); me.send({ dl: m.dl, e: e.message }); }).catch(() => {}); if (m.hy) return hyGot(m); if (m.model) { model = m.done || m.e ? null : { ...m, mk: model?.mk }; modelErr = m.e || null; return send(win, 'model', { ...m, have: haveModel() }); } const j = jobs.find(j => j.id === m.id); if (!j || !running.has(j)) return; Object.assign(j, { state: m.state, p: m.p, note: m.note, out: m.out, msg: m.msg }); push(j); if (m.state === 'done') { addHist(j); if (j.to === 't:ocrimg' && m.out) addShelf([m.out]); } if (m.pw) askPw(m.pw, m.msg, () => { j.state = 'wait'; j.p = undefined; if (j.batch !== batchNo || batch.every(fin) && batch.length > 1) enrol(j); else batchNo++; push(j); next(); }); if (m.state !== 'run') { running.delete(j); next(); } });
  me.on('exit', () => { hyLost(me); if (me !== engine) return; for (const [id, cb] of speechCalls) { speechCalls.delete(id); try { cb({ e: 'حدثت مشكلة، حاول مرة أخرى' }); } catch {} } for (const [, no] of calls.values()) no(new Error('حدثت مشكلة، حاول مرة أخرى')); calls.clear(); if (model) { model = null; send(win, 'model', { e: 'توقف التحميل، حاول مرة أخرى', have: haveModel() }); } for (const j of running) { Object.assign(j, { state: 'err', msg: 'توقف التحويل فجأة، حاول مرة أخرى' }); push(j); } running.clear(); if (!quitting) { startEngine(); next(); } });
  me.send({ warm: true });
}
// a rested engine that kept a lot of memory is replaced by a new one, only when nothing at all is using it
function fresh(me, mb, used) { if (me !== engine || quitting || Date.now() - used < (+process.env.FS_REST || 5 * 60e3) * .4 || running.size || calls.size || speechCalls.size || hyOn.size || live || model || hyDl || jobs.some(j => j.state === 'wait') || BrowserWindow.getAllWindows().some(w => !w.isDestroyed() && /pdfedit|montage|password/.test(w.webContents.getURL()))) return; log('engine rested, memory given back', mb, 'MB'); killEngine(); startEngine(); }
function killEngine() { const e = engine; engine = null; try { if (WIN) require('child_process').spawnSync('taskkill', ['/PID', String(e.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-e.pid, 'SIGKILL'); } catch {} }
// ---------- passwords (kept in memory only, until the app closes) ----------
const pws = {}; let pwWin, pwAsk;
function askPw(file, msg, then) {
  if (pwWin && !pwWin.isDestroyed()) { pwAsk.more.push([file, msg, then]); return; }
  pwAsk = { file, msg, then, more: [] };
  const w = pwWin = new BrowserWindow({ width: 400, height: 290, resizable: false, minimizable: false, fullscreenable: false, show: false, title: 'ملف محمي', titleBarStyle: MAC ? 'hiddenInset' : 'default', icon: path.join(UI, 'icon.png'), autoHideMenuBar: true, alwaysOnTop: true, backgroundColor: require('electron').nativeTheme.shouldUseDarkColors ? '#1e1e20' : '#f7f5fb', webPreferences: prefs });
  guard(w); w.loadFile(path.join(UI, 'pw.html')); w.once('ready-to-show', () => { w.show(); app.focus({ steal: true }); });
  w.on('closed', () => { if (pwWin !== w) return; pwWin = null; const m = pwAsk.more; pwAsk = null; for (const a of m) { if (pws[a[0]]) a[2](); else askPw(...a); } });
}
ipcMain.handle('pw-init', e => e.sender === pwWin?.webContents ? { name: path.basename(pwAsk.file), msg: pwAsk.msg } : null);
ipcMain.handle('pw-set', async (e, v) => { if (e.sender !== pwWin?.webContents || typeof v !== 'string') return; const { file, then } = pwAsk; let r; try { r = await rpc('locked', [file], { [file]: v }); } catch (x) { return x.message; } if (r) return r.msg; pws[file] = v; pwWin.close(); then(); });
const send = (w, ...a) => w && !w.isDestroyed() && w.webContents.send(...a);
const view = j => ({ id: j.id, name: j.name, kind: j.kind, to: j.to, doneText: F.doneText(j.to), runText: F.runText(j.to), state: j.state, p: j.p, out: j.out, msg: j.msg, quick: j.quick, note: j.note });
// everything added until the queue is empty counts as one batch, so the counter reaches 100% only when all of it is finished
let batch = [], batchNo = 0; const fin = j => j.state === 'done' || j.state === 'err';
function enrol(j) { if (batch.every(fin)) { batch = []; batchNo++; } batch.push(j); j.batch = batchNo; }
function total() { const n = batch.length, ok = batch.filter(j => j.state === 'done').length, bad = batch.filter(j => j.state === 'err').length, p = [...running][0]?.p; return { n, ok, bad, left: n - ok - bad, i: Math.min(n, ok + bad + 1), p: n > 1 ? (ok + bad + (p || 0)) / n : p }; }
function push(j) { if (j.to === 'e:pdfedit') for (const w of peWins.keys()) send(w, 'pejob', view(j)); if (j.to === 'e:montage') for (const w of montages) send(w, 'mtjob', view(j)); send(win, 'job', { ...view(j), all: total() }); if (j.quick || !(win && !win.isDestroyed() && win.isVisible())) hudUpdate(j); }
function add(paths, to, quick, opts, outDir) {
  if (to === 'e:montage' && !opts) return openMontage(paths), [];
  if (to === 'e:office' && !opts) { paths.filter(OF.opens).slice(0, 8).forEach(p => OF.open(p)); return []; }
  if (to === 'e:pdfedit' && !opts) { for (const p of paths.filter(p => F.extOf(p) === 'pdf')) openPdfEdit(p); return []; }
  if (to.startsWith('e:') && !opts && EDIT_BATCH[to] === undefined) return openEditor(to.slice(2), paths), [];
  const out = []; const mk = o => { const j = { id: ++seq, state: 'wait', to, quick, opts, outDir, ...o }; jobs.push(j); enrol(j); out.push(j.id); push(j); };
  if (to === 't:nobg' || to === 't:trar' || to === 't:ai2x') { for (const p of paths) mk({ src: p, name: path.basename(p), kind: F.kindOf(p), ai: true }); aiNext(); return out; }
  if (to === 'pdf1') mk({ srcs: paths, name: `${paths.length} صور في PDF واحد`, kind: 'image' }); else if (['t:merge', 't:mergepdf', 't:zip', 'e:vjoin', 'e:pdfmerge', 'e:collage', 'e:pdfcmp', 't:scanpdf'].includes(to)) mk({ srcs: paths, name: paths.length > 1 ? `${paths.length} ملفات` : path.basename(paths[0]), kind: F.kindOf(paths[0]) }); else for (const p of paths) mk({ src: p, name: path.basename(p), kind: F.kindOf(p) });
  next(); return out;
}
function next() { if (!engine) return; let j; while (running.size < 3 && (j = jobs.find(j => j.state === 'wait' && !j.ai))) { running.add(j); j.state = 'run'; push(j); engine.send({ id: j.id, src: j.src, srcs: j.srcs, to: j.op || j.to, opts: j.opts, cfg: { uiLang: cfg.uiLang, pdfWord: cfg.pdfWord, q: cfg.q, dpi: cfg.dpi, vq: cfg.vq, words: cfg.words, lang: cfg.lang, model: mk(), wm: cfg.wm, wmPos: cfg.wmPos }, pws, outDir: j.outDir || (cfg.outDir && fs.existsSync(cfg.outDir) ? cfg.outDir : null) }); if (j.opts?.data || j.to === 'e:pdfprotect') j.opts = {}; /* a password is never kept, nor written in the history */ } }

// ---------- windows ----------
// right-click on a text box, or on selected text: cut, copy, paste
app.on('web-contents-created', (_, c) => c.on('context-menu', (_, p) => { const w = BrowserWindow.fromWebContents(c), t = p.selectionText?.trim(); if (!w || OF.has(w) /* it has a menu of its own */ || !p.isEditable && !t) return; const f = p.editFlags;
  Menu.buildFromTemplate([...(p.isEditable ? [{ label: 'قص النص', enabled: f.canCut, click: () => c.cut() }] : []), { label: 'نسخ', enabled: !!t, click: () => c.copy() }, ...(p.isEditable ? [{ label: 'لصق', enabled: f.canPaste, click: () => c.paste() }] : []), { label: 'تحديد الكل', click: () => c.selectAll() }]).popup({ window: w }); }));
const OF = require('./office.cjs');
const prefs = { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: false, backgroundThrottling: false };
function guard(w) { w.webContents.on('will-navigate', e => e.preventDefault()); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); }
function openMain() {
  if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 920, height: 640, minWidth: 720, minHeight: 520, show: false, titleBarStyle: MAC ? 'hiddenInset' : 'default', icon: path.join(UI, 'icon.png'), autoHideMenuBar: true, title: 'FileShift', ...(MAC ? { vibrancy: 'sidebar', visualEffectState: 'followWindow', backgroundColor: '#00000000' } : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e20' : '#f6f6f8' }), webPreferences: prefs });
  win.webContents.on('did-finish-load', () => { if (MAC) win.webContents.executeJavaScript("document.documentElement.classList.add('vib')").catch(() => {}); }); // the sidebar shows the system's translucent material, like built-in apps
  win.webContents.on('console-message', e => log('ui', e.message)); guard(win); win.loadFile(path.join(UI, 'index.html')); win.once('ready-to-show', () => win.show()); if (MAC) app.dock.show();
  win.webContents.on('did-finish-load', () => { if (pending.length) { send(win, 'files', info(pending)); pending = []; } });
  win.on('close', e => { if (!quitting && (MAC || WIN)) { e.preventDefault(); win.hide(); dockGo(); } });
}
// the Dock icon goes only when nothing of FileShift is open: hiding it takes a full-screen document off the screen with it, and nobody can reach it again
const upNow = w => !!w && !w.isDestroyed() && (w.isVisible() || w.isMinimized() || w.isFullScreen()), docsUp = () => BrowserWindow.getAllWindows().filter(w => ![win, wheel, hud, shelf, trWin, lview].includes(w) && upNow(w)), dockGo = () => { if (MAC && !quitting && !upNow(win) && !docsUp().length) app.dock.hide(); };
if (MAC) app.on('browser-window-created', (_, w) => w.once('closed', () => setTimeout(() => { if (!quitting && app.isReady()) dockGo(); }, 300)));
// the open files, by name: in the «نافذة» menu and on the Dock icon (Mac), and Ctrl+Tab goes to the next one. A minimized file comes back too
const toDoc = w => { if (!w || w.isDestroyed()) return; if (w.isMinimized()) w.restore(); w.show(); w.focus(); }, docList = () => docsUp().sort((a, b) => a.id - b.id), docName = w => '\u2068' + (w.getTitle().replace(/ — FileShift$/, '') || 'FileShift') + '\u2069'; // kept in one piece, and never translated
function nextDoc(back) { const l = docList(); if (!l.length) return; const i = l.indexOf(BrowserWindow.getFocusedWindow()); toDoc(l[i < 0 ? 0 : (i + (back ? l.length - 1 : 1)) % l.length]); }
const docItems = tick => docList().map(w => ({ label: docName(w), ...(tick ? { type: 'checkbox', checked: w === BrowserWindow.getFocusedWindow() } : {}), click: () => toDoc(w) }));
let docT = null, docSeen = ''; function docsMenu() { if (!MAC) return; clearTimeout(docT); docT = setTimeout(() => { if (quitting || !menus) return; const f = BrowserWindow.getFocusedWindow(), k = docList().map(w => w.id + docName(w) + (w === f)).join('|'); if (k === docSeen) return; docSeen = k; menus(); app.dock.setMenu(Menu.buildFromTemplate(docItems())); }, 150); }
app.on('browser-window-created', (_, w) => { for (const e of ['show', 'hide', 'minimize', 'restore', 'focus', 'closed']) w.on(e, docsMenu); const st = w.setTitle.bind(w); w.setTitle = t => { st(t); docsMenu(); }; w.on('page-title-updated', docsMenu);
  /* taken before the page: the sheet editor keeps the Tab key for itself */ w.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.control && !i.alt && !i.meta && i.key === 'Tab' && docsUp().includes(w) && docsUp().length > 1) { e.preventDefault(); nextDoc(i.shift); } }); });
const overlay = (w, h, file, o = {}) => { const b = new BrowserWindow({ width: w, height: h, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, type: MAC ? 'panel' : undefined, webPreferences: prefs, ...o }); b.setAlwaysOnTop(true, 'pop-up-menu'); /* must stay below macOS's drag level (500), or a dragged file passes straight through to the window behind */ if (MAC) b.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); guard(b); b.loadFile(path.join(UI, file)); return b; };
const W = 380; let cur = null;
// The drop is read from the cursor itself when the button goes up, so it doesn't depend on the overlay being handed the drop
function wedge() { if (!cur?.items.length) return -1; const c = screen.getCursorScreenPoint(), x = c.x - cur.at.x - W / 2, y = c.y - cur.at.y - W / 2, d = Math.hypot(x, y), s = 2 * Math.PI / cur.items.length; return d < 70 || d > 190 ? -1 : Math.floor(((Math.atan2(x, -y) + 2 * Math.PI + s / 2) % (2 * Math.PI)) / s); }
const drag = {
  keys: () => keysNow(),
  onWheel: (f, m, fresh) => showWheel(f, m, fresh),
  onMove: () => { const i = wedge(); if (cur && i !== cur.on) { cur.on = i; send(wheel, 'hover', i); } },
  onCancel: () => { cur = null; send(wheel, 'wheel', null); setTimeout(() => { if (!cur) wheel.hide(); }, 700); },
  onRelease: f => { const i = wedge(), c = cur; if (c && Array.isArray(f) && f.length > c.files.length) c.files = f; /* the full list, if more files arrived after the wheel opened */ cur = null; send(wheel, 'wheel', null); setTimeout(() => { if (!cur) wheel.hide(); }, 700); if (c && i >= 0) c.items[i][0] === 'more' ? more(c.files, c.mode) : dropped(c.files, c.items[i][0]); }
};
function showWheel(files, mode = 'convert', fresh = true) { if (fresh && files?.some?.(f => ['doc', 'sheet', 'slide'].includes(F.kindOf(f)))) try { engine?.send({ prep: true }); } catch {}
  if (!files.length) files = ['']; // Windows only: shown as a plain drop target
  const items = files[0] ? F.wheel(mode, files) : [], c = screen.getCursorScreenPoint(), a = screen.getDisplayNearestPoint(c).bounds;
  const x = Math.round(Math.max(a.x, Math.min(a.x + a.width - W, c.x - W / 2))), y = Math.round(Math.max(a.y, Math.min(a.y + a.height - W, c.y - W / 2)));
  if (fresh) { wheel.setBounds(a); wheel.setIgnoreMouseEvents(false); } const real = wheel.getBounds(); cur = { mode, items, files, at: fresh || !cur ? { x, y } : cur.at, on: -1 }; send(wheel, 'wheel', { keys: keysNow(), mode, items, count: files.length, at: { x: cur.at.x - real.x, y: cur.at.y - real.y }, name: path.basename(files[0]), ext: F.extOf(files[0]) }); wheel.showInactive(); wheel.moveTop(); log('wheel', mode, files.length, items.map(i => i[0]).join(','));
}
let hudTimer;
// the progress window lists every job of the current batch, each with its own progress; it grows to fit (at most 4 lines and a footer)
function hudUpdate(j) {
  const list = j.id ? batch.map(x => ({ ...view(x), ...(x.text ? { doneText: x.text } : {}) })) : [{ ...view(j), ...(j.text ? { doneText: j.text } : {}) }], live = list.filter(x => x.state === 'run' || x.state === 'wait').length;
  const H = 34 + Math.min(4, list.length) * 57 + (list.length > 4 || live > 1 ? 34 : 0), W = 440, a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, bottom = a.y + a.height - 18;
  if (!hud.isVisible()) { hud.setBounds({ x: Math.round(a.x + a.width / 2 - W / 2), y: bottom - H, width: W, height: H }); hud.showInactive(); } else { const r = hud.getBounds(); if (r.height !== H) hud.setBounds({ x: r.x, y: r.y + r.height - H, width: W, height: H }); }
  send(hud, 'hud', { list }); clearTimeout(hudTimer); if (!live) hudTimer = setTimeout(() => hud.hide(), list.some(x => x.state === 'err') ? 6000 : 3500);
}
// ---------- actions on any file ----------
const title = p => p.length > 1 ? p.length + ' ملفات' : path.basename(p[0]);
function note(p, text, err) { hudUpdate({ id: 0, name: title(p), to: 't:zip', state: err ? 'err' : 'done', msg: text, text }); }
const ACT = {
  float: p => addShelf(p),
  airdrop: p => require('./native.cjs')('airdrop', p),
  copy: (p, quiet) => { clipSkip = Date.now() + 4000; if (WIN) require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath @(' + p.map(f => "'" + f.replace(/'/g, "''") + "'").join(',') + ')'], { windowsHide: true }); else require('./native.cjs')('copy', p); if (!quiet) note(p, 'تم النسخ، الصقه في أي مكان'); },
  path: async p => { await clipboard.writeText(p.join('\n')); note(p, 'تم نسخ المسار'); },
  finder: p => shell.showItemInFolder(p[0]),
  terminal: p => { let d = p[0]; if (!fs.statSync(d).isDirectory()) d = path.dirname(d); require('child_process').spawn('/usr/bin/open', ['-a', 'Terminal', d]); },
  move: async p => { app.focus({ steal: true }); const r = await dialog.showOpenDialog({ title: 'نقل إلى', buttonLabel: 'نقل هنا', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled) return; const dir = r.filePaths[0]; let n = 0, skip = 0;
    for (const f of p) { const t = path.join(dir, path.basename(f)); if (fs.existsSync(t)) { skip++; continue; } // never replace a file
      try { fs.renameSync(f, t); } catch (e) { if (e.code !== 'EXDEV') throw e; fs.cpSync(f, t, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true }); fs.rmSync(f, { recursive: true }); } n++; }
    note(p, skip ? `تم نقل ${n}، وتُرك ${skip} في مكانه لوجود ملف بالاسم نفسه` : 'تم النقل إلى ' + path.basename(dir), !n); }
};
// ---------- editor windows ----------
const editors = new Map();
function openEditor(mode, files) {
  const pdfs = files.filter(f => F.extOf(f) === 'pdf'); if (!pdfs.length) return showEditor(mode, files);
  const go = () => rpc('locked', pdfs, pws).then(r => r ? askPw(r.file, r.msg, go) : showEditor(mode, files), e => note(files, e.message, true)); go();
}
function showEditor(mode, files) {
  const t = F.T['e:' + mode]; if (!t || !files.length) return; const big = !['compress', 'meta', 'anorm', 'achan', 'vjoin', 'pdfmerge', 'pdfprotect'].includes(mode);
  const w = new BrowserWindow({ width: big ? 1000 : 520, height: big ? 720 : 600, minWidth: big ? 820 : 460, minHeight: big ? 580 : 460, show: false, title: t[1], titleBarStyle: MAC ? 'hiddenInset' : 'default', icon: path.join(UI, 'icon.png'), autoHideMenuBar: true, backgroundColor: require('electron').nativeTheme.shouldUseDarkColors ? '#1e1e20' : '#f7f5fb', webPreferences: prefs });
  guard(w); w.webContents.on('console-message', e => log('editor', mode, e.message)); editors.set(w.webContents.id, { mode, files }); const id = w.webContents.id; w.on('closed', () => editors.delete(id)); w.loadFile(path.join(UI, 'editor.html')); w.once('ready-to-show', () => { w.show(); app.focus({ steal: true }); }); return w;
}
ipcMain.handle('ed-init', e => { const d = editors.get(e.sender.id); return { mode: d.mode, title: F.T['e:' + d.mode][1], files: info(d.files) }; });
const mine = (e, p) => editors.get(e.sender.id)?.files.includes(p);
ipcMain.handle('ed-rpc', async (e, fn, p, x) => { if (!['image', 'media', 'pdf', 'meta', 'loud', 'text', 'pdfpg', 'pdffind', 'pdfcmp'].includes(fn) || !mine(e, p) || fn === 'pdfcmp' && !mine(e, x)) throw new Error('no'); try { if (fn === 'pdfcmp') { const k = await rpc('locked', [x], pws); if (k) return await new Promise(ok => askPw(x, k.msg, () => rpc('pdfcmp', p, pws[p], x, pws[x]).then(ok, z => ok({ error: z.message })))); } const r = await rpc(fn, p, pws[p], x, pws[x]); if (fn === 'image') return { ...r, data: fs.readFileSync(r.path) }; if (fn === 'media') return { ...r, url: require('url').pathToFileURL(r.play).href }; return r; } catch (x) { return { error: x.message }; } });
ipcMain.handle('ed-more', async (e, kinds) => { const d = editors.get(e.sender.id); const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openFile', 'multiSelections'], filters: [{ name: 'ملفات', extensions: kinds.flatMap(k => F.KIND[k].split(' ')) }] }); d.files.push(...r.filePaths.filter(f => !d.files.includes(f))); return info(r.filePaths); });
ipcMain.handle('ed-done', (e, files, opts) => { const d = editors.get(e.sender.id), w = BrowserWindow.fromWebContents(e.sender); if (!files.length || !files.every(f => d.files.includes(f))) return; if (opts.image && !d.files.includes(opts.image)) delete opts.image; const canvas = opts.data; if (canvas) { opts = { data: Buffer.from(canvas), sfx: opts.sfx, png: opts.png }; mkJob(files.slice(0, 1), 'e:' + d.mode, opts); } else add(files, 'e:' + d.mode, true, opts); w.close(); });
function mkJob(files, to, opts) { const j = { id: ++seq, state: 'wait', to, quick: true, opts, op: 'e:canvas', src: files[0], name: path.basename(files[0]), kind: F.kindOf(files[0]) }; jobs.push(j); enrol(j); push(j); next(); }
// «المزيد» on the wheel: formats go to the main window's list (every format in its menu), tools to the tools page for that file
let moreFiles = null; function more(files, mode) { openMain(); const go = () => { if (mode === 'tools') { moreFiles = files; send(win, 'more', { names: files.map(f => path.basename(f)), kind: F.kindOf(files[0]) }); } else send(win, 'files', info(files)); }; if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(go, 300)); else go(); }
ipcMain.on('more-clear', () => { moreFiles = null; });
// a click on the floating progress window opens the app at the history page, where every job can be stopped
// try a failed or stopped job again, with the same files and choices
ipcMain.on('retry', (_, id) => { const j = jobs.find(j => j.id === id); if (!j || j.state !== 'err') return; const src = j.srcs || (j.src ? [j.src] : []); if (!src.length || !src.every(f => fs.existsSync(f))) return; log('retry', id, j.to); add(src, j.to, j.quick, j.opts, j.outDir); });
ipcMain.on('show-jobs', () => { openMain(); const go = () => send(win, 'goto', 'history'); if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(go, 300)); else go(); });
ipcMain.handle('tool', async (_, to, only) => { if (moreFiles) { const f = moreFiles; moreFiles = null; if (to === 'e:montage') return void openMontage(f); return void add(f, to, true); } if (to === 'e:montage') return void openMontage([]); /* opens with the last project, files are added inside */ let k = Object.keys(F.TOOLS).filter(k => F.TOOLS[k].includes(to)), kinds = k.length ? k : { 'e:vjoin': ['video'], 'e:pdfmerge': ['pdf'], 'e:collage': ['image'], 't:merge': ['audio', 'sheet'], 't:mergepdf': ['doc', 'sheet', 'slide', 'pdf', 'image'], 't:unzip': ['arch'], 't:strip': ['image'] }[to] || Object.keys(F.KIND); let ext = null; if (only) { const [k, x] = only.split(':'); if (F.KIND[k]) kinds = [k]; if (x) ext = x.split('+'); }
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'ملفات', extensions: ext || kinds.flatMap(x => F.KIND[x].split(' ')) }] }); if (!r.canceled) add(r.filePaths, to, true); });
ipcMain.handle('version', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version; } catch { return app.getVersion(); } });
// ---------- updates (see update.cjs) ----------
const U = require('./update.cjs'); let updTold = '';
// what is new in this version, shown once after an update
const changes = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'CHANGES.json'), 'utf8')); } catch { return null; } };
ipcMain.handle('changes', () => { const c = changes(); if (!c) return null; const fresh = cfg.seenVer && cfg.seenVer !== c.version; if (cfg.seenVer !== c.version) { cfg.seenVer = c.version; try { save(); } catch {} } return { ...c, fresh }; });
// «حفظ سجل المشاكل»: the end of the app's log, saved on the desktop so it can be sent for checking
ipcMain.handle('save-log', () => { try { const l = fs.readFileSync(path.join(app.getPath('userData'), 'log.txt'), 'utf8').split('\n').slice(-600).join('\n'), info = `FileShift ${JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version} · ${process.platform} ${os.release()} · ${os.cpus().length} cores ${os.cpus()[0]?.model || ''} · ${Math.round(os.totalmem() / 1073741824)} GB · model ${mk()}\n\n`, f = path.join(app.getPath('desktop'), 'FileShift-log.txt'); let bl = ''; try { bl = '\n\n--- update/boot.log ---\n' + fs.readFileSync(path.join(app.getPath('userData'), 'update', 'boot.log'), 'utf8').split('\n').slice(-80).join('\n') + `\nfolders: ${fs.readdirSync(path.join(app.getPath('userData'), 'update')).join(', ')}`; } catch {} fs.writeFileSync(f, info + l + bl); shell.showItemInFolder(f); return f; } catch (e) { return null; } });
ipcMain.handle('upd', (ev, a) => { const re = f => OF.askAll('update', BrowserWindow.fromWebContents(ev.sender)).then(ok => ok ? f() : false); /* unsaved documents are asked about here, in the window where it was pressed */ if (a === 'check') return U.check().then(U.state); if (a === 'repair') return U.repair().then(U.state); if (a === 'rollback') return re(() => U.rollback()); if (a === 'restart') return re(() => U.restart()); if (a === 'open') return U.open(U.state().url); return U.state(); });
ipcMain.handle('tools', () => ({ T: F.T, TOOLS: F.TOOLS, DESC: F.DESC }));

// ---------- live translation: sound playing on the computer, a few seconds at a time, written in a window of its own ----------
let live = null, trSeq = 0; const trCalls = new Map();
// translation runs in a hidden page (WebAssembly), which works inside Electron where the native runtime crashes
let trWin = null;
function translator() { if (trWin && !trWin.isDestroyed()) return { send: m => trWin.webContents.send('tr', m) };
  const w = trWin = new BrowserWindow({ show: false, width: 300, height: 200, webPreferences: { ...prefs, backgroundThrottling: false } });
  const q = []; let ready = false; w.webContents.once('did-finish-load', () => { ready = true; for (const m of q.splice(0)) w.webContents.send('tr', m); });
  const fail = why => { if (trWin === w) trWin = null; for (const [id, cb] of trCalls) { trCalls.delete(id); cb({ e: why }); } try { w.destroy(); } catch {} };
  w.webContents.on('render-process-gone', (_, d) => { log('translate gone', d.reason); fail('توقفت الترجمة بشكل مفاجئ (' + d.reason + ')'); });
  w.webContents.on('console-message', (e) => { const m = e.message ?? ''; if (/error|fail/i.test(m)) log('translate', String(m).slice(0, 1500)); });
  w.loadURL('fsapp://app/ui/translate.html');
  return { send: m => ready ? w.webContents.send('tr', m) : q.push(m) }; }
ipcMain.on('tr-out', (_, m) => translated({ translate: m.id, ...m }));
// the better text model (see speech.mjs), used when it is downloaded and knows both languages; anything else, or any trouble with it, goes to the hidden page
const HYF = 'Hy-MT2-1.8B-Q4_K_M.gguf', HYL = new Set('zh en fr pt es ja tr ru ar ko th it de vi ms id tl hi pl cs nl fa ur he bn ta uk te kk'.split(' ')), HYOK = process.platform + process.arch === 'darwinarm64' || process.platform + process.arch === 'win32x64' || !!process.env.FS_HYLIB, hyOn = new Map(); let hyBad = 0, hyDl = null;
const haveHy = () => HYOK && !reqDl.hy && fs.existsSync(path.join(app.getPath('userData'), 'models', HYF));
const hyFor = (from, to) => engine && hyBad < 3 && HYL.has(from) && HYL.has(to) && haveHy();
function trAsk(m) { if (!m.plain && engine && hyBad < 3 && HYL.has(m.lang) && HYL.has(m.to || 'ar') && haveHy()) { hyOn.set(m.id, { m, eng: engine }); return engine.send({ translate: m.id, text: m.text, lang: m.lang, to: m.to || 'ar' }); } translator().send(m); }
function hyLost(eng) { for (const [id, { m, eng: e }] of hyOn) { if (e !== eng) continue; hyOn.delete(id); const cb = trCalls.get(id); if (cb && m.big) { trCalls.delete(id); cb({ split: true }); } else if (cb) translator().send(m); } if (reqDl.hy && hyDl === eng) { delete reqDl.hy; send(win, 'reqp', { k: 'hy', e: 'توقف التحميل، حاول مرة أخرى' }); } }
function hyGot(m) { if (m.p !== undefined && !m.done && !m.e) { reqDl.hy = { p: m.p }; return send(win, 'reqp', { k: 'hy', p: m.p }); } delete reqDl.hy; hyBad = 0; log('translation model', m.e || 'downloaded'); send(win, 'reqp', { k: 'hy', done: !!m.done, e: m.e }); }
function translated(m) { const o = hyOn.get(m.translate); if (o) { hyOn.delete(m.translate); if (m.e && trCalls.has(m.translate)) { hyBad++; log('text model failed, using the other one', m.e); if (o.m.big) { const cb = trCalls.get(m.translate); trCalls.delete(m.translate); return cb({ split: true }); } return translator().send(o.m); } hyBad = 0; } const cb = trCalls.get(m.translate); if (!cb) return; if (m.ar !== undefined || m.png || m.e || m.have || m.done) trCalls.delete(m.translate); cb(m); }
// background removal runs in the same hidden page as translation, one picture at a time
let aiBusy = false;
// a whole document into standard Arabic, paragraph by paragraph, as a Word file next to the original
async function trFile(j, done) {
  try { const paras = await rpc('plain', j.src); if (!paras.length) return done('لم أجد نصًا في الملف');
    const all = paras.join(' '), ar = (all.match(/[\u0600-\u06FF]/g) || []).length, la = (all.match(/[A-Za-z]/g) || []).length, cy = (all.match(/[\u0400-\u04FF]/g) || []).length, cj = (all.match(/[\u4E00-\u9FFF]/g) || []).length;
    if (ar > (la + cy + cj) * 2) return done('الملف مكتوب بالعربية بالفعل'); const cnt = r => (all.match(r) || []).length, ko = cnt(/[\uAC00-\uD7AF]/g), ja = cnt(/[\u3040-\u30FF]/g), hi = cnt(/[\u0900-\u097F]/g); const lang = ko > la ? 'ko' : ja > 20 ? 'ja' : hi > la ? 'hi' : /[ğşı]/i.test(all) && /\b(ve|bir|bu|için)\b/i.test(all) ? 'tr' : cy > la ? (/[іїєґ]/i.test(all) ? 'uk' : 'ru') : cj > la ? 'zh' : /[éèêàçùœ]/i.test(all) && /\b(le|la|les|des|est|et)\b/i.test(all) ? 'fr' : /\b(der|die|und|das|ist)\b/i.test(all) ? 'de' : /\b(el|los|las|que|por)\b/.test(all) && /[ñáéíóú]/i.test(all) ? 'es' : 'en';
    // long paragraphs go in sentence-sized pieces so nothing is cut off
    const pieces = p => { if (p.length < 450) return [p]; const o = []; let c = ''; for (const s of p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [p]) { if ((c + s).length > 450 && c) { o.push(c.trim()); c = ''; } c += s; } if (c.trim()) o.push(c.trim()); return o; };
    const tr = t => new Promise((ok, no) => { const id = ++trSeq; trCalls.set(id, m => { if (m.p !== undefined && m.ar === undefined && !m.e) { j.note = m.p < .995 ? `جارٍ تحميل نموذج الترجمة ${Math.floor(m.p * 100)}% (مرة واحدة فقط)` : 'جارٍ تجهيز نموذج الترجمة'; return push(j); } m.e ? no(new Error(m.e)) : ok(m.ar || ''); }); trAsk({ id, text: t, lang }); });
    const out = [], n = paras.reduce((a, p) => a + p.length, 0); let did = 0;
    for (const p of paras) { if (j.state !== 'run') return done(); const keep = !/[A-Za-z\u0400-\u04FF\u4E00-\u9FFF]{2}/.test(p); out.push(keep ? p : (await Promise.all(pieces(p).map(tr))).join(' ')); did += p.length; j.p = did / n * .97; j.note = `جارٍ الترجمة ${Math.floor(did / n * 100)}%`; push(j); }
    const dir = j.outDir || (cfg.outDir && fs.existsSync(cfg.outDir) ? cfg.outDir : path.dirname(j.src)), base = path.basename(j.src).replace(/\.[^.]+$/, '') + ' - مترجم'; let f = path.join(dir, base + '.docx'); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${base} (${i}).docx`);
    const nums = require('./numcheck.cjs')(paras.join('\n'), out.join('\n')); done(null, await rpc('ardocx', out, f)); if (nums.length) setTimeout(() => note([j.src], `راجع الأرقام في الترجمة: ${nums.slice(0, 6).join('، ')}${nums.length > 6 ? '…' : ''}`, true), 1500); } catch (e) { done(e.message || 'تعذّرت الترجمة'); } }
async function aiNext() { if (aiBusy) return; const j = jobs.find(j => j.ai && j.state === 'wait'); if (!j) return; aiBusy = true; j.state = 'run'; j.p = 0; const up = j.to === 't:ai2x', what = up ? 'التكبير' : 'إزالة الخلفية'; j.note = j.to === 't:trar' ? 'جارٍ قراءة النص' : 'جارٍ ' + what; push(j);
  const done = (e, out) => { aiBusy = false; if (j.state !== 'run') return aiNext(); Object.assign(j, e ? { state: 'err', msg: e } : { state: 'done', out, p: 1 }); push(j); if (!e) addHist(j); aiNext(); };
  if (j.to === 't:trar') return trFile(j, done);
  try { let src = j.src; if (!IMG_OK.has(F.extOf(src)) || F.extOf(src) === 'svg') src = (await rpc('image', src)).path;
    const mime = { jpg: 'jpeg', jpeg: 'jpeg', jfif: 'jpeg', png: 'png', webp: 'webp', gif: 'gif', bmp: 'bmp', avif: 'avif', ico: 'x-icon' }[F.extOf(src)] || 'png', url = `data:image/${mime};base64,` + fs.readFileSync(src).toString('base64'), id = ++trSeq;
    trCalls.set(id, m => { if (j.state !== 'run') { trCalls.delete(id); return done(); } if (m.p !== undefined && !m.png && !m.e) { j.p = m.p * .9; if (m.tile) { j.p = .1 + m.p * .88; j.note = 'جارٍ ' + what; } else { j.p = m.p * .1; j.note = m.p < .995 ? `جارٍ تحميل نموذج ${up ? 'التكبير' : 'إزالة الخلفية'} ${Math.floor(m.p * 100)}% (مرة واحدة فقط)` : 'جارٍ ' + what; } return push(j); }
      if (m.e) return done(m.e); const dir = j.outDir || (cfg.outDir && fs.existsSync(cfg.outDir) ? cfg.outDir : path.dirname(j.src)), base = path.basename(j.src).replace(/\.[^.]+$/, '') + (up ? ' - مكبرة' : ' - بدون خلفية'); let out = path.join(dir, base + '.png'); for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${base} (${i}).png`);
      try { fs.writeFileSync(out, Buffer.from(m.png)); done(null, out); } catch (x) { done(x.code === 'EACCES' || x.code === 'EPERM' ? 'لا يوجد إذن بالكتابة في هذا المجلد' : 'تعذّر حفظ الصورة'); } });
    translator().send(up ? { id, up: url } : { id, nobg: url }); } catch (e) { done(e.message || 'تعذّرت ' + what); } }
let lview = null, liveLines = new Map(), liveFile = null, liveMsg = '';
const liveTell = m => { if (m.id && m.drop) liveLines.delete(m.id); else if (m.id && m.final) liveLines.set(m.id, m); send(lview, 'live', m); };
// the language live translation writes in: the user's pick, else the app's own language
const TR_TO = ['ar', 'en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'tr', 'ru', 'uk', 'pl', 'cs', 'ro', 'hu', 'el', 'bg', 'sr', 'sv', 'da', 'no', 'fi', 'sq', 'he', 'fa', 'ur', 'ps', 'hi', 'bn', 'pa', 'ta', 'te', 'ne', 'zh', 'ja', 'ko', 'th', 'vi', 'id', 'ms', 'tl', 'sw', 'am', 'so', 'kk', 'uz', 'az'];
const liveTo = () => TR_TO.includes(cfg.trTo) ? cfg.trTo : EN() ? 'en' : 'ar';
const liveState = (o = {}) => send(lview, 'live', { state: !live ? 'off' : live.ending ? 'end' : live.paused ? 'pause' : 'on', ms: !live ? 0 : live.ms + (live.since ? Date.now() - live.since : 0), key: liveKeyName(), pin: cfg.livePin !== false, orig: cfg.liveOrig !== false, to: liveTo(), from: cfg.trFrom || 'auto', langs: TR_TO, fs: cfg.liveFs || 18, mode: cfg.liveMode || 'live', file: !!(liveFile && fs.existsSync(liveFile)), msg: liveMsg, ...o });
// «above all windows»: the same height as the clipboard, and on the Mac over full-screen apps and on every desktop too
function livePin() { if (!lview || lview.isDestroyed()) return; const on = cfg.livePin !== false; lview.setAlwaysOnTop(on, on ? 'pop-up-menu' : 'normal'); if (MAC) lview.setVisibleOnAllWorkspaces(on, { visibleOnFullScreen: on, skipTransformProcessType: true }); if (on && lview.isVisible()) lview.moveTop(); }
// ---------- typed text: translated on this computer with the same model as live translation ----------
// the language it is written in. Plain Arabic letters are Arabic whatever the dialect; the guesser only decides between languages that share an alphabet
function textLang(t) { const ar = (t.match(/[\u0600-\u06FF]/g) || []).length, la = (t.match(/[A-Za-z\u00C0-\u024F]/g) || []).length; if (ar > la && !/[\u067E\u0686\u0698\u06AF\u06A9\u06CC\u06D2\u06BA\u0679\u0688\u0691\u06BE\u06C1\u06D5\u0695]/.test(t)) return 'ar';
  let g = []; try { g = require('./langid.min.cjs').detectAll(t).filter(x => TR_TO.includes(x.lang)); } catch (e) { log('language guess', e.message); }
  // a few Latin letters say little about the language: short texts go by which language's everyday words these are
  if (la > ar) try { const ws = (t.toLowerCase().match(/[a-z\u00C0-\u024F\u1E00-\u1EFF'’]+/g) || []).slice(0, 12); if (ws.length <= 4 || !g[0] || g[0].accuracy < .6) { let best = ['', 0]; for (const [l, m] of wordRanks()) { let n = 0; for (const w of ws) { const r = m.get(w); if (r !== undefined) n += Math.log(14000 / (r + 25)); } n = n / ws.length * (l === 'en' ? 1.8 : 1) + (g.find(x => x.lang === l)?.accuracy || 0) * 1.5; if (n > best[1]) best = [l, n]; } return best[1] > .4 ? best[0] : 'en'; } } catch (e) { log('word lists', e.message); }
  return g[0]?.lang || (ar > la ? 'ar' : 'en'); }
let ranks; const wordRanks = () => ranks ||= Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'words.json'), 'utf8'))).map(([l, w]) => { const m = new Map(); w.split(' ').forEach((x, i) => m.has(x) || m.set(x, i)); return [l, m]; });
let textRun = 0;
ipcMain.handle('tr-text', async (e, o = {}) => { const run = ++textRun, text = String(o.text || '').slice(0, 5000).trim(); if (!text) return { ar: '' };
  const ltr = !/[\u0600-\u06FF]/.test(text) && /[A-Za-z]{2}/.test(text), rtl = /[\u0600-\u06FF]{2}/.test(text) && !/[A-Za-z]{2}/.test(text);
  const from = TR_TO.includes(o.from) && !(o.from === 'ar' && ltr) && !(o.from === 'en' && rtl) /* pasted in the other language: no need to swap first */ ? o.from : textLang(text); let to = TR_TO.includes(o.to) ? o.to : liveTo(); if (to === from) to = from === 'ar' ? 'en' : 'ar'; // written in the language asked for: translated the other way
  // text copied from a PDF is cut in the middle of its sentences: a line that goes on in the next one is joined to it
  const whole = text.replace(/\r/g, '').replace(/([^\n.?!؟。！？:;؛•])[ \t]*\n[ \t]*(?=\p{Ll})/gu, '$1 ').replace(/[\u0000-\u0008\uE000-\uF8FF\uFFFD]/g, ' ');
  const one = (p, o) => new Promise(ok => { const id = ++trSeq; trCalls.set(id, m => { if (m.p !== undefined && m.ar === undefined && !m.e) return send(lview, 'live', { tnote: m.p >= .995 ? 'جارٍ تجهيز نموذج الترجمة…' : `جارٍ تحميل نموذج الترجمة ${Math.floor(m.p * 100)}% (مرة واحدة فقط)` }); ok(m); }); trAsk({ id, text: p, lang: from, to, ...o }); });
  const show = t => { if (run === textRun) send(lview, 'live', { tpart: t, tto: to }); }, cut = (ln, n) => { const parts = []; for (const x of ln.match(/[^.?!؟。！？]+[.?!؟。！？]*\s*/g) || [ln]) { const l = parts.length - 1; if (l >= 0 && (parts[l] + x).length <= n) parts[l] += x; else parts.push(x); } return parts; };
  // the better model reads whole paragraphs, so each word is translated by what the text is about; the other one takes a sentence or two at a time
  const out = [], done = () => ({ ar: out.join('\n'), from, to, nums: require('./numcheck.cjs')(whole, out.join('\n')).slice(0, 8) });
  const lines = async (t, plain) => { for (const ln of t.split('\n')) { if (!ln.trim()) { out.push(''); continue; } const got = [];
    for (const p of cut(ln, plain ? 220 : 900)) { if (run !== textRun) return { old: true }; let m = await one(p.trim(), plain ? { plain } : { big: true });
      if (m.split) { const bits = []; for (const q of cut(p, 220)) { if (run !== textRun) return { old: true }; m = await one(q.trim(), { plain: true }); if (m.e) return m; bits.push(m.ar); } m = { ar: bits.join(' ') }; }
      if (m.e) return m; got.push(m.ar); show([...out, got.join(' ')].join('\n')); } out.push(got.join(' ')); } };
  let bad; if (!hyFor(from, to)) bad = await lines(whole, true); else if (from === 'ar') bad = await lines(whole); // spoken Arabic comes out better line by line
  else for (const par of whole.split(/\n{2,}/)) { if (out.length) out.push(''); if (par.length > 900 || !par.includes('\n')) { if (bad = await lines(par)) break; continue; } if (run !== textRun) return { old: true }; const m = await one(par.trim(), { big: true }); if (m.split) { if (bad = await lines(par, true)) break; continue; } if (m.e) { bad = m; break; } out.push(m.ar); show(out.join('\n')); }
  if (bad) return bad.old ? { old: true } : { e: bad.e };
  log('text translated', from, '->', to, text.length); return done(); });
function liveWindow(focus) {
  if (lview && !lview.isDestroyed()) { if (lview.isMinimized()) lview.restore(); livePin(); focus ? lview.show() : lview.showInactive(); lview.moveTop(); return; }
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, b = cfg.liveBox, ok = b && screen.getAllDisplays().some(d => b.x + 80 > d.workArea.x && b.x + 80 < d.workArea.x + d.workArea.width && b.y >= d.workArea.y && b.y + 60 < d.workArea.y + d.workArea.height);
  const v = lview = new BrowserWindow({ ...(ok ? b : { x: Math.round(a.x + a.width / 2 - 360), y: a.y + a.height - 420, width: 720, height: 380 }), minWidth: 460, minHeight: 240, type: MAC ? 'panel' : undefined, title: TR('ترجمة فورية'), show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e20' : '#f6f6f8', autoHideMenuBar: true, fullscreenable: false, webPreferences: prefs });
  livePin(); guard(v); v.loadFile(path.join(UI, 'livetr.html')); v.once('ready-to-show', () => { textRoom(); focus ? v.show() : v.showInactive(); livePin(); });
  v.on('close', () => { try { cfg.liveBox = v.getNormalBounds(); save(); } catch {} }); v.on('closed', () => { if (lview === v) lview = null; endLive(); liveLines.clear(); liveFile = null; liveMsg = ''; });
}
// typed text needs two halves that can be read: a window too short for them grows (as far as the screen allows)
function textRoom() { const v = lview; if (!v || v.isDestroyed() || cfg.liveMode !== 'text' || v.isMaximized()) return; const b = v.getBounds(), a = screen.getDisplayMatching(b).workArea, h = Math.min(580, a.height); if (b.height >= h) return; v.setBounds({ x: b.x, y: Math.max(a.y, Math.min(b.y, a.y + a.height - h)), width: b.width, height: h }); }
function startLive() { if (live || !engine) return; liveMsg = ''; liveLines.clear();
  live = { win: new BrowserWindow({ show: false, width: 200, height: 100, webPreferences: { ...prefs, backgroundThrottling: false } }), busy: 0, wait: [], utt: [], uttLen: 0, tried: 0, pass: 0, trPass: 0, trN: 0, pend: null, hist: '', timer: null, noted: false, ms: 0, since: Date.now(), paused: false, ending: false };
  live.win.loadFile(path.join(UI, 'live.html')); try { const d = path.join(app.getPath('documents'), 'FileShift', 'الترجمات'), n = new Date(), z = x => String(x).padStart(2, '0'); fs.mkdirSync(d, { recursive: true }); liveFile = live.file = path.join(d, `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())} ${z(n.getHours())}.${z(n.getMinutes())}.txt`); } catch (e) { log('live-file', e.message); }
  log('live start'); liveState({ clear: true }); }
function pauseLive(v) { if (!live || live.ending || live.paused === v) return; if (v) { live.ms += Date.now() - live.since; live.since = 0; } else live.since = Date.now(); live.paused = v; send(live.win, 'live', { hold: v }); log('live', v ? 'paused' : 'resumed'); liveState(); }
// stop: the last words heard are still translated (15 seconds at most), then the capture closes. Pressed again while it finishes, it stops at once
function stopLive() { if (!live) return; if (live.ending) return endLive(); pauseLive(true); const L = live; L.ending = true; L.since = 0; liveState(); send(L.win, 'live', { hold: true }); L.kill = setTimeout(() => { if (live === L) endLive(); }, 15e3); }
function liveDone() { if (live?.ending && live.held && !live.busy && !live.wait.length) endLive(); }
function endLive(msg) { if (!live) return; flushLive(); clearTimeout(live.timer); clearTimeout(live.kill); try { live.win.destroy(); } catch {} live = null; liveMsg = msg || ''; log('live end', msg || ''); liveState(); }
// English (or another language) shows at once; when the sentence ends it is translated whole and replaces itself with the Arabic
const JOIN = (a, b) => (a + ' ' + b).trim(), sayText = p => JOIN(p.text, p.tail || '');
// one translation; m => called with the answer. The time it takes is remembered, to know if this computer can also translate unfinished sentences
function liveTr(L, text, lang, cb) { const id = ++trSeq, t0 = Date.now(); let load = false; L.trN++;
  trCalls.set(id, m => { if (m.p !== undefined && m.ar === undefined && !m.e) { load = true; return liveTell({ note: m.p >= .995 ? 'جارٍ تجهيز نموذج الترجمة…' : `جارٍ تحميل نموذج الترجمة ${Math.floor(m.p * 100)}% (مرة واحدة فقط)` }); }
    L.trN--; if (!load && !m.e) { L.trTimes = [...(L.trTimes || []), Date.now() - t0].slice(-7); L.trPass = [...L.trTimes].sort((a, b) => a - b)[L.trTimes.length >> 1]; }
    if (m.e && !L.noted) { L.noted = true; liveTell({ err: m.e }); } else if (!m.e && load) liveTell({ note: '' }); cb(m); });
  trAsk({ id, text, lang, to: liveTo() }); }
// a finished sentence: translated for good and written to the file
function flushLive() { const p = live?.pend; if (!p || !p.text.trim()) return; live.pend = p.tail ? { id: 'p' + (++trSeq), text: '', tail: p.tail, lang: p.lang } : null; clearTimeout(live.timer); const L = live; p.done = true;
  liveTr(L, p.text, p.lang, m => { liveTell({ id: p.id, final: true, en: p.text, ar: m.ar || '' }); if (L.file) try { fs.appendFileSync(L.file, (m.ar ? m.ar + '\n' : '') + p.text + '\n\n'); } catch {} }); }
// an unfinished one: translated as far as it goes, only when nothing else is being translated, and again when more of it is heard
function liveSoon(L) { const p = L.pend; if (live !== L || !p || L.trN || L.trPass > 3500) return; const t = sayText(p); if (t === p.asked || t.split(/\s+/).length < 2 && t.length < 6) return; p.asked = t;
  liveTr(L, t, p.lang, m => { if (m.ar && !p.done) liveTell({ id: p.id, ar: m.ar }); if (!m.e) liveSoon(L); }); }
const sec = n => 16000 * 2 * n;
// what to listen to next: a finished stretch of speech first; with none waiting, the one still being spoken, heard again from its start (if this computer is quick enough)
function liveNext() { if (!live || live.busy) return; const L = live; let d, fin = true;
  if (L.wait.length) { d = L.wait.shift(); while (L.wait.length && d.length + L.wait[0].length < sec(10)) d = Buffer.concat([d, L.wait.shift()]); }
  else if (!L.ending && !L.paused && L.uttLen >= sec(.9) && L.uttLen - L.tried >= sec(.5) && L.pass < 1600) { d = Buffer.concat(L.utt); L.tried = L.uttLen; fin = false; } else return;
  L.busy = 1; const id = 'L' + (++seq), f = path.join(app.getPath('temp'), `fs-live-${process.pid}-${id}.pcm`), t0 = Date.now(), first = !L.heard; fs.writeFileSync(f, d, { mode: 0o600 });
  speechCalls.set(id, m => { if (!m.live && !m.e) return; if (live !== L) return; L.busy = 0; L.heard = true; if (!first) { L.times = [...(L.times || []), Date.now() - t0].slice(-7); L.pass = [...L.times].sort((a, b) => a - b)[L.times.length >> 1]; } /* the usual time: one slow piece does not stop the words from coming */
    if (m.live) liveHeard(L, (m.live.text || '').trim(), m.live.lang, fin); if (m.e) liveTell({ err: m.e }); liveNext(); liveDone(); });
  engine.send({ speech: id, pcm: f, mk: mk(), live: true, part: !fin, lang: cfg.trFrom && cfg.trFrom !== 'auto' ? cfg.trFrom : L.lang || '', fix: !!cfg.trFrom && cfg.trFrom !== 'auto', prompt: fin ? L.hist : '' }); }
function liveHeard(L, text, lang, fin) { let p = L.pend;
  if (!fin) { if (!text) return; if (!p) p = L.pend = { id: 'p' + (++trSeq), text: '', lang }; else if (!p.text) p.lang = lang; p.tail = text; const same = p.lang === liveTo(); liveTell({ id: p.id, en: same ? '' : sayText(p), ...(same ? { ar: sayText(p) } : {}) }); if (!same) liveSoon(L); return; }
  if (p) p.tail = ''; if (!text) { if (p && !p.text) { L.pend = null; liveTell({ id: p.id, drop: true }); } else if (p) liveTell({ id: p.id, en: p.text }); return; }
  if (p && p.text && p.lang !== lang) { flushLive(); p = null; }
  L.hist = JOIN(L.hist, text).slice(-120).replace(/^\S+ /, ''); L.lang = lang;
  if (lang === liveTo()) { L.pend = null; clearTimeout(L.timer); liveTell({ id: p ? p.id : 'p' + (++trSeq), final: true, ar: text }); if (L.file) try { fs.appendFileSync(L.file, text + '\n\n'); } catch {} return; }
  if (!p) p = L.pend = { id: 'p' + (++trSeq), text: '', lang }; p.lang = lang; p.text = JOIN(p.text, text); liveTell({ id: p.id, en: p.text });
  const words = /[\u3040-\u30FF\u4E00-\u9FFF\u0E00-\u0E7F]/.test(p.text) ? Math.round(p.text.length / 2) /* no spaces between words */ : p.text.split(/\s+/).length;
  if (/[.?!…؟。！？।]["')\]]?$/.test(text) && words >= 4 || words >= 30) return flushLive(); liveSoon(L);
  const later = () => { if (live !== L) return; if (L.uttLen || L.wait.length || L.busy) return void (L.timer = setTimeout(later, 400)); flushLive(); }; clearTimeout(L.timer); L.timer = setTimeout(later, 1300); }
function liveEndUtt(drop) { const L = live; if (!L) return; if (L.uttLen && !drop) L.wait.push(Buffer.concat(L.utt)); else if (drop && L.pend?.tail && !L.pend.text) { liveTell({ id: L.pend.id, drop: true }); L.pend = null; } else if (drop && L.pend) L.pend.tail = ''; L.utt = []; L.uttLen = 0; L.tried = 0;
  while (L.wait.length > 2 && L.wait.reduce((a, x) => a + x.length, 0) > sec(24)) L.wait.shift(); } // far behind: the oldest is let go
ipcMain.on('live-chunk', (e, b, o = {}) => { if (!live || e.sender !== live.win.webContents) return; const d = Buffer.from(b); live.n = (live.n || 0) + 1; if (live.n === 1 || live.n % 100 === 0) log('live piece', live.n, 'pass', Math.round(live.pass), 'translate', Math.round(live.trPass)); if (d.length) { live.utt.push(d); live.uttLen += d.length; } if (o.end) liveEndUtt(o.drop); liveNext(); });
ipcMain.on('live-err', (_, e) => { if (e === 'held') { if (live?.uttLen) { liveEndUtt(); liveNext(); } if (live?.ending) { live.held = true; liveDone(); } return; } endLive(/permission|denied|NotAllowed/i.test(e) ? (MAC ? 'يلزم إذن: الإعدادات ← الخصوصية والأمن ← تسجيل الشاشة والصوت، فعّل FileShift ثم حاول مرة أخرى' : 'لا يوجد إذن لالتقاط صوت الجهاز') : /noaudio/.test(e) ? 'لم أجد صوتًا يعمل على الجهاز' : 'توقفت الترجمة: ' + e); });
const liveKeyName = () => (cfg.live || LIVE0).replace('Command', '⌘').replace('Control', MAC ? '⌃' : 'Ctrl+').replace('Alt', MAC ? '⌥' : 'Alt+').replace('Shift', MAC ? '⇧' : 'Shift+').replace(/\+/g, MAC ? '' : '+').replace(/\+\+/g, '+');
const liveKey = () => { if (lview && !lview.isDestroyed() && lview.isVisible() && !lview.isMinimized()) lview.close(); else liveWindow(false); }; // the shortcut only opens and closes the window; its buttons start and stop
ipcMain.on('live-show', () => liveWindow(true));
ipcMain.on('live-do', (e, k, v) => { if (e.sender !== lview?.webContents) return;
  if (k === 'ready') return liveState({ clear: true, lines: [...liveLines.values()] });
  if (k === 'start') startLive(); else if (k === 'pause') pauseLive(true); else if (k === 'resume') pauseLive(false); else if (k === 'stop') stopLive();
  else if (k === 'mode') { cfg.liveMode = v === 'text' ? 'text' : 'live'; save(); textRoom(); }
  else if (k === 'settings') { openMain(); const go = () => send(win, 'goto', 'settings'); if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(go, 300)); else go(); }
  else if (k === 'file') { if (liveFile && fs.existsSync(liveFile)) shell.openPath(liveFile); }
  else if (k === 'pin') { cfg.livePin = cfg.livePin === false; save(); livePin(); log('live on top', cfg.livePin); liveState(); } else if (k === 'orig') { cfg.liveOrig = cfg.liveOrig === false; save(); liveState(); } else if (k === 'to' || k === 'from' || k === 'swap') { const f0 = cfg.trFrom || 'auto', t0 = liveTo(); let f = f0, t = t0; // never the same language on both sides: picking the other side's language swaps them
    if (k === 'to' && TR_TO.includes(v)) { t = v; if (t === f) f = t0; } else if (k === 'from' && (v === 'auto' || TR_TO.includes(v))) { f = v; if (f === t) t = f0 !== 'auto' ? f0 : f === 'ar' ? 'en' : 'ar'; }
    else if (k === 'swap') { if (v && TR_TO.includes(v.from) && TR_TO.includes(v.to)) { f = v.from; t = v.to; } else { t = f0 !== 'auto' ? f0 : live?.lang && live.lang !== t0 && TR_TO.includes(live.lang) ? live.lang : t0 === 'ar' ? 'en' : 'ar'; f = t0; } }
    cfg.trTo = t; cfg.trFrom = f; save(); if (live) live.lang = f === 'auto' ? '' : f; log('live', f, '->', t); liveState(); } else if (k === 'fs') { cfg.liveFs = Math.max(12, Math.min(44, +v || 18)); save(); } });
// ---------- what the app needs to download or be allowed, for the requirements page ----------
const askTr = m => new Promise(ok => { const id = ++trSeq; trCalls.set(id, ok); translator().send({ id, ...m }); setTimeout(() => { if (trCalls.delete(id)) ok({}); }, 20000); });
const reqDl = {};
// the computer's own specs, judged against the minimum on the requirements page
ipcMain.handle('sys', () => { const c = os.cpus() || [], cpu = (c[0]?.model || '').replace(/\(R\)|\(TM\)|CPU|@.*$/gi, '').replace(/\s+/g, ' ').trim(); let free = null; try { const s = fs.statfsSync(app.getPath('userData')); free = s.bavail * s.bsize / 2 ** 30; } catch {} return { plat: process.platform, rel: os.release(), arch: os.arch(), cpu, cores: c.length, ram: os.totalmem() / 2 ** 30, free, online: net.isOnline() }; });
const TRM = { tr: 'Xenova/nllb-200-distilled-600M', bg: 'briaai/RMBG-1.4', up: 'Xenova/swin2SR-classical-sr-x2-64' };
// the translation and background models: these files, kept on the disk next to the speech models and read from there by ui/translate.html
const TRF = { tr: ['config.json', 'generation_config.json', 'tokenizer_config.json', 'tokenizer.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'], bg: ['config.json', 'onnx/model_quantized.onnx'] }, trDir = k => path.join(app.getPath('userData'), 'models', 'translate', ...TRM[k].split('/')), trHere = k => !!TRF[k] && [trDir(k), path.join(BUNDLED, 'translate', TRM[k])].some(d => TRF[k].every(f => fs.existsSync(path.join(d, f)))), trGet = {};
ipcMain.handle('tr-model', async (_, k, id) => { if (!TRF[k]) return {}; if (trHere(k)) return { ok: true }; const w = TRF[k].map(f => /\.onnx$/.test(f) ? (/decoder/.test(f) ? 460 : /encoder/.test(f) ? 400 : 45) : 1), all = w.reduce((a, b) => a + b); const G = trGet[k] ||= { ids: new Set() }; G.ids.add(id);
  G.p ||= (async () => { let base = 0; for (const [i, f] of TRF[k].entries()) { const to = path.join(trDir(k), f), say = p => { for (const x of G.ids) translated({ translate: x, p: Math.min(.99, (base + w[i] * p) / all) }); }; if (!fs.existsSync(to)) await D.download(`https://huggingface.co/${TRM[k]}/resolve/main/${f}`, to, { fetch: electronFetch, log, tell: say }); base += w[i]; say(0); } return { ok: true }; })().catch(e => { log('model download failed', k, e.message, String(e.detail || '').slice(0, 400)); return { e: e.message }; }).finally(() => { delete trGet[k]; });
  return G.p; });
// delete a downloaded model (one that came with the installer stays)
ipcMain.handle('req-del', async (_, k) => { try {
  if (k.startsWith('speech:')) { const n = k.slice(7), f = MODELS[n] && dlModel(n); if (!f || !fs.existsSync(f)) return {}; if (live || running.size) return { e: 'البرنامج يستخدم نموذج تحويل الصوت الآن، حاول بعد أن ينتهي' };
    try { fs.rmSync(f); } catch { killEngine(); startEngine(); await new Promise(r => setTimeout(r, 800)); fs.rmSync(f); } if (WIN) try { fs.rmSync(path.join(process.env.ProgramData || 'C:\\ProgramData', 'FileShift', 'models', MODELS[n]), { force: true }); } catch {} /* its English-path copy (a hard link, see speech.mjs) */ log('model deleted', n); return {}; }
  if (k === 'hy') { if (live || hyOn.size) return { e: 'أوقف الترجمة أولًا' }; await rpc('hydrop'); log('model deleted', k); return {}; }
  if (!TRM[k]) return {}; if (k === 'tr' && live) return { e: 'أوقف الترجمة الفورية أولًا' }; if (aiBusy) return { e: 'البرنامج يستخدم النموذج الآن، حاول بعد أن ينتهي' }; if (trGet[k]) return { e: 'البرنامج يستخدم النموذج الآن، حاول بعد أن ينتهي' }; const r = await askTr({ del: TRM[k] }); if (!trCalls.size) { const w = trWin; trWin = null; try { w?.destroy(); } catch {} } /* gives back the memory the model was using */ if (TRF[k]) fs.rmSync(trDir(k), { recursive: true, force: true }); log('model deleted', k); return r.e ? { e: r.e } : {};
} catch (e) { log('model delete', k, e.message); return { e: 'تعذّر الحذف' }; } });
ipcMain.handle('reqs', async () => { const h = (await askTr({ check: true })).have || {}, perm = k => { try { return systemPreferences.getMediaAccessStatus(k) === 'granted'; } catch { return true; } };
  return { mac: MAC, hy: HYOK && { have: haveHy(), busy: reqDl.hy }, speech: Object.fromEntries(Object.keys(MODELS).map(k => [k, { have: haveK(k), box: !fs.existsSync(dlModel(k)) && inBox(k), busy: model && (model.mk || mk()) === k ? model : null, sel: mk() === k }])), ...Object.fromEntries(['tr', 'bg', 'up'].map(k => [k, { have: !!h[k] || trHere(k), busy: reqDl[k], box: fs.existsSync(path.join(BUNDLED, 'translate', TRM[k])) }])), win: WIN, mic: perm('microphone'), screen: !MAC || perm('screen') }; });
ipcMain.handle('req-get', (_, k) => { const sp = /^speech:(\w+)$/.exec(k); if (sp) { const m = MODELS[sp[1]] ? sp[1] : mk(); if (!fs.existsSync(path.join(app.getPath('userData'), 'models', MODELS[m])) && !model) { model = { p: 0, note: 'يبدأ التحميل', mk: m }; engine.send({ model: true, mk: m }); } return; }
  if (k === 'hy') { if (reqDl.hy || !engine || !HYOK) return; reqDl.hy = { p: 0 }; hyDl = engine; engine.send({ hyget: true }); return; }
  if (!['tr', 'bg', 'up'].includes(k) || reqDl[k]) return; reqDl[k] = { p: 0 }; const id = ++trSeq;
  trCalls.set(id, m => { if (m.p !== undefined && !m.done && !m.e) { reqDl[k] = { p: m.p }; return send(win, 'reqp', { k, p: m.p }); } delete reqDl[k]; send(win, 'reqp', { k, done: !!m.done, e: m.e }); });
  translator().send({ id, prefetch: k }); });
ipcMain.on('req-open', (_, k) => { if (WIN) { if (k === 'mic') shell.openExternal('ms-settings:privacy-microphone'); return; } if (!MAC) return; const pane = { mic: 'Privacy_Microphone', screen: 'Privacy_ScreenCapture' }[k]; if (pane) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + pane); if (k === 'mic') systemPreferences.askForMediaAccess('microphone').catch(() => {}); });
// ---------- floating shelf ----------
let shelf, shelfFiles = [];
// the clipboard sits fully on the screen at its right edge, above every other window (full-screen ones on the Mac too)
function shelfTop() { if (!shelf || shelf.isDestroyed()) return; const b = shelf.getBounds(), a = screen.getDisplayMatching(b).workArea, x = Math.min(Math.max(b.x, a.x), a.x + a.width - b.width), y = Math.min(Math.max(b.y, a.y), a.y + a.height - b.height); if (x !== b.x || y !== b.y) shelf.setPosition(x, y); shelfPin(); shelf.showInactive(); shelf.moveTop(); }
// «above all windows» on the clipboard: on unless the user turned it off
function shelfPin() { const on = cfg.shelfPin !== false; shelf.setAlwaysOnTop(on, on ? 'pop-up-menu' : 'normal'); send(shelf, 'shelfpin', on); }
ipcMain.on('shelf-pin', e => { if (!shelf || shelf.isDestroyed() || e.sender !== shelf.webContents) return; cfg.shelfPin = cfg.shelfPin === false; save(); shelfPin(); });
function addShelf(p) { shelfFiles.push(...p.filter(f => !shelfFiles.includes(f))); keepShelf(); if (!shelf || shelf.isDestroyed()) { const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; shelf = new BrowserWindow({ x: a.x + a.width - 280 - 12, y: a.y + 80, width: 280, height: 380, minWidth: 180, minHeight: 160, frame: false, transparent: true, hasShadow: true, type: MAC ? 'panel' : undefined, skipTaskbar: true, show: false, webPreferences: prefs }); if (MAC) shelf.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); guard(shelf); shelf.loadFile(path.join(UI, 'shelf.html')); shelf.once('ready-to-show', shelfTop); } else { shelfTop(); sendShelf(); } }
const sendShelf = () => send(shelf, 'shelf', info(shelfFiles)), keepShelf = () => { cfg.shelfList = shelfFiles.slice(-300); save(); }; // what is on it stays after closing it or restarting
ipcMain.on('shelf-ready', () => { sendShelf(); if (shelf && !shelf.isDestroyed()) { shelfPin(); send(shelf, 'shelfauto', !!cfg.shelfAuto); if (clipNo) send(shelf, 'shelfno', true); } }); ipcMain.on('shelf-close', e => { if (e.sender === shelf?.webContents) shelf.close(); }); ipcMain.on('shelf-copy', (_, t) => { clipMine = tidy(t); clipboard.writeText(String(t || '')); }); ipcMain.handle('shelf-paste', async e => { if (e.sender !== shelf?.webContents) return; const t = await clipText(); if (t) autoClip(t); return !!t; }); ipcMain.handle('shelf-copy-file', (e, p) => { if (e.sender !== shelf?.webContents || !shelfFiles.includes(p) || !fs.existsSync(p)) return false; try { ACT.copy([p], true); return true; } catch (x) { log('clip', 'copy file', x.message); return false; } }); /* the file itself, so pasting it gives the video and not its name */ ipcMain.on('shelf-perm', () => shell.openExternal('x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Pasteboard')); ipcMain.on('shelf-auto', e => { if (e.sender !== shelf?.webContents) return; cfg.shelfAuto = !cfg.shelfAuto; save(); clipWatch(); }); ipcMain.on('shelf-add', (_, p) => addShelf(p)); ipcMain.on('shelf-rm', (_, p) => { const out = shelfFiles.filter(f => !p || f === p); shelfFiles = p ? shelfFiles.filter(f => f !== p) : []; dropClips(out); keepShelf(); sendShelf(); });
ipcMain.on('shelf-drag', async (e, p) => { const l = (p ? [p] : shelfFiles).filter(f => fs.existsSync(f)); if (!l.length) return; e.sender.startDrag({ file: l[0], files: l, icon: nativeImage.createFromPath(path.join(UI, 'drag.png')) }); });

// ---------- the speech models: live translation, and writing out the talk in videos and sound files ----------
const MODELS = { turbo: 'ggml-large-v3-turbo-q8_0.bin', best: 'ggml-large-v3-q5_0.bin', fast: 'ggml-small-q8_0.bin' }, dlModel = k => path.join(app.getPath('userData'), 'models', MODELS[k]), inBox = k => fs.existsSync(path.join(BUNDLED, MODELS[k])), haveK = k => fs.existsSync(dlModel(k)) || inBox(k),
  // with nothing chosen yet: the accurate model if it is downloaded, else the fast one that comes with the installer
  mk = () => MODELS[cfg.model] ? cfg.model : !haveK('turbo') && inBox('fast') ? 'fast' : 'turbo', haveModel = () => haveK(mk());
let model = null, modelErr = null;
// live translation on its own shortcut (pressed again to stop)
const LIVE0 = 'Control+Alt+T'; let liveBound = null;
function bindLive() { if (liveBound) try { globalShortcut.unregister(liveBound); } catch {} liveBound = null; const k = cfg.live || LIVE0; try { if (globalShortcut.register(k, liveKey)) liveBound = k; } catch (e) { log('live key', k, e.message); } return !!liveBound; }
// the clipboard on its own shortcut: opens it, and closes it again with everything in it kept (only its × empties it)
const SHELF0 = 'Control+Alt+C'; let shelfBound = null;
function shelfKey() { if (!shelf || shelf.isDestroyed()) return addShelf([]); if (cfg.shelfPin === false && !shelf.isFocused()) { shelfTop(); shelf.focus(); return; } /* it may be behind other windows: brought up first */ shelf.close(); }
function bindShelf() { if (shelfBound) try { globalShortcut.unregister(shelfBound); } catch {} shelfBound = null; const k = cfg.shelfKey || SHELF0; try { if (globalShortcut.register(k, shelfKey)) shelfBound = k; } catch (e) { log('shelf key', k, e.message); } return !!shelfBound; }
// text put on the clipboard shelf (dropped, pasted, copied in the PDF editor) is kept as a note, ready to copy again
// «save all I copy»: once the user turned it on, whatever is copied in any program goes in too and the shelf comes up with it; passwords that a password manager marks as hidden do not
// these are kept in the app's own folder, the last 100 only, and their files go when they are removed from the shelf
const clipDir = () => path.join(app.getPath('userData'), 'clips'), isClip = f => path.dirname(f) === clipDir(), dropClips = l => { for (const f of l) if (isClip(f)) try { fs.unlinkSync(f); } catch {} };
function autoClip(t) { const same = shelfFiles.filter(f => { try { return isClip(f) && /\.txt$/.test(f) && tidy(fs.readFileSync(f, 'utf8')) === t; } catch { return false; } }), old = shelfFiles.filter(f => isClip(f) && !same.includes(f)).slice(0, -99), out = [...same, ...old]; shelfFiles = shelfFiles.filter(f => !out.includes(f)); dropClips(out); addShelf([noteFile(clipDir(), t)]); /* opens it if it is closed, without taking the keyboard from the program in use */ }
const CLIP = require('./clip.cjs'); let clipMine = null, clipT = null, clipSkip = 0, clipNo = false; const tidy = t => { t = String(t || ''); return t.trim() ? t.replace(/^(?:[^\S\t]*[\r\n])+/, '').replace(/[\r\n]+$/, '') : ''; }; /* tabs stay: they are the empty cells of a copied table */ const clipText = async () => tidy(await clipboard.readText()); /* clipMine: copied from FileShift itself */
function clipWatch() { clipT?.(); clipT = null; const on = !!cfg.shelfAuto; send(shelf, 'shelfauto', on); if (!on) return; clipT = CLIP.watch(clipboard, r => { if (r.denied) { log('clip', 'the Mac does not let the app read what is copied'); if (!clipNo) { clipNo = true; addShelf([]); } send(shelf, 'shelfno', true); return; } if (clipNo) { clipNo = false; send(shelf, 'shelfno', false); }
  if (Date.now() < clipSkip) return; if (r.files) { const l = r.files.filter(f => fs.existsSync(f)).slice(0, 100); if (!l.length) return; shelfFiles = shelfFiles.filter(f => !l.includes(f)); return addShelf(l); } if (r.png) return autoPic(r.png); const t = tidy(r.text); if (t && t !== clipMine && t.length < 200000) autoClip(t); if (t !== clipMine) clipMine = null; }, log); }
function autoPic(b) { if (b.length > 60e6) return; const same = shelfFiles.find(f => { try { return isClip(f) && /\.png$/.test(f) && fs.statSync(f).size === b.length && fs.readFileSync(f).equals(b); } catch { return false; } }); if (same) { shelfFiles = shelfFiles.filter(f => f !== same); return addShelf([same]); } const old = shelfFiles.filter(isClip).slice(0, -99); shelfFiles = shelfFiles.filter(f => !old.includes(f)); dropClips(old); addShelf([noteFile(clipDir(), b, 'png')]); }
function noteFile(d, t, x = 'txt') { const n = new Date(), z = x => String(x).padStart(2, '0'); fs.mkdirSync(d, { recursive: true }); const b = path.join(d, `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())} ${z(n.getHours())}.${z(n.getMinutes())}.${z(n.getSeconds())}`); let f = `${b}.${x}`; for (let k = 2; fs.existsSync(f); k++) f = `${b} (${k}).${x}`; fs.writeFileSync(f, x === 'txt' ? t + '\n' : t, { mode: 0o600 }); return f; }
function noteShelf(t) { t = tidy(t); if (!t) return; try { const last = shelfFiles[shelfFiles.length - 1]; if (last && /\.txt$/.test(last) && fs.existsSync(last) && fs.statSync(last).size < 200000 && tidy(fs.readFileSync(last, 'utf8')) === t) return addShelf([]); addShelf([noteFile(path.join(app.getPath('documents'), 'FileShift', 'النصوص المنسوخة'), t)]); } catch (e) { log('to-shelf', e.message); } }
ipcMain.on('to-shelf', (_, t) => { clipMine = tidy(t); noteShelf(t); });
function heard(m) { const cb = speechCalls.get(m.speech); if (!cb) return; if (m.segs || m.e || m.live) speechCalls.delete(m.speech); cb(m); }
ipcMain.handle('model', () => { if (!haveModel() && !model) { model = { p: 0, note: 'يبدأ التحميل' }; engine.send({ model: true, mk: mk() }); } return settings(); });

// ---------- montage ----------
const montages = new Set(), speechCalls = new Map(); const mtFile = () => path.join(app.getPath('userData'), 'montage.json');
const room = () => require('electron').screen.getDisplayNearestPoint(require('electron').screen.getCursorScreenPoint()).workAreaSize; // a small screen: the window is never bigger than it
function openMontage(files) {
  const w = new BrowserWindow({ width: Math.min(1320, room().width), height: Math.min(840, room().height), minWidth: Math.min(1080, room().width), minHeight: Math.min(680, room().height), show: false, title: 'مونتاج', titleBarStyle: MAC ? 'hiddenInset' : 'default', icon: path.join(UI, 'icon.png'), autoHideMenuBar: true, backgroundColor: '#1e1e20', webPreferences: prefs });
  guard(w); w.webContents.on('console-message', e => log('montage', e.message)); w.mtFiles = files || []; montages.add(w); w.on('closed', () => montages.delete(w)); w.loadFile(path.join(UI, 'montage.html')); w.once('ready-to-show', () => { w.show(); app.focus({ steal: true }); }); return w;
}
const mw = e => BrowserWindow.fromWebContents(e.sender), isMt = e => montages.has(mw(e));
const IMG_OK = new Set(['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ico']);
ipcMain.handle('mt-init', e => { if (!isMt(e)) return; let last = null; try { last = JSON.parse(fs.readFileSync(mtFile(), 'utf8')); } catch {} return { files: info(mw(e).mtFiles), last, lang: cfg.lang || 'auto', haveModel: haveModel(), mac: MAC }; });
ipcMain.handle('mt-media', async (e, p) => { if (!isMt(e) || !fs.existsSync(p)) return { error: 'الملف غير موجود' }; const k = F.kindOf(p);
  try { if (k === 'image') { if (IMG_OK.has(F.extOf(p))) return { kind: 'image', play: p }; const r = await rpc('image', p); return { kind: 'image', play: r.path, w: r.w, h: r.h }; } if (k === 'video' || k === 'audio') { const r = await rpc('media', p); return { kind: r.v && !r.cover ? 'video' : 'audio', dur: r.dur, w: r.w, h: r.h, a: !!r.a, play: r.play, peaks: r.peaks }; } return { error: 'هذا الملف ليس فيديو ولا صورة ولا صوتًا' }; } catch (x) { return { error: x.message }; } });
ipcMain.handle('mt-pick', async e => { if (!isMt(e)) return []; const r = await dialog.showOpenDialog(mw(e), { properties: ['openFile', 'multiSelections'], filters: [{ name: 'فيديو وصور وصوت', extensions: ['video', 'image', 'audio'].flatMap(k => F.KIND[k].split(' ')) }] }); return info(r.filePaths); });
ipcMain.handle('mt-save', (e, p) => { if (isMt(e)) try { fs.writeFileSync(mtFile(), JSON.stringify(p)); } catch {} });
function mtWrite(p, pngs) { const d = path.join(app.getPath('temp'), `fs-mt-${process.pid}-${Date.now()}`); fs.mkdirSync(d, { recursive: true }); let i = 0; const put = b => { const f = path.join(d, `t${i++}.png`); fs.writeFileSync(f, Buffer.from(b)); return f; }; if (pngs?.blank) p.blank = put(pngs.blank); for (const L of p.layers || []) for (const it of L) it.png = put(pngs.list[it.png]); const f = path.join(d, 'p.json'); fs.writeFileSync(f, JSON.stringify(p)); return f; }
ipcMain.handle('mt-export', async (e, p, pngs) => { if (!isMt(e) || !p?.clips?.length) return; const r = process.env.MT_OUT ? { filePath: process.env.MT_OUT } : await dialog.showSaveDialog(mw(e), { title: 'حفظ الفيديو', defaultPath: path.join(cfg.outDir && fs.existsSync(cfg.outDir) ? cfg.outDir : path.dirname(p.clips[0].src), (p.name || 'مونتاج') + '.mp4'), filters: [{ name: 'MP4', extensions: ['mp4'] }] }); if (r.canceled) return;
  const out = r.filePath.replace(/\.mp4$/i, ''); p.name = path.basename(out); const proj = mtWrite(p, pngs);
  const j = { id: ++seq, state: 'wait', to: 'e:montage', quick: false, opts: { proj }, src: p.clips[0].src, name: path.basename(out) + '.mp4', kind: 'video', outDir: path.dirname(out) };
  // the name was chosen in the save box: if a file with it exists the user agreed to replace it
  if (fs.existsSync(out + '.mp4')) try { fs.rmSync(out + '.mp4'); } catch {} jobs.push(j); enrol(j); push(j); next(); return j.id; });
ipcMain.handle('mt-captions', async (e, p) => { if (!isMt(e) || !p?.clips?.length) return { error: 'أضف فيديو أولًا' }; const w = mw(e);
  try { send(w, 'mtcap', { note: 'جارٍ تجهيز الصوت' }); const pcm = await rpc('mtaudio', mtWrite({ ...p, layers: [] }, null)); const id = ++seq;
    return await new Promise(ok => { speechCalls.set(id, m => { if (m.segs) ok({ segs: m.segs }); else if (m.e) ok({ error: m.e }); else send(w, 'mtcap', { p: m.p, note: m.note }); }); engine.send({ speech: id, pcm, lang: cfg.lang || 'auto', mk: mk(), segs: true }); }); }
  catch (x) { return { error: x.message }; } });
// a voice recorded over the timeline: saved as an .m4a the user keeps, cleaned of hum and levelled
ipcMain.handle('mt-voice', async (e, bytes) => { if (!isMt(e) || !bytes?.byteLength) return { error: 'لم يُسجَّل صوت' }; const d = path.join(app.getPath('documents'), 'FileShift', 'تسجيلات المونتاج'), n = new Date(), z = x => String(x).padStart(2, '0'), tmp = path.join(app.getPath('temp'), `fs-voice-${process.pid}-${Date.now()}.webm`);
  try { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(tmp, Buffer.from(bytes)); let out = path.join(d, `صوت ${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())} ${z(n.getHours())}.${z(n.getMinutes())}.${z(n.getSeconds())}.m4a`); return { path: await rpc('voice', tmp, out) }; } catch (x) { log('voice', x.message); return { error: 'تعذّر حفظ التسجيل' }; } finally { fs.rmSync(tmp, { force: true }); } });
ipcMain.handle('mt-reveal', (e, f) => { if (isMt(e) && f) shell.showItemInFolder(f); });

// ---------- PDF editor ----------
const peWins = new Map(); // window -> file
function openPdfEdit(file) { const go = () => rpc('locked', [file], pws).then(r => r ? askPw(r.file, r.msg, go) : show(), e => note([file], e.message, true));
  const show = () => { const w = new BrowserWindow({ width: 1320, height: 880, minWidth: 1000, minHeight: 640, show: false, title: path.basename(file), titleBarStyle: MAC ? 'hiddenInset' : 'default', icon: path.join(UI, 'icon.png'), autoHideMenuBar: true, backgroundColor: '#1e1e20', webPreferences: prefs });
    guard(w); w.webContents.on('console-message', e => log('pdfedit', e.message)); peWins.set(w, file); w.on('closed', () => { peWins.delete(w); if (![...peWins.values()].includes(file)) rpc('peclose', file).catch(() => {}); }); w.loadFile(path.join(UI, 'pdfedit.html')); w.once('ready-to-show', () => { w.show(); app.focus({ steal: true }); }); };
  go(); }
const peFile = e => peWins.get(BrowserWindow.fromWebContents(e.sender));
ipcMain.handle('pe-init', e => { const f = peFile(e); return f && { name: path.basename(f), mac: MAC }; });
ipcMain.handle('pe-doc', async e => { const f = peFile(e); if (!f) return; try { return await rpc('pedoc', f, pws[f]); } catch (x) { return { error: x.message }; } });
ipcMain.handle('pe-ocr', async (e, i, mv) => { const f = peFile(e); if (!f) return; try { return await rpc('peocr', f, pws[f], i, mv); } catch (x) { return { error: x.message }; } });
ipcMain.handle('pe-room', async (e, i, q, mv) => { const f = peFile(e); if (!f) return; try { return await rpc('peroom', f, pws[f], i, q, mv); } catch (x) { log('pdf room', x.message); return { error: x.message }; } });
ipcMain.handle('pe-pic', async (e, i, k, mv) => { const f = peFile(e); if (!f) return; try { return await rpc('peimg', f, pws[f], i, k, mv); } catch (x) { return { error: x.message }; } });
ipcMain.handle('pe-page', async (e, i, s, gone, mv) => { const f = peFile(e); if (!f) return; try { return await rpc('pepage', f, pws[f], i, Math.max(.1, Math.min(4, +s || 1)), gone, mv); } catch (x) { return { error: x.message }; } });
ipcMain.handle('pe-img', async e => { if (!peFile(e)) return; const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openFile'], filters: [{ name: 'صور', extensions: F.KIND.image.split(' ') }] }); if (r.canceled) return; let p = r.filePaths[0];
  if (!IMG_OK.has(F.extOf(p))) p = (await rpc('image', p)).path; const ext = F.extOf(p), mime = ext === 'jpg' || ext === 'jpeg' || ext === 'jfif' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : 'image/' + ext; return 'data:' + mime + ';base64,' + fs.readFileSync(p).toString('base64'); });
ipcMain.handle('pe-calc', async (e, q) => { if (!peFile(e)) return; try { const o = await require('./pdfcalc.cjs')(q); if (o.errs?.length) log('form scripts', o.errs.slice(0, 5).join(' | ')); return o; } catch (x) { log('form scripts', x.message); return { e: x.message }; } });
async function peEdits(f, ed, pngs) { const d = path.join(app.getPath('temp'), `fs-pe-${process.pid}-${Date.now()}`); fs.mkdirSync(d, { recursive: true }); let k = 0;
  for (const pg of ed.pages || []) for (const it of pg.items || []) if (it.png != null) { const p = path.join(d, `i${k++}.png`); fs.writeFileSync(p, Buffer.from(pngs[it.png])); it.png = p; }
  const tx = (ed.pages || []).flatMap(p => p.items || []).filter(i => i.txt); if (tx.length) try { ed.words = await require('./pdftext.cjs')(tx, d); } catch (x) { log('pdf words', x.message); /* the picture of the words is used instead */ }
  ed.src = f; ed.pw = pws[f]; const ef = path.join(d, 'e.json'); fs.writeFileSync(ef, JSON.stringify(ed)); return ef; }
ipcMain.handle('pe-save', async (e, ed, pngs) => { const f = peFile(e); if (!f) return; const ef = await peEdits(f, ed, pngs);
  const j = { id: ++seq, state: 'wait', to: 'e:pdfedit', quick: false, opts: { edits: ef }, src: f, name: path.basename(f), kind: 'pdf', outDir: cfg.outDir && fs.existsSync(cfg.outDir) ? cfg.outDir : null }; jobs.push(j); enrol(j); push(j); next(); return j.id; });
ipcMain.handle('pe-print', async (e, ed, pngs) => { const f = peFile(e), w = BrowserWindow.fromWebContents(e.sender); if (!f) return; const t = path.join(app.getPath('temp'), `fs-pep-${process.pid}-${Date.now()}.pdf`);
  try { await rpc('peprint', await peEdits(f, ed, pngs), t); return await require('./print.cjs').printPdf(w, t, { rpc, log }, () => send(w, 'peprint')); } catch (x) { log('pdf print', x.message); return { error: x.message, say: !!x.say || /طباعته/.test(x.message) }; } finally { fs.rmSync(t, { force: true }); } });
ipcMain.handle('pe-reveal', (e, p) => { if (peFile(e) && p) shell.showItemInFolder(p); });

// ---------- watched folders ----------
const watchers = new Map(), seen = new Set();
function watchAll() { for (const w of watchers.values()) w.close(); watchers.clear(); cfg.watch.forEach((r, i) => { try { for (const f of fs.readdirSync(r.dir)) seen.add(path.join(r.dir, f)); const w = fs.watch(r.dir, (_, n) => n && settle(r, path.join(r.dir, n))); w.on('error', () => {}); watchers.set(i, w); } catch (e) { log('watch', r.dir, e.message); } }); }
function settle(r, p) { const n = path.basename(p); if (seen.has(p) || n.startsWith('.') || !fs.existsSync(p) || !F.targets(p).includes(r.to)) return; seen.add(p); let last = -1; const t = setInterval(() => { let s; try { s = fs.statSync(p).size; } catch { clearInterval(t); seen.delete(p); return; } if (s === last && s > 0) { clearInterval(t); const out = path.join(r.dir, 'FileShift'); fs.mkdirSync(out, { recursive: true }); add([p], r.to, true, undefined, out); } last = s; }, 1200); }
ipcMain.handle('watch', async (_, what, i, to) => { if (what === 'add') { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); if (r.canceled) return settings(); cfg.watch.push({ dir: r.filePaths[0], to: to || 'pdf' }); } else if (what === 'to') cfg.watch[i].to = to; else cfg.watch.splice(i, 1); save(); watchAll(); return settings(); });
// drag shortcuts: each wheel has its own key; picking a key another wheel uses swaps the two
const KEYS0 = WIN ? { convert: 'shift', tools: 'ctrl', actions: 'alt' } : { convert: 'shift', tools: 'cmd', actions: 'ctrl' }, KEYOK = WIN ? /^(shift|ctrl|alt|space|[A-Z0-9]|F([1-9]|1[0-2]))$/ : /^(shift|ctrl|alt|cmd)$/;
function keysNow() { const c = cfg.keys || {}, k = {}; for (const n in KEYS0) k[n] = KEYOK.test(c[n]) ? c[n] : KEYS0[n]; return new Set(Object.values(k)).size === 3 ? k : KEYS0; }
function setKey(v) { if (!v) { delete cfg.keys; return; } const k = { ...keysNow() }; if (!KEYS0[v.n] || !KEYOK.test(v.k)) return; const o = Object.keys(k).find(n => k[n] === v.k); if (o) k[o] = k[v.n]; k[v.n] = v.k; cfg.keys = k; }
ipcMain.handle('set', (ev, k, v) => { const r = setCfg(k, v); if (ev.sender === lview?.webContents) send(win, 'cfg'); else if (k === 'live') liveState(); if (k === 'live' && ev.sender === lview?.webContents) liveState(); return r; }); // a change made in the live translation window shows on the settings page too
const setCfg = ((k, v) => { if (k === 'tour') cfg.tour = +v || 0; if (k === 'shelfAuto') { cfg.shelfAuto = !!v; clipWatch(); } if (k === 'q') cfg.q = Math.max(40, Math.min(100, +v)); if (k === 'dpi') cfg.dpi = [100, 150, 200, 300].includes(+v) ? +v : 200; if (k === 'vq') cfg.vq = [18, 20, 24, 28].includes(+v) ? +v : 20; if (k === 'words') cfg.words = !!v; if (k === 'uiLang' && ['ar', 'en'].includes(v) && v !== cfg.uiLang) { cfg.uiLang = v; save(); log('app language', v); setTimeout(() => { menus(); for (const w of BrowserWindow.getAllWindows()) { const u = w.webContents.getURL(); if (!/translate\.html|live\.html/.test(u)) w.webContents.reload(); } }, 300); } if (k === 'pdfWord' && ['auto', 'text', 'ocr'].includes(v)) cfg.pdfWord = v; if (k === 'sdev' && ['auto', 'gpu', 'cpu'].includes(v)) { cfg.sdev = v; try { const d = path.join(app.getPath('userData'), 'models'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'speech-device'), v); } catch {} log('speech device', v); } if (k === 'theme' && ['dark', 'light', 'system'].includes(v)) { cfg.theme = v; nativeTheme.themeSource = v; } if (k === 'wm') cfg.wm = String(v || '').slice(0, 120); if (k === 'wmPos' && ['br', 'bl', 'tr', 'tl', 'c'].includes(v)) cfg.wmPos = v; if (k === 'key') setKey(v); if (k === 'lang' && (v === 'auto' || TR_TO.includes(v))) cfg.lang = v; if (k === 'model' && MODELS[v] && !model) { cfg.model = v; modelErr = null; } if (k === 'shelfKey') { const old = cfg.shelfKey; cfg.shelfKey = v || undefined; if (!bindShelf()) { cfg.shelfKey = old; bindShelf(); save(); return { ...settings(), keyErr: true }; } }
  if (k === 'live') { const old = cfg.live; cfg.live = v || undefined; if (!bindLive()) { cfg.live = old; bindLive(); save(); return { ...settings(), keyErr: true }; } }
  save(); return settings(); });
const info = paths => paths.map(p => { const o = { path: p, name: path.basename(p), ext: F.extOf(p), kind: F.kindOf(p), to: F.targets(p) }; try { if (o.ext === 'txt' && fs.statSync(p).size < 200000) o.text = tidy(fs.readFileSync(p, 'utf8')); } catch {} return o; });
function expand(paths) { const out = []; for (const p of paths) { let d = false; try { d = fs.statSync(p).isDirectory(); } catch {} if (d && !F.kindOf(p)) { try { for (const f of fs.readdirSync(p)) if (!f.startsWith('.') && F.kindOf(f)) out.push(path.join(p, f)); } catch {} } else out.push(p); } return out; }

ipcMain.handle('info', (_, p) => info(expand(p)));
ipcMain.handle('pick', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }); return info(r.filePaths); });
ipcMain.handle('common', (_, p) => F.common(p));
ipcMain.handle('convert', (_, p, to) => add(p, to, false));
function dropped(p, to) { log('drop', p.length, to); if (!p.length || !to) return; if (ACT[to]) Promise.resolve().then(() => ACT[to](p)).catch(e => { log('action', to, e.stack); note(p, 'تعذّر تنفيذ الأمر', true); }); else add(p, to, true); }
ipcMain.on('dropped', (_, l) => { l = l.filter(p => typeof p === 'string' && p); if (!l.length) return; openMain(); if (win.webContents.isLoading()) pending.push(...l); else send(win, 'files', info(expand(l))); });
// ---------- history: every finished job, kept between launches (last 500) ----------
const histFile = () => path.join(app.getPath('userData'), 'history.json'); let hist = null;
const loadHist = () => hist ??= (() => { try { return JSON.parse(fs.readFileSync(histFile(), 'utf8')); } catch { return []; } })();
let histT; const saveHist = () => { clearTimeout(histT); histT = setTimeout(() => { try { fs.writeFileSync(histFile(), JSON.stringify(hist.slice(0, 500))); } catch {} }, 400); };
function addHist(j) { const outs = Array.isArray(j.out) ? j.out : [j.out]; if (!outs[0] || j.to === 'e:montage' && !j.src) return; loadHist().unshift({ id: Date.now() + '-' + j.id, name: j.name, src: j.src || null, srcs: j.srcs || null, out: outs[0], n: outs.length, to: j.to, op: j.op || null, opts: j.op ? null : j.opts || null, label: F.T[j.to]?.[1] || ('تحويل إلى ' + F.lab(j.to)), kind: j.kind, at: Date.now() }); if (hist.length > 500) hist.length = 500; saveHist(); send(win, 'hist'); }
ipcMain.handle('history', () => loadHist().map(h => ({ ...h, there: !!h.out && fs.existsSync(h.out), srcThere: !!h.src && fs.existsSync(h.src) })));
ipcMain.on('hist-open', (_, id) => { const h = loadHist().find(h => h.id === id); if (h?.out && fs.existsSync(h.out)) shell.openPath(h.out); });
ipcMain.on('hist-reveal', (_, id) => { const h = loadHist().find(h => h.id === id); if (h?.out && fs.existsSync(h.out)) shell.showItemInFolder(h.out); });
ipcMain.on('hist-redo', (_, id) => { const h = loadHist().find(h => h.id === id); const src = h?.srcs || (h?.src ? [h.src] : []); if (src.length && src.every(f => fs.existsSync(f))) add(src, h.to, true); });
ipcMain.on('hist-rm', (_, id) => { const l = loadHist(), i = l.findIndex(h => h.id === id); if (i >= 0) { l.splice(i, 1); saveHist(); send(win, 'hist'); } });
ipcMain.on('hist-clear', () => { loadHist().length = 0; saveHist(); send(win, 'hist'); });
ipcMain.on('reveal', (_, id) => { const j = jobs.find(j => j.id === id); if (j?.out) shell.showItemInFolder(path.resolve(j.out)); });
// the ✕ on the floating progress: stops everything still converting or waiting
// an AI job (upscale, background removal, file translation) runs in the hidden model page: stopping it means closing that page, unless live translation is using it
function stopAi() { if (live) return; if (hyOn.size) { hyOn.clear(); engine?.send({ trstop: true }); } const w = trWin; trWin = null; for (const [id, cb] of trCalls) { trCalls.delete(id); try { cb({ e: 'تم الإلغاء' }); } catch {} } try { w?.destroy(); } catch {} }
ipcMain.on('cancel-all', e => { log('cancel all pressed'); if (e.sender !== hud?.webContents) return; const open = jobs.filter(j => ['wait', 'run'].includes(j.state)); if (!open.length) return; const hit = open.some(j => running.has(j)), ai = open.some(j => j.ai && j.state === 'run'); for (const j of open) { j.state = 'err'; j.msg = 'تم الإلغاء'; running.delete(j); push(j); } if (ai) stopAi(); if (hit) { running.clear(); killEngine(); startEngine(); } next(); });
ipcMain.on('cancel', (_, id) => { log('cancel pressed', id); const j = jobs.find(j => j.id === id); if (!j || !['wait', 'run'].includes(j.state)) return; const run = running.has(j), ai = j.ai && j.state === 'run'; j.state = 'err'; j.msg = 'تم الإلغاء'; push(j); if (ai) stopAi(); if (run) { running.delete(j); engine?.send({ cancel: id }); next(); } }); // only this job stops: the engine kills its programs, the others go on
const settings = () => ({ tour: cfg.tour || 0, shelfAuto: !!cfg.shelfAuto, shelfKey: cfg.shelfKey || SHELF0, live: cfg.live || LIVE0, lang: cfg.lang || 'auto', mk: mk(), haves: Object.fromEntries(Object.keys(MODELS).map(k => [k, haveK(k)])), have: haveModel(), model, e: modelErr, keys: keysNow(), words: cfg.words, uiLang: cfg.uiLang || 'ar', pdfWord: cfg.pdfWord || 'auto', sdev: cfg.sdev || 'auto', theme: cfg.theme || 'dark', wm: cfg.wm || '', wmPos: cfg.wmPos || 'br', q: cfg.q, dpi: cfg.dpi, vq: cfg.vq, watch: cfg.watch.map(r => ({ ...r, name: path.basename(r.dir) })), formats: [...new Set(Object.values(F.OUT).join(' ').split(' '))].filter(f => !['extract', '720p', 'hevc'].includes(f)), outDir: cfg.outDir, outName: cfg.outDir && path.basename(cfg.outDir), login: (MAC || WIN) && loginOn() });
ipcMain.handle('settings', () => settings()); ipcMain.handle('ocr', () => rpc('ocr').catch(() => ''));
ipcMain.handle('outdir', async (_, same) => { if (same) cfg.outDir = null; else { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); if (!r.canceled) cfg.outDir = r.filePaths[0]; } save(); return settings(); });
// Starts with the Mac. If macOS won't register the app itself, a small launch agent does the same job
const agent = () => path.join(app.getPath('home'), 'Library', 'LaunchAgents', 'com.ahmedshaker.fileshift.plist'), bundle = () => path.resolve(process.execPath, '..', '..', '..');
const loginOn = () => { try { if (WIN) return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin; return app.getLoginItemSettings().openAtLogin || fs.existsSync(agent()); } catch { return false; } };
function setLogin(on) {
  if (WIN) return app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  try { app.setLoginItemSettings({ openAtLogin: on }); } catch (e) { log('login', e.message); }
  const st = app.getLoginItemSettings(); log('login', on, st.openAtLogin, st.status);
  try { if (on && !st.openAtLogin) { fs.mkdirSync(path.dirname(agent()), { recursive: true }); const x = v => v.replace(/&/g, '&amp;').replace(/</g, '&lt;'); fs.writeFileSync(agent(), `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>com.ahmedshaker.fileshift</string><key>ProgramArguments</key><array>${['/usr/bin/open', '-g', '-j', '-a', bundle(), '--args', '--hidden'].map(a => `<string>${x(a)}</string>`).join('')}</array><key>RunAtLoad</key><true/></dict></plist>\n`); } else if (fs.existsSync(agent())) fs.rmSync(agent()); } catch (e) { log('agent', e.message); }
}
ipcMain.handle('login', (_, on) => { if (MAC || WIN) setLogin(!!on); return settings(); });

app.on('open-file', (e, p) => { e.preventDefault(); macOpened = true; fileAt = Date.now(); opened([p]); }); let macOpened = false, fileAt = 0; // Mac: Open With / double-click on a file
// files opened with the app on Windows arrive as arguments
function openArgs(a) { const l = a.slice(1).filter(p => /^([A-Za-z]:|\\\\)/.test(p) && fs.existsSync(p) && fs.statSync(p).isFile()); if (!l.length) return false; opened(l); return true; }
// a file opened with FileShift (double-click, «فتح بـ FileShift», Open With) goes straight to its editor: PDF -> the PDF editor, an image -> the image editor,
// video and sound -> the montage; any other file goes to the main window's list as before. Files that come one by one (one per file) are gathered for a moment first
let openQ = [], openT = null;
function opened(l) { openQ.push(...l); clearTimeout(openT); openT = setTimeout(() => { const q = [...new Set(openQ)]; openQ = []; app.whenReady().then(() => openFiles(q)); }, 400); }
// Windows: FileShift is named in «فتح باستخدام» for every kind of file it opens (the user's own registry only; the default program of a file is not changed)
function winOpenWith() { try { const exe = process.execPath; if (path.basename(exe).toLowerCase() !== 'fileshift.exe') return; const q = v => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"'), cmd = q(`"${exe}" "%1"`), K = 'HKEY_CURRENT_USER\\Software\\Classes\\', ex = ['doc', 'sheet', 'slide', 'pdf', 'image', 'video', 'audio'].flatMap(k => F.KIND[k].split(' '));
  const r = ['Windows Registry Editor Version 5.00', '', `[${K}FileShift.File]`, '@="FileShift"', '', `[${K}FileShift.File\\DefaultIcon]`, `@="${q(exe)},0"`, '', `[${K}FileShift.File\\shell\\open\\command]`, `@="${cmd}"`, '', `[${K}Applications\\FileShift.exe]`, '"FriendlyAppName"="FileShift"', '', `[${K}Applications\\FileShift.exe\\shell\\open\\command]`, `@="${cmd}"`, '', `[${K}Applications\\FileShift.exe\\SupportedTypes]`, ...ex.map(e => `".${e}"=""`), '', ...ex.flatMap(e => [`[${K}.${e}\\OpenWithProgids]`, '"FileShift.File"=""', ''])].join('\r\n');
  const f = path.join(app.getPath('temp'), `fs-open-${process.pid}.reg`); fs.writeFileSync(f, Buffer.from('\ufeff' + r, 'utf16le')); require('child_process').execFile('reg.exe', ['import', f], { windowsHide: true }, e => { fs.rmSync(f, { force: true }); if (e) return log('open with', e.message); cfg.openWith = 1; save(); log('open with: registered', ex.length); }); } catch (e) { log('open with', e.message); } }
function openFiles(l) {
  const of = l.filter(OF.opens).slice(0, 8); of.forEach(f => OF.open(f)); l = l.filter(f => !of.includes(f)); if (of.length) log('opened in the office editor', of.length); if (!l.length) return; // Word, Excel and PowerPoint files
  const by = k => l.filter(f => F.kindOf(f) === k), av = [...by('video'), ...by('audio')], ed = [...by('pdf').map(f => ['pdfedit', f]), ...by('image').map(f => ['edit', f])];
  const rest = l.filter(f => !['video', 'audio', 'pdf', 'image'].includes(F.kindOf(f))), MAXW = 8; // more than 8 editor windows at once would bury the screen: the rest go to the list
  for (const [m, f] of ed.slice(0, MAXW)) add([f], 'e:' + m, true); /* the same way the wheel opens them (a locked PDF asks for its password first) */ rest.push(...ed.slice(MAXW).map(x => x[1]));
  if (av.length) openMontage(av);
  log('opened files', l.length, 'editors', Math.min(ed.length, MAXW), 'montage', av.length, 'list', rest.length);
  if (rest.length) { openMain(); if (win.webContents.isLoading()) pending.push(...rest); else send(win, 'files', info(rest)); }
}
app.on('second-instance', (_, argv) => app.whenReady().then(() => { if (!(WIN && openArgs(argv))) openMain(); })); /* right-click on several files starts FileShift once per file: each one lands here */
// Mac: opening a file also «activates» the app, which used to bring the main window up beside the document. It comes only when the icon is pressed with no document open
app.on('activate', () => setTimeout(() => { if (Date.now() - fileAt < 3000 || openT && openQ.length) return; const d = docsUp(); if (!d.length) return openMain(); if (!d.some(w => w.isVisible() && !w.isMinimized())) { d[0].restore(); d[0].show(); } }, 400)); app.on('window-all-closed', () => {});
app.on('will-quit', () => { if (gotLock) global.FS_STARTED?.(); /* closed normally: this version works */ globalShortcut.unregisterAll(); try { require('./update.cjs').swap(); } catch {} }); app.on('before-quit', e => { if (OF.dirty().length) { e.preventDefault(); OF.askAll().then(ok => ok && app.quit()); return; } /* documents not saved yet: asked first */ quitting = true; if (engine) killEngine(); try { trWin?.destroy(); } catch {} });
protocol.registerSchemesAsPrivileged([{ scheme: 'fsoffice', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }, { scheme: 'fsapp', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json', css: 'text/css', txt: 'text/plain' };
// a file as a stream that is open only while a piece of it is being read, so an answer nobody finishes reading never keeps the file open
const pieces = (f, a, b) => new ReadableStream({ async pull(c) { const n = Math.min(4 << 20, b - a + 1); if (n <= 0) return c.close(); const h = await fs.promises.open(f, 'r'); try { const q = Buffer.allocUnsafeSlow(n), { bytesRead } = await h.read(q, 0, n, a); if (!bytesRead) throw new Error('short file'); a += bytesRead; c.enqueue(new Uint8Array(q.buffer, 0, bytesRead)); } finally { await h.close(); } } }, { highWaterMark: 1 });
app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark'; // dark unless the user picks light or the system look in the settings (applied once the settings are read below)
  // fsapp://app/… = the app's own files, fsapp://models/… = downloaded models; served cross-origin isolated so WebAssembly can use every core
  protocol.handle('fsoffice', OF.serve); /* the Word / Excel / PowerPoint editor's own files */
  protocol.handle('fsapp', async req => { const u = new URL(req.url); let root = u.host === 'models' ? path.join(app.getPath('userData'), 'models') : path.join(__dirname, '..'), f = path.normalize(path.join(root, decodeURIComponent(u.pathname)));
    if (u.host === 'models' && !fs.existsSync(f)) { root = BUNDLED; f = path.normalize(path.join(root, decodeURIComponent(u.pathname))); } // a model that came with the installer
    const h = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*' };
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return new Response('', { status: 404, headers: h });
    // a model is read here directly: asked only about its size, or for a part of it, no more than that is opened (a file left open could not be deleted and downloaded again on Windows)
    if (u.host === 'models') { const n = fs.statSync(f).size, g = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || ''), a = g ? +g[1] : 0, b = g && g[2] ? Math.min(+g[2], n - 1) : n - 1, H = { ...h, 'Content-Type': MIME[F.extOf(f)] || 'application/octet-stream', 'Content-Length': String(Math.max(0, b - a + 1)), 'Accept-Ranges': 'bytes', ...(g ? { 'Content-Range': `bytes ${a}-${b}/${n}` } : {}) };
      return new Response(req.method === 'HEAD' || b < a ? null : pieces(f, a, b), { status: g ? 206 : 200, headers: H }); }
    const r = await net.fetch(require('url').pathToFileURL(f).toString()); return new Response(r.body, { status: 200, headers: { ...h, 'Content-Type': MIME[F.extOf(f)] || 'application/octet-stream', 'Content-Length': String(fs.statSync(f).size) } }); });
  const hadCfg = fs.existsSync(cfgFile()); try { Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile(), 'utf8'))); } catch {} if (!cfg.uiLang) { cfg.uiLang = hadCfg || /^ar/i.test(app.getLocale() || '') ? 'ar' : 'en'; try { save(); } catch {} } nativeTheme.themeSource = ['light', 'system'].includes(cfg.theme) ? cfg.theme : 'dark'; if (!cfg.autoLang) { cfg.lang = 'auto'; cfg.autoLang = 1; try { save(); } catch {} }
  const ti = WIN ? nativeImage.createFromPath(path.join(UI, 'icon.png')).resize({ width: 32, height: 32 }) : nativeImage.createFromPath(path.join(UI, 'trayTemplate.png')); if (!WIN) ti.setTemplateImage(true); tray = new Tray(ti); tray.setToolTip('FileShift');
  menus = () => { if (MAC) Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'FileShift', submenu: [{ role: 'hide', label: 'إخفاء' }, { type: 'separator' }, { label: 'إغلاق النافذة مع إبقائه يعمل', accelerator: 'Cmd+Q', click: () => { for (const w of BrowserWindow.getAllWindows()) if (w !== wheel && w !== hud && w !== shelf) w.close(); } }, { label: 'إنهاء تمامًا', accelerator: 'Cmd+Alt+Q', click: () => app.quit() }] }, { label: 'تحرير', submenu: [{ role: 'undo', label: 'تراجع' }, { role: 'redo', label: 'إعادة' }, { type: 'separator' }, { role: 'cut', label: 'قص النص' }, { role: 'copy', label: 'نسخ' }, { role: 'paste', label: 'لصق' }, { role: 'selectAll', label: 'تحديد الكل' }] }, { label: 'نافذة', submenu: [{ role: 'minimize', label: 'تصغير' }, { role: 'close', label: 'إغلاق' }, ...(docList().length ? [{ type: 'separator' }, { label: 'الملف التالي', accelerator: 'Ctrl+Tab', enabled: docList().length > 1 || !docList()[0].isFocused(), click: () => nextDoc() }, { label: 'الملف السابق', accelerator: 'Ctrl+Shift+Tab', enabled: docList().length > 1, click: () => nextDoc(true) }, { type: 'separator' }, ...docItems(true)] : [])] }]));
  tray?.setContextMenu(Menu.buildFromTemplate([{ label: 'فتح FileShift', click: openMain }, { type: 'separator' }, { label: 'إنهاء تمامًا', click: () => app.quit() }])); winMenuLabel(); };
  if (WIN) tray.on('click', openMain); menus();
  if (WIN && cfg.openWith !== 1) setTimeout(winOpenWith, 8e3);
  OF.start({ log, cfg, save, TR, UI, MAC, prefs, guard, rpc, tell: m => send(win, m) });
  shelfFiles = (Array.isArray(cfg.shelfList) ? cfg.shelfList : []).filter(f => { try { return fs.existsSync(f); } catch { return false; } }); clipWatch();
  wheel = overlay(W, W, 'wheel.html'); hud = overlay(440, 91, 'hud.html', WIN ? { focusable: true } : {}); /* on Windows a window that can't take focus may not get clicks: this one can, but is shown without taking it */ startEngine(); bindLive(); bindShelf();
  U.start(s => { send(win, 'upd', s); if (s.state === 'ready' && updTold !== s.latest) { updTold = s.latest; try { const { Notification } = require('electron'); if (Notification.isSupported()) { const n = new Notification({ title: TR('تحديث FileShift جاهز'), body: TR(`تم تنزيل الإصدار ${s.latest}. يُطبَّق عند إعادة تشغيل البرنامج.`) }); n.on('click', () => { openMain(); setTimeout(() => send(win, 'goto', 'about'), 600); }); n.show(); } } catch {} } });
  setTimeout(() => global.FS_STARTED?.(), 20e3); // this version started fine: keep it
  // the AI upscale tool was removed in 1.9.22: its model (if it was downloaded) is deleted once, a minute after start
  if (!cfg.upGone) setTimeout(() => askTr({ del: 'Xenova/swin2SR-classical-sr-x2-64' }).then(() => { cfg.upGone = 1; save(); log('old upscale model removed'); }, () => {}), 60e3);
  // dictation was removed in 1.9.31: its own model, whole or half downloaded, and its settings go with it
  try { const d = path.join(app.getPath('userData'), 'models'); if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (/^(mmproj-)?Audar-ASR|^llama-.*\.node/.test(f)) { fs.rmSync(path.join(d, f), { force: true }); log('dictation part removed', f); } if (cfg.dict !== undefined) { delete cfg.dict; save(); } } catch (e) { log('dictation cleanup', e.message); }
  // the app went back to an earlier version at start (an update failed twice, or the user asked): say so once
  try { const nf = path.join(app.getPath('userData'), 'update', 'notice.json'), n = JSON.parse(fs.readFileSync(nf, 'utf8')); fs.rmSync(nf, { force: true }); log('notice', n.kind, n.from, '->', n.to); const { Notification } = require('electron'); if (Notification.isSupported()) new Notification({ title: TR(n.kind === 'rollback' ? 'عاد FileShift إلى إصدار سابق' : 'تم إصلاح FileShift'), body: TR(n.kind === 'rollback' ? `يعمل الآن الإصدار ${n.to} بدلًا من ${n.from}.` : `لم يعمل الإصدار ${n.from}، فعاد البرنامج إلى الإصدار ${n.to}. يمكنك تجربة «إصلاح البرنامج» من صفحة «عن البرنامج».`) }).show(); } catch {}
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => { desktopCapturer.getSources({ types: ['screen'] }).then(s => cb(s[0] ? { video: s[0], audio: 'loopback' } : null), () => cb(null)); }); // live translation hears what the computer plays
  if (WIN) { app.setAppUserModelId('com.ahmedshaker.fileshift'); Menu.setApplicationMenu(null); }
  if ((MAC || WIN) && cfg.login === undefined) { cfg.login = true; save(); setLogin(true); }
  const byFile = (WIN && openArgs(process.argv)) || macOpened; // started to open a file: only its editor shows, not the main window too
  if (!byFile && !(MAC && app.getLoginItemSettings().wasOpenedAtLogin || process.argv.includes('--hidden'))) openMain(); else if (MAC && !byFile) app.dock.hide();
  if (WIN) try { require('./drag-win.cjs')(drag, (...a) => log(...a)); log('drag watcher on'); } catch (e) { log('drag watcher failed', e.stack); }
  if (MAC) { powerSaveBlocker.start('prevent-app-suspension'); try { require('./drag.cjs')(drag); log('drag watcher on'); } catch (e) { log('drag watcher failed', e.stack); } }
  if (process.env.SELFTEST) require(process.env.SELFTEST)({ translator, opened, openMain, add, showWheel, wins: () => ({ win, wheel, hud, shelf }), heard, jobs, openEditor, addShelf, editors, F, drag, more });
});
