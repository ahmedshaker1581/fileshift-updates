// The real start of FileShift (boot.cjs, the part that never changes, runs the newest copy of this file). If a newer version of the app's code has been downloaded by the updater, that one runs;
// otherwise the code that came with the installer does.
// update/current  the version in use        update/prev  the last version that worked before it
// A version that worked once gets a .ok file. One that fails to start twice in a row is set aside, and the app goes back
// to update/prev if there is one (else to the installed code), leaving a note that it did so.
const { app } = require('electron'), path = require('path'), fs = require('fs');
const here = global.FS_SHELL || path.join(__dirname, '..'), ver = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version || '0'; } catch { return '0'; } };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const LINKS = ['node_modules', 'bin', 'data'], ok = d => fs.existsSync(path.join(d, 'src', 'main.cjs'));
let up = null; try { up = path.join(app.getPath('userData'), 'update'); fs.mkdirSync(up, { recursive: true }); } catch {}
const log = m => { try { const f = path.join(up, 'boot.log'); if (fs.existsSync(f) && fs.statSync(f).size > 60e3) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').slice(-30e3)); fs.appendFileSync(f, `${new Date().toISOString()} ${m}\n`); } catch {} };
const unlinkTree = d => { if (!fs.existsSync(d)) return; for (const n of LINKS) { const l = path.join(d, n); try { if (fs.lstatSync(l).isSymbolicLink()) fs.unlinkSync(l); } catch {} try { fs.rmdirSync(l); } catch {} } fs.rmSync(d, { recursive: true, force: true }); };
const note = (kind, from, to) => { try { fs.writeFileSync(path.join(up, 'notice.json'), JSON.stringify({ kind, from, to, at: Date.now() })); } catch {} };

// Only one FileShift runs at a time. Right after "restart to update" the old one may still be closing, so wait for it
// instead of quitting (quitting here used to look like a broken update and sent the app back to the old version).
let lock = app.requestSingleInstanceLock();
if (!lock && process.argv.includes('--fs-relaunch')) { const s = new Int32Array(new SharedArrayBuffer(4)); for (let i = 0; !lock && i < 60; i++) { Atomics.wait(s, 0, 0, 250); lock = app.requestSingleInstanceLock(); } }
if (!lock) { app.quit(); return; } // another FileShift is open: that one is shown instead

global.FS_SHELL = here; // the installed app's own code, whichever version runs
const MAIN0 = path.join(here, 'src', 'main.cjs'); let main = MAIN0;
try {
  const cur = path.join(up, 'current'), prev = path.join(up, 'prev'), mark = path.join(up, 'starting'), flag = n => path.join(up, n);
  // asked from the About page: go back to the last version that worked
  // (with no earlier update kept, that is the version the installer brought)
  if (fs.existsSync(flag('rollback'))) { fs.rmSync(flag('rollback'), { force: true }); if (ok(cur)) { const from = ver(cur), old = path.join(up, 'old-' + Date.now()); fs.renameSync(cur, old); try { unlinkTree(old); } catch {} if (ok(prev) && newer(ver(prev), ver(here))) fs.renameSync(prev, cur); fs.writeFileSync(path.join(up, 'skip'), from); fs.rmSync(mark, { force: true }); const to = ok(cur) ? ver(cur) : ver(here); note('rollback', from, to); log(`rollback ${from} -> ${to}`); } }
  if (ok(cur) && newer(ver(cur), ver(here))) {
    const tries = +(fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : 0) || 0;
    if (tries >= 2) { // failed to start twice: set it aside and go back to the last version that worked
      const bad = ver(cur); fs.renameSync(cur, path.join(up, 'failed-' + bad + '-' + Date.now())); fs.rmSync(mark, { force: true });
      if (ok(prev) && newer(ver(prev), ver(here))) fs.renameSync(prev, cur); fs.writeFileSync(path.join(up, 'skip'), bad); note('failed', bad, ok(cur) ? ver(cur) : ver(here)); log(`${bad} did not start twice, now using ${ok(cur) ? ver(cur) : ver(here)}`);
    }
    if (ok(cur) && newer(ver(cur), ver(here))) {
      // the big parts (libraries, ffmpeg, data) are not in an update: they are used from the installed app
      for (const n of LINKS) { const t = path.join(here, n), l = path.join(cur, n); if (!fs.existsSync(t)) continue; let same = false; try { same = fs.realpathSync(l) === fs.realpathSync(t); } catch {} if (!same) { try { if (fs.lstatSync(l).isSymbolicLink()) fs.unlinkSync(l); else fs.rmSync(l, { recursive: true, force: true }); } catch {} fs.symlinkSync(t, l, process.platform === 'win32' ? 'junction' : 'dir'); } }
      fs.writeFileSync(mark, String((+(fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : 0) || 0) + 1));
      global.FS_STARTED = () => { if (!fs.existsSync(mark)) return; fs.rmSync(mark, { force: true }); try { fs.writeFileSync(path.join(cur, '.ok'), String(Date.now())); } catch {} log(`${ver(cur)} started fine`); };
      main = path.join(cur, 'src', 'main.cjs');
    }
  } else if (fs.existsSync(cur) && !newer(ver(cur), ver(here))) { unlinkTree(cur); log('the installed version is as new as the update: update removed'); } // the installer brought something as new or newer
  if (fs.existsSync(prev) && !newer(ver(prev), ver(here))) unlinkTree(prev);
} catch (e) { log('boot ' + e.message); }
try { require(main); } catch (e) { // the downloaded version is broken: set it aside and start the installed one
  log('update failed to start: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); if (main === MAIN0) throw e;
  try { const cur = path.join(up, 'current'), prev = path.join(up, 'prev'), v = ver(cur); fs.renameSync(cur, path.join(up, 'failed-' + v + '-' + Date.now())); fs.rmSync(path.join(up, 'starting'), { force: true }); fs.writeFileSync(path.join(up, 'skip'), v);
    if (ok(prev) && newer(ver(prev), ver(here))) { fs.renameSync(prev, cur); note('failed', v, ver(cur)); log(`${v} is broken, going back to ${ver(cur)}`); app.relaunch({ args: [...process.argv.slice(1).filter(a => a !== '--fs-relaunch'), '--fs-relaunch'] }); app.exit(0); return; }
    note('failed', v, ver(here)); log(`${v} is broken, using the installed ${ver(here)}`); } catch {}
  for (const k of Object.keys(require.cache)) if (k.includes(path.sep + 'update' + path.sep + 'current' + path.sep)) delete require.cache[k];
  require(MAIN0); }
