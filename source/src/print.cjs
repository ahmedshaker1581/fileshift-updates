// Printing: every page becomes a sharp picture, then the computer's own print window opens (printer, copies, which pages).
const { app, BrowserWindow } = require('electron'), path = require('path'), fs = require('fs');
const html = pg => { const [a, b] = pg[0].size, wide = a > b; // one paper size for the whole job: a page lying the other way is turned to fill its sheet
  return `<!doctype html><meta charset="utf-8"><style>@page{margin:0;size:${a}pt ${b}pt}body{margin:0}div{position:relative;overflow:hidden;width:100vw;height:99.9vh;break-after:page}div:last-child{break-after:auto}img{display:block;width:100%;height:100%;object-fit:contain}.t img{position:absolute;left:50%;top:50%;width:99.9vh;height:100vw;transform:translate(-50%,-50%) rotate(90deg)}</style>${pg.map(p => `<div${p.size[0] !== p.size[1] && p.size[0] > p.size[1] !== wide ? ' class="t"' : ''}><img src="${path.basename(p.path)}"></div>`).join('')}`; };
// Mac: the system prints the PDF itself. Its print window opens even with no printer added (it can still save a PDF), where Electron's own printing only fails
const JXA = `ObjC.import('Cocoa');ObjC.import('Quartz');function run(a){const n=$.NSApplication.sharedApplication;n.setActivationPolicy(1);const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));if(!d||!d.pageCount)throw new Error('cannot read the pdf');
const p=d.pageAtIndex(0),b=p.boundsForBox(1),r=p.rotation%180!==0,i=$.NSPrintInfo.sharedPrintInfo.copy;i.orientation=(b.size.width>b.size.height)!==r?1:0;i.topMargin=0;i.bottomMargin=0;i.leftMargin=0;i.rightMargin=0;
const o=d.printOperationForPrintInfoScalingModeAutoRotate(i,1,true);o.showsPrintPanel=true;o.showsProgressPanel=true;o.jobTitle=a[1];n.activateIgnoringOtherApps(true);console.log('open');return o.runOperation?'sent':'cancelled'}`;
const macPrint = (file, title, log, ready) => new Promise(ok => { let out = '', err = '', up = false; const c = require('child_process').spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', JXA, file, title], { stdio: ['ignore', 'pipe', 'pipe'] });
  c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { err += d; if (!up && /^open/m.test(err)) { up = true; ready?.(); } }); c.on('error', e => { err += e.message; });
  c.on('close', n => { const s = out.trim(); log('print', n || '', s || err.slice(-300)); ok(n === 0 && s ? { printed: s === 'sent' } : { error: err || 'print' }); }); });
async function printPdf(w, file, { rpc, log }, ready) { if (process.platform === 'darwin' && !module.exports.dry) return macPrint(file, (w.getTitle() || 'FileShift').replace(/^• | — FileShift$/g, ''), log, ready);
  const d = fs.mkdtempSync(path.join(app.getPath('temp'), 'fs-print-')); let pw;
  try { const pg = await rpc('prints', file, d), [a, b] = pg[0].size; fs.writeFileSync(path.join(d, 'p.html'), html(pg)); if (w.isDestroyed()) return { printed: false };
    pw = new BrowserWindow({ show: false, parent: w, webPreferences: { sandbox: true } }); await pw.loadFile(path.join(d, 'p.html')); /* loaded = every picture is in */ ready?.();
    if (module.exports.dry) return await module.exports.dry(pw);
    return await new Promise(ok => { pw.once('closed', () => ok({ printed: false })); pw.webContents.print({ printBackground: true, margins: { marginType: 'none' }, landscape: a > b }, (done, why) => { log('print', done ? 'sent' : why || 'no reason'); ok(done || /cancel/i.test(why || '') ? { printed: !!done } : { error: why || 'print' }); }); }); }
  catch (e) { log('print', e.message); return { error: e.message }; } finally { try { pw?.destroy(); } catch {} fs.rmSync(d, { recursive: true, force: true }); } }
module.exports = { printPdf };
