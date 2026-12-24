// The window around the office editor: answers what the editor's page asks for (the file, saving, printing) and shows its state in the app's language
(async () => {
  const $ = s => document.querySelector(s), of = api.of, I = await of('init'), ar = I.lang !== 'en'; let port = null, frame = null, hid = 0, ready = false; const wait = new Map();
  const cover = (t, s, p, retry) => { $('#cover').hidden = false; $('#ct').textContent = t; $('#cs').textContent = s || ''; $('#cb').hidden = !!retry; $('#cr').hidden = !retry; $('#cb').classList.toggle('go', p == null); $('#cb i').style.width = p == null ? '' : Math.round(p * 100) + '%'; };
  let tt; const toast = (t, act, fn, name) => { const b = $('#toast'); b.hidden = false; b.firstChild.textContent = t; b.children[1].textContent = name || ''; b.lastChild.hidden = !act; b.lastChild.textContent = act || ''; b.lastChild.onclick = fn || null; clearTimeout(tt); tt = setTimeout(() => b.hidden = true, act ? 7000 : 4500); };
  const opening = () => cover(I.isNew ? 'جارٍ تجهيز ملف جديد' : 'جارٍ فتح الملف', I.isNew ? '' : I.name);
  const got = g => { if (frame) return; if (g.state === 'get') cover('جارٍ تجهيز المحرر لأول مرة', `تم تنزيل ${Math.round(g.p * 100)}%، ويحدث هذا مرة واحدة فقط`, g.p); else if (g.state === 'open') cover('جارٍ تجهيز المحرر لأول مرة', 'بقي القليل', g.p); else if (g.state === 'err') cover('لم يكتمل تجهيز المحرر', 'تأكد من الاتصال بالإنترنت ثم حاول مرة أخرى', null, true); };
  $('#cr').onclick = async () => { got({ state: 'get', p: 0 }); if (await of('ensure')) begin(); };
  const save = () => { if (!port) return of('fail'); const n = ++hid; wait.set(n, m => { if (m.error) of('fail'); }); port.postMessage({ hid: n, request: 'save' }); };
  api.on('of', m => { if (m.get) got(m.get); if (m.save) save(); });
  const MIME = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  const buf = async d => typeof d === 'string' ? new TextEncoder().encode(d) : d && typeof d.getReader === 'function' ? new Uint8Array(await new Response(d).arrayBuffer()) : new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength);
  // the package's own notices, in the app's words
  const say = p => { const t = String(p?.text ?? p?.message ?? p ?? ''), k = p?.kind || p?.type || p?.tone || ''; if (/cancelled/.test(t) || /next to|beside/i.test(t)) return; if (!ar) return toast(t); toast(/not saved|could not be saved|save/i.test(t) && /error/.test(k + JSON.stringify(p)) ? 'لم يُحفظ الملف، حاول مرة أخرى' : /not available|cannot be done/i.test(t) ? 'هذا الاختيار غير متاح هنا' : t); };
  async function answer(e) { const m = e.data; if (!m || typeof m !== 'object') return; if (typeof m.hid === 'number') { const f = wait.get(m.hid); wait.delete(m.hid); f?.(m); return; }
    const { id, method, params: p } = m; if (window.dbg) console.log('call', method, id); const ok = (r = null, tr) => port.postMessage({ id, result: r }, tr || []), no = (code, message) => port.postMessage({ id, error: { code, message: message || code } });
    try { switch (method) {
      case 'session.get': return ok({ v: 1, app: { name: 'office-editor', version: '0.5.4' }, view: { id: 'editor', placement: 'viewer' }, locale: ar ? 'ar-EG' : 'en-US', dir: ar ? 'rtl' : 'ltr', theme: { mode: 'light', tokens: { '--fe-bg': '#ffffff', '--fe-text': '#1f2328', '--fe-text-muted': '#656d76', '--fe-border': '#d0d7de', '--fe-accent': '#2b6cd4' } }, user: { name: ar ? '\u0623\u0646\u0627' : 'Me' },
        files: [{ index: 0, name: I.name, ext: I.ext, size: 0, mime: MIME[I.ext] || '', readOnly: false }], grants: ['files:read', 'files:write', 'ui', 'ui:eval', 'ui:wasm-eval', 'ui:package-fetch', 'ui:frame-package', 'ui:connect-blob', 'ui:download', 'ui:print'] });
      case 'file.read': { const r = await of('read'); if (r.error) return no('failed', r.error); const b = r.bytes.slice().buffer; return ok({ name: I.name, size: b.byteLength, mime: MIME[I.ext] || 'application/octet-stream', bytes: b }, [b]); }
      case 'file.save': { const r = await of('save', await buf(p.data), { beside: p.beside }); if (r.error) return no(r.error === 'cancelled' ? 'cancelled' : 'failed', r.error); if (r.path) toast(r.name ? 'حُفظ في ملف جديد' : 'تم الحفظ', 'فتح المكان', () => of('reveal', r.path), r.name); return ok({ saved: true, size: r.size, name: r.name }); }
      case 'ui.dirty': await of('dirty', !!p?.dirty); return ok();
      case 'ui.toast': say(p); return ok();
      case 'ui.title': return ok();
      case 'ui.close': of('close'); return ok();
      case 'state.get': return ok((await of('get', p?.key)) ?? null);
      case 'state.set': await of('set', p?.key, p?.value); return ok();
      case 'ui.download': { const r = await of('export', p.name, await buf(p.data)); if (r.error) return no(r.error === 'cancelled' ? 'cancelled' : 'failed', r.error); toast('تم الحفظ', 'فتح المكان', () => of('reveal', r.path), r.name); return ok({ saved: true }); }
      case 'ui.print': { const r = await of('print', p.name, await buf(p.data)); return r.error ? no('failed', r.error) : ok({ printed: r.printed }); }
      case 'license.get': return ok({ status: 'free' });
      default: return no('unknown_method'); } } catch (x) { console.error('office host', method, x.message); no('failed', x.message); } }
  addEventListener('message', e => { const d = e.data; if (!d || typeof d !== 'object') return;
    if (d.fs === 'save') return of('want', d.as);
    if (e.source !== frame?.contentWindow) return;
    if (d.fs === 'ui') { if (d.pw) { $('#cover').hidden = true; ready = true; } else if (!d.err && !ready) { ready = true; $('#cover').hidden = true; } else if (d.err && !/^Opening /.test(d.err) && !ready) cover('تعذّر فتح الملف', d.err.replace(/^[^:]*: /, ''), null, false), $('#cb').hidden = true; else if (d.err && !ready) opening(); return; }
    if (d.type !== 'filex:hello' || port) return; const c = new MessageChannel(); port = c.port1; port.onmessage = answer; frame.contentWindow.postMessage({ type: 'filex:port', v: 1 }, '*', [c.port2]); });
  function begin() { if (frame) return; opening(); frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.title = 'محرر المستندات'; frame.src = 'fsoffice://pkg/index.html'; document.body.append(frame); }
  if (I.have) begin(); else { got(I.get.state === 'none' ? { state: 'get', p: 0 } : I.get); if (await of('ensure')) begin(); }
})();
