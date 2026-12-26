const { contextBridge, ipcRenderer: r, webUtils } = require('electron');
contextBridge.exposeInMainWorld('api', {
  uiLang: (() => { try { return r.sendSync('ui-lang'); } catch { return 'ar'; } })(), // the app's language (ar / en), read once when the window opens
  win: process.platform === 'win32', dropped: l => r.send('dropped', l),
  path: f => webUtils.getPathForFile(f),
  info: p => r.invoke('info', p), pick: () => r.invoke('pick'), common: p => r.invoke('common', p), convert: (p, to) => r.invoke('convert', p, to),
  settings: () => r.invoke('settings'), outdir: same => r.invoke('outdir', same), login: on => r.invoke('login', on),
  reveal: id => r.send('reveal', id), cancel: id => r.send('cancel', id), cancelAll: () => r.send('cancel-all'), showJobs: () => r.send('show-jobs'), retry: id => r.send('retry', id),
  ocr: () => r.invoke('ocr'), init: () => r.invoke('ed-init'), rpc: (fn, p, x) => r.invoke('ed-rpc', fn, p, x), more: k => r.invoke('ed-more', k), done: (f, o) => r.invoke('ed-done', f, o), tool: (t, k) => r.invoke('tool', t, k), tools: () => r.invoke('tools'), version: () => r.invoke('version'), history: () => r.invoke('history'), hist: (a, id) => r.send('hist-' + a, id),
  watch: (w, i, to) => r.invoke('watch', w, i, to), set: (k, v) => r.invoke('set', k, v), trModel: (k, id) => r.invoke('tr-model', k, id), shelfPin: () => r.send('shelf-pin'), shelfCopyFile: p => r.invoke('shelf-copy-file', p), shelfPerm: () => r.send('shelf-perm'), shelfClose: () => r.send('shelf-close'), shelfPaste: () => r.invoke('shelf-paste'), shelfAuto: () => r.send('shelf-auto'), shelfReady: () => r.send('shelf-ready'), shelfAdd: p => r.send('shelf-add', p), shelfRm: p => r.send('shelf-rm', p), shelfDrag: p => r.send('shelf-drag', p), shelfCopy: t => r.send('shelf-copy', t), liveChunk: (b, o) => r.send('live-chunk', b, o), liveErr: e => r.send('live-err', e), liveShow: () => r.send('live-show'), moreClear: () => r.send('more-clear'), reqs: () => r.invoke('reqs'), reqDel: k => r.invoke('req-del', k), sys: () => r.invoke('sys'), upd: a => r.invoke('upd', a), saveLog: () => r.invoke('save-log'), changes: () => r.invoke('changes'), reqGet: k => r.invoke('req-get', k), reqOpen: k => r.send('req-open', k), trText: o => r.invoke('tr-text', o), liveDo: (k, v) => r.send('live-do', k, v), trOut: m => r.send('tr-out', m),
  toShelf: t => r.send('to-shelf', t), model: () => r.invoke('model'),
  mt: (c, ...a) => r.invoke('mt-' + c, ...a), pe: (c, ...a) => r.invoke('pe-' + c, ...a), of: (c, ...a) => r.invoke('of-' + c, ...a), ofm: (c, ...a) => r.invoke('ofm-' + c, ...a),
  pwInit: () => r.invoke('pw-init'), pwSet: v => r.invoke('pw-set', v),
  on: (c, f) => { if (['job', 'files', 'wheel', 'hover', 'hud', 'warm', 'shelf', 'shelfpin', 'shelfauto', 'shelfno', 'model', 'mtjob', 'mtcap', 'pejob', 'peprint', 'live', 'tr', 'hist', 'reqp', 'upd', 'goto', 'more', 'cfg', 'of', 'ofr'].includes(c)) r.on(c, (_, a) => f(a)); }
});
