// Downloads a big file so that it survives a bad connection: it goes on from where it stopped, tries again by itself, and says the real reason when it can't.
// In the app every download runs in the main process with Electron's own net.fetch, which uses the computer's proxy and trusted certificates (an antivirus that checks secure connections needs that).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const wait = ms => new Promise(r => setTimeout(r, ms)), codes = e => { const l = []; for (let x = e, n = 0; x && n < 5; x = x.cause, n++) l.push(x.code || '', x.message || String(x)); return l.join(' '); };
class Why extends Error { constructor(m, d) { super(m); this.detail = d; } }
const M = { net: 'لا يوجد اتصال بالإنترنت على هذا الجهاز', cert: 'برنامج حماية أو الشبكة يمنع الاتصال الآمن بموقع التنزيل', perm: 'لا يوجد إذن بالكتابة في مجلد البرنامج، وقد يكون السبب برنامج حماية', cut: 'الاتصال ضعيف وانقطع أكثر من مرة. اضغط مرة أخرى وسيكمل من حيث توقف' };
const site = h => `موقع التنزيل محجوب أو لا يستجيب على هذه الشبكة (${h}). جرّب شبكة أخرى`, refused = n => `رفض موقع التنزيل الطلب (${n}). حاول بعد قليل`, room = gb => `لا توجد مساحة كافية على القرص. المطلوب ${gb} جيجابايت`;
// the internet works but this one site doesn't: that is a different problem from no internet
async function reason(e, url, get) { const t = codes(e), h = new URL(url).hostname; if (e instanceof Why) return e; if (/ENOSPC/.test(t)) return new Why(room('1'), t); if (/EACCES|EPERM|EROFS|EBUSY/.test(t)) return new Why(M.perm, t); if (/CERT|SSL|certificate|self.signed|UNABLE_TO_VERIFY/i.test(t)) return new Why(M.cert, t);
  for (const u of ['https://raw.githubusercontent.com/ahmedshaker1581/fileshift-updates/main/latest.json', 'https://www.microsoft.com/']) try { const r = await get(u, { method: 'HEAD', signal: AbortSignal.timeout(8000) }); if (r.status) return new Why(site(h), t); } catch {}
  return new Why(M.net, t); }
// an antivirus may still be reading a file that has just arrived: up to half a minute for it to let go
async function place(part, dest) { for (let i = 0; ; i++) try { return fs.renameSync(part, dest); } catch (e) { if (i > 28) throw Object.assign(new Why(M.perm, codes(e)), { final: true }); await wait(1000); } }
async function run(url, dest, { fetch: get = globalThis.fetch, tell = () => {}, log = () => {}, tries = 4, idle = 40000, pause = 2000 } = {}) {
  const part = dest + '.part'; let fails = 0, last = 0, web = false; const size = () => { try { return fs.statSync(part).size; } catch { return 0; } };
  try { fs.mkdirSync(path.dirname(dest), { recursive: true }); } catch (e) { throw await reason(e, url, get); }
  for (;;) { let have = size(), at = have, fd = null, timer; const stop = new AbortController(), alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('no answer')), idle); };
    try { alive(); const r = await get(url, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'follow', signal: stop.signal });
      if (r.status === 416) { if (have && +(/\*\/(\d+)/.exec(r.headers.get('content-range') || '')?.[1] || 0) === have) { clearTimeout(timer); await place(part, dest); tell(1, have, have); return dest; } /* it was all here already, only its last step was missing */ fs.rmSync(part, { force: true }); throw new Error('HTTP 416'); }
      if (!r.ok) { const x = new Why(refused(r.status), 'HTTP ' + r.status); x.final = r.status < 500 && ![408, 425, 429].includes(r.status); throw x; }
      if (/text\/html/i.test(r.headers.get('content-type') || '')) throw Object.assign(new Why(site(new URL(url).hostname), 'a web page came instead of the file'), { final: true });
      web = true; if (r.status !== 206) at = 0; else { const g = /bytes (\d+)-/.exec(r.headers.get('content-range') || ''); if (g && +g[1] !== have) { fs.rmSync(part, { force: true }); throw new Error('wrong part'); } }
      const len = +(r.headers.get('content-length') || 0), total = len && !r.headers.get('content-encoding') ? at + len : 0, sha = (r.headers.get('x-linked-etag') || '').replace(/"/g, '');
      if (total) try { const s = await fs.promises.statfs(path.dirname(dest)); if (s.bavail * s.bsize < total - at + 5e7) throw Object.assign(new Why(room(((total - at) / 1e9 + .1).toFixed(1)), 'free ' + s.bavail * s.bsize), { final: true }); } catch (e) { if (e instanceof Why) throw e; }
      fd = await fs.promises.open(part, at ? 'a' : 'w'); const from = at; for await (const c of r.body) { alive(); await fd.appendFile(c); at += c.length; if (at - from > 1e6) fails = 0; const n = Date.now(); if (total && n - last > 300) { last = n; tell(at / total, at, total); } }
      await fd.close(); fd = null; if (total && at !== total) throw new Error(`stopped at ${at} of ${total}`);
      if (/^[0-9a-f]{64}$/.test(sha)) { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(part)) h.update(c); if (h.digest('hex') !== sha) { fs.rmSync(part, { force: true }); throw new Error('damaged'); } }
      clearTimeout(timer); await place(part, dest); tell(1, at, at);
      return dest;
    } catch (e) { clearTimeout(timer); try { await fd?.close(); } catch {} const t = codes(e), x = stop.signal.aborted ? new Error('no answer ' + t) : e; log('download', path.basename(dest), `at ${size()}`, codes(x).slice(0, 300)); if (e.final || /ENOSPC|EACCES|EPERM|EROFS/.test(t)) throw await reason(e, url, get);
      if (++fails >= tries) { if (web && !(e instanceof Why)) throw new Why(M.cut, codes(x)); throw await reason(x, url, get); } await wait(Math.min(20000, pause * fails)); } finally { clearTimeout(timer); } }
}
// two askers for the same file share one download
const busy = new Map();
function download(url, dest, o = {}) { const b = busy.get(dest); if (b) { if (o.tell) b.tells.push(o.tell); return b.p; } const tells = o.tell ? [o.tell] : [], p = run(url, dest, { ...o, tell: (...a) => { for (const f of tells) try { f(...a); } catch {} } }).finally(() => busy.delete(dest)); busy.set(dest, { p, tells }); return p; }
module.exports = { download, Why };
