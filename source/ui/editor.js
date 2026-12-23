const $ = q => document.querySelector(q), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const btn = (x, f, c = 'btn') => { const b = el('button', c, x); b.onclick = f; b.dir = 'auto'; return b; }, stage = $('#stage'), foot = $('#foot'), note = el('span'); note.id = 'note';
let D; const say = (t, bad) => { note.textContent = t; note.classList.toggle('bad', !!bad); };
const fail = t => { stage.replaceChildren(el('div', 'msg', t)); foot.replaceChildren(el('span', 'sp'), btn('إغلاق', () => close())); };
const finish = (files, opts) => { foot.querySelectorAll('button').forEach(b => b.disabled = true); api.done(files, opts); };
// drag to reorder, shared by pages and files
function sortable(box, list, draw) { let from = null; box.ondragstart = e => { const n = e.target.closest('[data-i]'); if (!n) return; from = +n.dataset.i; n.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); };
  box.ondragover = e => { if (from === null) return; e.preventDefault(); const n = e.target.closest('[data-i]'); box.querySelectorAll('.over').forEach(x => x !== n && x.classList.remove('over')); n?.classList.add('over'); };
  box.ondrop = e => { e.preventDefault(); const n = e.target.closest('[data-i]'); if (from !== null && n && +n.dataset.i !== from) list.splice(+n.dataset.i, 0, ...list.splice(from, 1)); from = null; draw(); }; box.ondragend = () => { if (from !== null) { from = null; draw(); } }; }
async function thumbs() { const t = await api.rpc('pdf', D.files[0].path); if (t.error) { fail(t.error); return null; } return t; }
const card = (src, cap, rot = 0) => { const c = el('div', 'pg'), w = el('div', 'im'), i = el('img'); i.src = src; i.alt = ''; i.draggable = false; i.style.transform = `rotate(${rot}deg)`; w.append(i); c.append(w, el('b', '', cap)); return c; };
const digits = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[–—−]/g, '-');

const modes = {
  async pdfrange() {
    const t = await thumbs(); if (!t) return; const n = t.length, box = el('div', 'pages pick'), inp = el('input'), sep = el('input'), lab = el('label'), go = btn('استخراج', null, 'btn pri'); let start = null, ranges = null;
    inp.id = 'r'; inp.type = 'text'; inp.placeholder = '3-7, 10'; inp.setAttribute('aria-label', 'الصفحات'); sep.type = 'checkbox'; lab.append(sep, 'كل نطاق في ملف مستقل');
    const cards = t.map((s, i) => { const c = card(s, 'صفحة ' + (i + 1)); c.tabIndex = 0; c.setAttribute('role', 'button'); const pick = e => { const cur = set(); if (e.shiftKey && start !== null) { for (let k = Math.min(start, i); k <= Math.max(start, i); k++) cur.add(k + 1); } else { cur.has(i + 1) ? cur.delete(i + 1) : cur.add(i + 1); start = i; } write(cur); }; c.onclick = pick; c.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pick(e); } }; return c; });
    const parse = () => { const v = digits(inp.value).replace(/\s*-\s*/g, '-').trim(); if (!v) return []; const out = []; for (const p of v.split(/[,،;\s]+/).map(x => x.trim()).filter(Boolean)) { const m = /^(\d+)(?:-(\d+))?$/.exec(p); if (!m) return 'اكتبها هكذا: 3-7, 10'; const a = +m[1], b = +(m[2] || m[1]); if (a < 1 || b > n || a > n) return `يحتوي الملف على ${n} صفحة فقط`; out.push(a <= b ? [a, b] : [b, a]); } return out; };
    const set = () => new Set((Array.isArray(ranges) ? ranges : []).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));
    const write = s => { const l = [...s].sort((a, b) => a - b), r = []; for (const p of l) { const q = r[r.length - 1]; if (q && q[1] === p - 1) q[1] = p; else r.push([p, p]); } inp.value = r.map(([a, b]) => a === b ? a : `${a}-${b}`).join(', '); sync(); };
    const sync = () => { const r = parse(); ranges = Array.isArray(r) ? r : null; const s = set(); cards.forEach((c, i) => { c.classList.toggle('on', s.has(i + 1)); c.setAttribute('aria-pressed', s.has(i + 1)); }); go.disabled = !ranges?.length; lab.hidden = !ranges || ranges.length < 2; say(typeof r === 'string' ? r : ranges.length ? `${ranges.reduce((x, [a, b]) => x + b - a + 1, 0)} من ${n} صفحة` : 'اكتب أرقام الصفحات أو اضغط عليها', typeof r === 'string'); };
    inp.oninput = sync; inp.onkeydown = e => { if (e.key === 'Enter' && !go.disabled) go.click(); }; go.onclick = () => finish([D.files[0].path], { ranges, separate: sep.checked && ranges.length > 1 });
    box.append(...cards); stage.replaceChildren(box); foot.replaceChildren(el('span', '', 'الصفحات'), inp, lab, note, el('span', 'sp'), go); sync(); inp.focus();
  },
  async pdfpages() {
    const t = await thumbs(); if (!t) return; let l = t.map((_, i) => ({ i, rot: 0 })); const box = el('div', 'pages move'), go = btn('حفظ', () => finish([D.files[0].path], { pages: l }), 'btn pri');
    const draw = () => { box.replaceChildren(...l.map((p, k) => { const c = card(t[p.i], 'صفحة ' + (p.i + 1), p.rot), b = el('div', 'tools'); c.draggable = true; c.dataset.i = k; b.append(btn('تدوير', () => { p.rot = (p.rot + 90) % 360; draw(); }, ''), btn('تكرار', () => { l.splice(k + 1, 0, { ...p }); draw(); }, ''), btn('مسح', () => { l.splice(k, 1); draw(); }, '')); c.append(b); return c; })); go.disabled = !l.length; say(l.length ? `${l.length} صفحة. اسحب الصفحة لتغيير مكانها` : 'يجب إبقاء صفحة واحدة على الأقل', !l.length); };
    sortable(box, l, draw); stage.replaceChildren(box); foot.replaceChildren(note, el('span', 'sp'), btn('تدوير الكل', () => { l.forEach(p => p.rot = (p.rot + 90) % 360); draw(); }), btn('رجوع للأصل', () => { l.splice(0, l.length, ...t.map((_, i) => ({ i, rot: 0 }))); draw(); }), go); draw();
  },
  async pdfmerge() { files(['pdf']); }, async vjoin() { files(['video']); }
};
function files(kinds) {
  const l = [...D.files], box = el('div', 'files'), go = btn('دمج', () => finish(l.map(f => f.path), {}), 'btn pri');
  const mv = (k, d) => { if (l[k + d]) { [l[k], l[k + d]] = [l[k + d], l[k]]; draw(); } };
  const draw = () => { box.replaceChildren(...l.map((f, k) => { const r = el('div', 'f'), b = el('div', 'tools'); r.draggable = true; r.dataset.i = k; r.title = f.name; const up = btn('فوق', () => mv(k, -1), ''), dn = btn('تحت', () => mv(k, 1), ''); up.disabled = !k; dn.disabled = k === l.length - 1; b.append(up, dn, btn('إزالة', () => { l.splice(k, 1); draw(); }, '')); r.append(el('span', '', k + 1), el('bdi', '', f.name), b); return r; })); go.disabled = l.length < 2; say(l.length < 2 ? 'أضف ملفين على الأقل' : 'يتم الدمج بهذا الترتيب'); };
  sortable(box, l, draw); stage.replaceChildren(box); foot.replaceChildren(btn('إضافة ملفات', async () => { l.push(...await api.more(kinds)); draw(); }), note, el('span', 'sp'), go); draw();
}
// ---------- shared controls ----------
const ctl = (label, input, val) => { const c = el('label', 'c'); c.style.display = 'grid'; const h = el('span', '', label); if (val) h.append(val); c.append(h, input); return c; };
function slider(label, min, max, v, f, step = 1, fmt = x => x) { const i = el('input'), b = el('b', '', fmt(v)); Object.assign(i, { type: 'range', min, max, step, value: v }); i.oninput = () => { b.textContent = fmt(+i.value); f(+i.value); }; const c = ctl(label, i, b); c.set = x => { i.value = x; b.textContent = fmt(x); }; i.ondblclick = () => { c.set(v); f(v); }; return c; }
function choose(label, opts, v, f) { const s = el('select'); for (const [k, t] of opts) { const o = el('option', '', t); o.value = k; s.append(o); } s.value = v; s.onchange = () => f(s.value); const c = ctl(label, s); c.sel = s; return c; }
function color(label, v, f) { const i = el('input'); i.type = 'color'; i.value = v; i.oninput = () => f(i.value); return ctl(label, i); }
function check(label, v, f) { const i = el('input'), l = el('label'); i.type = 'checkbox'; i.checked = v; i.onchange = () => f(i.checked); l.append(i, label); return l; }
function pills(opts, v, f) { const w = el('div', 'wr'), bs = opts.map(([k, t]) => { const b = btn(t, () => { set(k); f(k); }); b.dataset.k = k; return b; }); const set = k => bs.forEach(b => { b.classList.toggle('on', b.dataset.k === String(k)); b.setAttribute('aria-pressed', b.dataset.k === String(k)); }); w.append(...bs); w.set = set; set(v); return w; }
const number = (label, v, f, o = {}) => { const i = el('input'); Object.assign(i, { type: 'number', value: v, ...o }); i.oninput = () => f(+i.value); const c = ctl(label, i); c.inp = i; return c; };
function editor(view, side) { const e = el('div', 'ed'), v = el('div', 'view'), s = el('div', 'side'); v.append(...view); s.append(...side.filter(Boolean)); e.append(v, s); stage.style.overflow = 'hidden'; stage.replaceChildren(e); return { v, s }; }
const save = (f, t = 'حفظ') => { const b = btn(t, f, 'btn pri'); foot.replaceChildren(note, el('span', 'sp'), b); return b; };
// movable boxes over a picture or video, kept as fractions of its size
function boxes(wrap, { list, ratio = () => 0, multi, shade, style, change = () => {} }) {
  let sel = multi ? -1 : 0; const api2 = { get sel() { return sel; }, set sel(v) { sel = v; draw(); }, draw };
  function draw() { wrap.querySelectorAll('.bx').forEach(b => b.remove()); list.forEach((b, i) => { const d = el('div', 'bx' + (i === sel ? ' sel' : '') + (shade ? ' shade' : '')); d.dataset.i = i; Object.assign(d.style, { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' }); if (style) Object.assign(d.style, style(b)); for (const h of ['nw', 'ne', 'sw', 'se']) { const k = el('i'); k.dataset.h = h; d.append(k); } wrap.append(d); }); }
  const at = e => { const r = wrap.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }, cl = (v, a, b) => Math.max(a, Math.min(b, v));
  wrap.onpointerdown = e => { const t = e.target.closest('.bx'), [px, py] = at(e); let i, h = e.target.dataset.h; if (t) i = +t.dataset.i; else if (multi) { list.push({ x: cl(px, 0, 1), y: cl(py, 0, 1), w: 0, h: 0, ...multi() }); i = list.length - 1; h = 'se'; } else return; e.preventDefault(); sel = i; const b = list[i], o = { ...b }, isNew = !t; wrap.setPointerCapture(e.pointerId);
    wrap.onpointermove = m => { const [x, y] = at(m), dx = x - px, dy = y - py; if (!h) { b.x = cl(o.x + dx, 0, 1 - o.w); b.y = cl(o.y + dy, 0, 1 - o.h); } else { const ax = h.includes('w') ? o.x + o.w : o.x, ay = h[0] === 'n' ? o.y + o.h : o.y; let nx = cl((h.includes('w') ? o.x : o.x + o.w) + dx, 0, 1), ny = cl((h[0] === 'n' ? o.y : o.y + o.h) + dy, 0, 1), w = Math.abs(nx - ax), hh = Math.abs(ny - ay); const r = ratio(); if (r) { const R = wrap.getBoundingClientRect(), k = R.width / R.height / r; hh = w * k; const room = ny < ay ? ay : 1 - ay; if (hh > room) { hh = room; w = hh / k; } nx = nx < ax ? ax - w : ax + w; ny = ny < ay ? ay - hh : ay + hh; } b.x = Math.min(nx, ax); b.y = Math.min(ny, ay); b.w = w; b.h = hh; } draw(); change(); };
    wrap.onpointerup = () => { wrap.onpointermove = wrap.onpointerup = null; if (b.w < .008 || b.h < .008) { if (isNew) { list.splice(i, 1); sel = -1; } else Object.assign(b, o); } draw(); change(true); }; draw(); change(true); };
  draw(); return api2;
}
// undo and redo for an editor: get() gives its current state, put(s) brings a saved one back and redraws it. The state is recorded after each change (mouse let go, a value changed, a button pressed, or something finished in the background)
function undo(get, put) {
  const cl = v => Array.isArray(v) ? v.map(cl) : v && v.constructor === Object ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cl(x)])) : v, ids = new WeakMap(); let n = 0;
  const key = s => JSON.stringify(s, (k, v) => k === 'tw' ? undefined : v && typeof v === 'object' && !Array.isArray(v) && v.constructor !== Object ? '#' + (ids.get(v) ?? (ids.set(v, ++n), n)) : v);
  const past = [cl(get())], fut = []; let last = key(past[0]), down = false, t = 0;
  const ub = btn('تراجع', () => back()), rb = btn('إعادة', () => fwd()), ui = () => { ub.disabled = past.length < 2; rb.disabled = !fut.length; };
  const mark = () => { if (down) return; const s = get(), k = key(s); if (k === last) return; past.push(cl(s)); if (past.length > 150) past.shift(); fut.length = 0; last = k; ui(); };
  const show = () => { put(cl(past[past.length - 1])); last = key(get()); ui(); };
  const back = () => { mark(); if (past.length < 2) return; fut.push(past.pop()); show(); }, fwd = () => { mark(); if (!fut.length) return; past.push(fut.pop()); show(); };
  const later = ms => { clearTimeout(t); t = setTimeout(mark, ms); };
  addEventListener('pointerdown', e => { if (!e.target.closest?.('#foot')) down = true; }, true); addEventListener('pointerup', () => { down = false; later(30); }, true); addEventListener('pointercancel', () => { down = false; later(30); }, true);
  addEventListener('change', () => later(30), true); addEventListener('input', () => later(400), true); addEventListener('click', e => { if (!e.target.closest?.('#foot')) later(60); }, true); setInterval(mark, 900);
  addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (!(e.metaKey || e.ctrlKey) || (k !== 'z' && k !== 'y') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range') return; e.preventDefault(); k === 'y' || e.shiftKey ? fwd() : back(); });
  const pri = foot.querySelector('.pri'); foot.insertBefore(ub, pri); foot.insertBefore(rb, pri); ui();
}
const fitTo = (w, h, mw, mh) => { const k = Math.min(mw / w, mh / h, 1); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
modes.compress = async () => {
  const f = D.files, img = f.every(x => x.kind === 'image'), vid = f.every(x => x.kind === 'video'), o = { level: 'balanced' }, form = el('div', 'form'), seg = pills([['balanced', 'متوازن'], ['strong', 'أقوى']], 'balanced', v => o.level = v), hint = el('p', 'sub', '');
  let how = 'preset'; const mb = number('الحجم المطلوب للملف الواحد (MB)', 2, v => o.mb = v, { min: .05, step: .1 }), pc = slider('تقليل الحجم بنسبة', 10, 90, 50, v => o.pc = v, 5, v => v + '%'); o.mb = 2; o.pc = 50;
  const show = () => { seg.hidden = how !== 'preset'; seg.style.display = how === 'preset' ? '' : 'none'; mb.style.display = how === 'mb' ? 'grid' : 'none'; pc.style.display = how === 'pc' ? 'grid' : 'none'; };
  form.append(el('bdi', '', f.length > 1 ? `${f.length} ملفات` : f[0].name)); const office = f.some(x => !['image', 'video', 'audio', 'pdf'].includes(x.kind)); if (!office) form.append(choose('الطريقة', [['preset', 'مستوى جاهز'], ['mb', 'حجم محدد'], ['pc', 'نسبة']], 'preset', v => { how = v; show(); })); form.append(seg, mb, pc);
  if (img || vid) form.append(choose(img ? 'أقصى مقاس للصورة' : 'أقصى مقاس للفيديو', [['0', img ? 'نفس المقاس' : 'تلقائي'], ...(img ? [3000, 2000, 1500, 1000] : [1920, 1280, 960, 640]).map(v => [v, v + ' بكسل'])], '0', v => o.max = +v)); stage.replaceChildren(form); show();
  save(() => finish(f.map(x => x.path), { level: o.level, max: o.max, target: how === 'mb' ? o.mb * 1048576 : 0, percent: how === 'pc' ? o.pc : 0 }), 'ضغط');
};
modes.meta = async () => {
  const p = D.files[0].path, m = await api.rpc('meta', p); if (m.error) return fail(m.error); const form = el('div', 'form'), v = { ...m.f }, inp = (k, l) => { const i = el('input'); i.type = 'text'; i.value = v[k] || ''; i.dir = 'auto'; i.oninput = () => v[k] = i.value; return ctl(l, i); };
  const info = el('div', 'info'); for (const [k, x] of m.info) { const r = el('div'); r.append(el('b', '', k), el('span', '', x)); info.append(r); } form.append(el('bdi', '', D.files[0].name), inp('title', 'العنوان'), inp('author', 'المؤلف'), inp('comment', D.files[0].kind === 'image' ? 'حقوق النشر' : 'ملاحظات'), info); stage.replaceChildren(form);
  save(() => finish([p], { f: v })); foot.insertBefore(btn('مسح كل البيانات', () => finish([p], { wipe: true })), foot.lastChild);
};
