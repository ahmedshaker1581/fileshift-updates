// Printing: every page becomes a sharp picture, then the computer's own print window opens (printer, copies, which pages).
const { app, BrowserWindow } = require('electron'), path = require('path'), fs = require('fs');
const html = pg => { const [a, b] = pg[0].size, wide = a > b; // one paper size for the whole job: a page lying the other way is turned to fill its sheet
  return `<!doctype html><meta charset="utf-8"><style>@page{margin:0;size:${a}pt ${b}pt}body{margin:0}div{position:relative;overflow:hidden;width:100vw;height:99.9vh;break-after:page}div:last-child{break-after:auto}img{display:block;width:100%;height:100%;object-fit:contain}.t img{position:absolute;left:50%;top:50%;width:99.9vh;height:100vw;transform:translate(-50%,-50%) rotate(90deg)}</style>${pg.map(p => `<div${p.size[0] !== p.size[1] && p.size[0] > p.size[1] !== wide ? ' class="t"' : ''}><img src="${path.basename(p.path)}"></div>`).join('')}`; };
async function printPdf(w, file, { rpc, log }, ready) { const d = fs.mkdtempSync(path.join(app.getPath('temp'), 'fs-print-')); let pw;
  try { const pg = await rpc('prints', file, d), [a, b] = pg[0].size; fs.writeFileSync(path.join(d, 'p.html'), html(pg)); if (w.isDestroyed()) return { printed: false };
    pw = new BrowserWindow({ show: false, parent: w, webPreferences: { sandbox: true } }); await pw.loadFile(path.join(d, 'p.html')); /* loaded = every picture is in */ ready?.();
    if (module.exports.dry) return await module.exports.dry(pw);
    return await new Promise(ok => { pw.once('closed', () => ok({ printed: false })); pw.webContents.print({ printBackground: true, margins: { marginType: 'none' }, landscape: a > b }, (done, why) => ok(done || /cancel/i.test(why || '') ? { printed: !!done } : { error: why || 'print' })); }); }
  catch (e) { log('print', e.message); return { error: e.message }; } finally { try { pw?.destroy(); } catch {} fs.rmSync(d, { recursive: true, force: true }); } }
module.exports = { printPdf };
