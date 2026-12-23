// The part of FileShift's start that comes only with the installer, kept as small as possible. It runs start.cjs from
// the newest downloaded update when there is one (so the start itself can be fixed by an update), and the installed
// start.cjs otherwise, or if the downloaded one breaks while loading.
const { app } = require('electron'), path = require('path'), fs = require('fs');
const here = path.join(__dirname, '..'); global.FS_SHELL = here;
const ver = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version || '0'; } catch { return '0'; } };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let used = false;
try {
  const up = path.join(app.getPath('userData'), 'update'), cur = path.join(up, 'current'), s = path.join(cur, 'src', 'start.cjs'), v = ver(cur), bad = path.join(up, 'start-bad-' + v);
  if (fs.existsSync(s) && newer(v, ver(here)) && !fs.existsSync(bad)) {
    try { used = true; require(s); }
    catch (e) { // the downloaded start broke: never use that version's start again, and start the installed way
      try { fs.writeFileSync(bad, String(e.stack || e)); fs.appendFileSync(path.join(up, 'boot.log'), `${new Date().toISOString()} start.cjs of ${v} failed: ${String(e.message).slice(0, 200)}\n`); } catch {}
      for (const k of Object.keys(require.cache)) if (k.includes(path.sep + 'update' + path.sep + 'current' + path.sep)) delete require.cache[k];
      used = !!global.FS_MAIN_LOADED; } // if the app itself had already started, it stays as it is
  }
} catch {}
if (!used) require('./start.cjs');
