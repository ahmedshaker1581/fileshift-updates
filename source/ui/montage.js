// Montage editor: a timeline of clips (main track), text on top and sound underneath, previewed live on a canvas.
const $ = q => document.querySelector(q), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const SIZES = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };
const FILTERS = { none: ['بدون', {}], vivid: ['زاهي', { s: 1.45, c: 1.08 }], warm: ['دافئ', { sep: .28, s: 1.15, b: 1.03 }], cool: ['بارد', { s: .9, b: 1.02, c: 1.05, hue: -12 }], bw: ['أبيض وأسود', { s: 0, c: 1.1 }], vintage: ['قديم', { sep: .55, c: .92, b: .98 }], drama: ['درامي', { c: 1.3, s: .85, b: .95 }], bright: ['مشرق', { b: 1.15, c: .97 }] };
const TRANS = { none: 'بدون', fade: 'تلاشي', dissolve: 'ذوبان', wipeleft: 'مسح ←', wiperight: 'مسح →', slideleft: 'انزلاق ←', slideright: 'انزلاق →', circleopen: 'دائرة', zoomin: 'تكبير' };
const CAPS = {
  karaoke: ['كاريوكي', { size: .046, weight: 800, color: '#ffffff', bg: 'none', stroke: true, shadow: false, glow: false, hl: 'color', hlc: '#facc15', anim: 'none' }],
  one: ['كلمة بكلمة', { size: .075, weight: 900, color: '#ffffff', bg: 'none', stroke: true, shadow: false, glow: false, hl: 'one', hlc: '#ffffff', anim: 'none' }],
  boxword: ['إطار', { size: .046, weight: 800, color: '#ffffff', bg: 'box', bgc: '#000000', bgo: .7, stroke: false, shadow: false, glow: false, hl: 'box', hlc: '#7c3aed', anim: 'none' }],
  neon: ['نيون', { size: .05, weight: 800, color: '#a5f3fc', bg: 'none', stroke: false, shadow: false, glow: true, glowc: '#06b6d4', hl: 'color', hlc: '#f0abfc', anim: 'none' }],
  pop: ['أصفر بارز', { size: .055, weight: 900, color: '#facc15', bg: 'none', stroke: true, shadow: false, glow: false, hl: null, anim: 'pop' }],
  marker: ['قلم تحديد', { size: .045, weight: 800, color: '#111111', bg: 'box', bgc: '#ffffff', bgo: 1, stroke: false, shadow: false, glow: false, hl: 'color', hlc: '#dc2626', anim: 'none' }],
  classic: ['كلاسيكي', { size: .045, weight: 700, color: '#ffffff', bg: 'none', stroke: false, shadow: true, glow: false, hl: null, anim: 'none' }],
  red: ['أحمر عريض', { size: .052, weight: 900, color: '#ffffff', bg: 'none', stroke: true, shadow: false, glow: false, hl: 'box', hlc: '#ef4444', anim: 'pop' }],
  fill: ['يتلوّن أثناء النطق', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'fill', hlc: '#22c55e', anim: 'none' }],
  under: ['خط تحت الكلمة', { size: .048, weight: 800, color: '#ffffff', bg: 'none', stroke: false, shadow: true, hl: 'under', hlc: '#f97316', anim: 'none' }],
  spot: ['بقعة ضوء', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'color', hlc: '#ffffff', dim: true, anim: 'none' }],
  green: ['إطار أخضر', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'box', hlc: '#16a34a', anim: 'none' }],
  blue: ['أزرق فاتح', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'color', hlc: '#38bdf8', anim: 'none' }],
  pink: ['وردي', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, strokec: '#831843', hl: 'color', hlc: '#f472b6', anim: 'none' }],
  hard: ['ثلاثي الأبعاد', { size: .056, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hard: '#7c3aed', hl: 'color', hlc: '#fde047', anim: 'pop' }],
  bigone: ['كلمة عملاقة', { size: .1, weight: 900, color: '#facc15', bg: 'none', stroke: true, sw: 1.4, hl: 'one', hlc: '#facc15', anim: 'none' }],
  oneglow: ['كلمة نيون', { size: .08, weight: 900, color: '#ffffff', bg: 'none', glow: true, glowc: '#d946ef', hl: 'one', hlc: '#ffffff', anim: 'none' }],
  bar: ['شريط أسود', { size: .042, weight: 700, color: '#ffffff', bg: 'bar', bgc: '#000000', bgo: .75, hl: 'color', hlc: '#facc15', anim: 'none' }],
  news: ['أخبار', { size: .042, weight: 800, color: '#ffffff', bg: 'bar', bgc: '#b91c1c', bgo: .95, hl: null, anim: 'slide' }],
  paper: ['ورقة بيضاء', { size: .044, weight: 800, color: '#111111', bg: 'box', bgc: '#fefce8', bgo: 1, hl: 'under', hlc: '#2563eb', anim: 'none' }],
  podcast: ['بودكاست', { size: .046, weight: 800, color: '#e5e7eb', bg: 'box', bgc: '#111827', bgo: .8, hl: 'fill', hlc: '#a78bfa', anim: 'none' }],
  minimal: ['هادئ', { size: .038, weight: 600, color: '#ffffff', bg: 'none', shadow: true, hl: null, anim: 'none' }],
  gold: ['ذهبي فاخر', { size: .05, weight: 800, color: '#fde68a', bg: 'none', stroke: true, strokec: '#78350f', glow: true, glowc: '#f59e0b', hl: 'color', hlc: '#ffffff', anim: 'none' }],
  typing: ['كلمة تلو كلمة', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'color', hlc: '#facc15', anim: 'words' }],
  shakey: ['هزة', { size: .055, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'box', hlc: '#e11d48', anim: 'shake' }],
  zoomy: ['تكبير بطيء', { size: .05, weight: 900, color: '#ffffff', bg: 'none', stroke: true, hl: 'color', hlc: '#4ade80', anim: 'zoom' }],
  comic: ['قصص مصوّرة', { size: .056, weight: 900, color: '#fef08a', bg: 'none', stroke: true, sw: 1.6, hard: '#000000', hl: 'color', hlc: '#fb923c', anim: 'pop' }] };
const SKEYS = ['size', 'weight', 'color', 'bg', 'bgc', 'bgo', 'stroke', 'strokec', 'sw', 'shadow', 'glow', 'glowc', 'hl', 'hlc', 'anim', 'dim', 'hard'];
const TPRE = [['عنوان كبير', { size: .085, weight: 800, bg: 'none', color: '#ffffff', y: .2, shadow: true }], ['نص عادي', { size: .055, weight: 700, bg: 'none', color: '#ffffff', y: .5, shadow: true }], ['ترجمة بخلفية', { size: .045, weight: 700, bg: 'box', bgc: '#000000', color: '#ffffff', y: .82 }], ['تنبيه ملوّن', { size: .06, weight: 800, bg: 'box', bgc: '#facc15', color: '#111111', y: .3 }], ['اقتباس', { size: .05, weight: 500, bg: 'box', bgc: '#7c3aed', color: '#ffffff', y: .7 }],
  // hooks: a short animated line for the first seconds of the video, to stop the scroll
  ['افتتاحية: تكبير', { hook: true, text: 'انتظر! شاهد هذا', size: .08, weight: 900, bg: 'box', bgc: '#facc15', color: '#111111', y: .22, anim: 'zoom' }], ['افتتاحية: كلمة بكلمة', { hook: true, text: 'لم يخبرك أحد بهذا من قبل', size: .075, weight: 900, bg: 'none', color: '#ffffff', stroke: true, y: .25, anim: 'words' }], ['افتتاحية: اهتزاز', { hook: true, text: 'خطأ يقع فيه الجميع', size: .075, weight: 900, bg: 'box', bgc: '#ef4444', color: '#ffffff', y: .22, anim: 'shake' }], ['افتتاحية: دخول من الجانب', { hook: true, text: '3 أمور يجب أن تعرفها', size: .07, weight: 900, bg: 'none', color: '#ffffff', stroke: true, y: .22, anim: 'slide' }]];
let P = { ratio: '9:16', clips: [], texts: [], audio: [] }, M = {}, sel = null, T = 0, playing = false, zoom = 60, past = [], future = [], uid = 1, dirty = null;
const nid = () => 'i' + (uid++) + Date.now().toString(36);
const len = c => Math.max(.05, c.kind === 'image' ? c.dur : (c.out - c.in) / (c.sp || 1));
const trd = i => { const c = P.clips[i], d = c.tr && c.tr.t !== 'none' ? c.tr.d : 0; return P.clips[i + 1] ? Math.min(d, len(c) / 2, len(P.clips[i + 1]) / 2) : 0; };
// auto captions belong to the time of the clip they were heard in: when clips go, their captions go too and the later ones move up with the video
function capsGone(gone) { if (P.clips.every(gone)) { P.texts = P.texts.filter(t => !t.cap); return; } const { s } = times(), spans = P.clips.map((c, i) => gone(c) ? [s[i], s[i] + len(c) - trd(i)] : null).filter(Boolean).sort((a, b) => b[0] - a[0]);
  for (const [a, b] of spans) { const d = b - a, mid = t => t.start + t.dur / 2; P.texts = P.texts.filter(t => !t.cap || mid(t) < a || mid(t) >= b); for (const t of P.texts) if (t.cap && t.start >= b) { t.start -= d; t.words?.forEach(w => { w.s -= d; w.e -= d; }); } } }
function times() { const s = []; let t = 0; P.clips.forEach((c, i) => { s.push(t); t += len(c) - trd(i); }); const v = P.clips.length ? s.at(-1) + len(P.clips.at(-1)) : 0; return { s, total: v }; }
const fmt = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t % 60; return String(m).padStart(2, '0') + ':' + s.toFixed(1).padStart(4, '0'); };
const isAr = t => /[\u0600-\u06FF]/.test(t);

// ---------- history ----------
const snap = () => JSON.stringify(P);
function commit(fn, keep) { const before = snap(); fn?.(); if (snap() === before) return; past.push(before); if (past.length > 120) past.shift(); future = []; changed(keep); }
function changed(keep) { if (!keep && sel && !find(sel)) sel = null; clampT(); drawTL(); insp(); render(); clearTimeout(dirty); dirty = setTimeout(() => api.mt('save', P), 600); $('#undo').disabled = !past.length; $('#redo').disabled = !future.length; }
function undo() { if (!past.length) return; future.push(snap()); P = JSON.parse(past.pop()); changed(); }
function redo() { if (!future.length) return; past.push(snap()); P = JSON.parse(future.pop()); changed(); }
const find = s => s && (s.t === 'v' ? P.clips : s.t === 't' ? P.texts : P.audio).find(x => x.id === s.id);
function clampT() { const { total } = times(); T = Math.min(Math.max(0, T), Math.max(total, ...P.texts.map(t => t.start + t.dur), ...P.audio.map(a => a.start + a.out - a.in), 0)); }

// ---------- media: each file is opened once; formats the preview can't play get a quick copy for watching ----------
async function media(path) {
  if (M[path]) return M[path].ready;
  const m = M[path] = { path }; m.ready = (async () => {
    const r = await api.mt('media', path); if (r.error) { m.error = r.error; return m; } Object.assign(m, r); const fp = r.play.replace(/\\/g, '/'), url = 'file://' + (fp.startsWith('/') ? '' : '/') + encodeURI(fp).replace(/#/g, '%23').replace(/\?/g, '%3F');
    if (r.kind === 'image') { m.el = new Image(); m.el.src = url; await m.el.decode().catch(() => {}); m.w = m.el.naturalWidth; m.h = m.el.naturalHeight; m.thumb = url; }
    else { m.url = url; if (r.kind === 'video') { m.thumb = await thumb(url, Math.min(1, r.dur / 3)); } }
    return m; })(); return m.ready;
}
function thumb(url, at) { return new Promise(ok => { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url; v.onloadeddata = () => { v.currentTime = at; }; v.onseeked = () => { const c = document.createElement('canvas'), k = 160 / (v.videoWidth || 160); c.width = 160; c.height = Math.max(1, Math.round((v.videoHeight || 90) * k)); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', .7)); v.src = ''; }; v.onerror = () => ok(''); setTimeout(() => ok(''), 8000); }); }
// one playing element per timeline item, so two clips can show at once during a transition
const players = new Map();
function player(item) { let p = players.get(item.id); const m = M[item.src]; if (!m?.url) return null; if (p && p.src0 === m.url) return p; p?.pause(); p = document.createElement(m.kind === 'video' && item.kind !== 'audio' ? 'video' : 'audio'); p.preload = 'auto'; p.src = m.url; p.src0 = m.url; p.playsInline = true; players.set(item.id, p); return p; }

// ---------- preview ----------
const cv = $('#cv'), cx = cv.getContext('2d');
function fitCanvas() { const [W, H] = SIZES[P.ratio], st = $('#stage'), k = Math.min(st.clientWidth / W, st.clientHeight / H); cv.style.width = Math.floor(W * k) + 'px'; cv.style.height = Math.floor(H * k) + 'px'; const s = Math.min(1, 1280 / Math.max(W, H)); cv.width = Math.round(W * s); cv.height = Math.round(H * s); render(); }
const css = f => { f = f || {}; let s = ''; if ((f.b ?? 1) !== 1) s += ` brightness(${f.b})`; if ((f.c ?? 1) !== 1) s += ` contrast(${f.c})`; if ((f.s ?? 1) !== 1) s += ` saturate(${f.s})`; if (f.sep) s += ` sepia(${f.sep})`; if (f.hue) s += ` hue-rotate(${f.hue}deg)`; return s.trim() || 'none'; };
function drawClip(c, t, o = {}) {
  const m = M[c.src]; if (!m || m.error) return; const src = m.kind === 'image' ? m.el : players.get(c.id); if (!src) return;
  const sw = m.kind === 'image' ? m.w : src.videoWidth, sh = m.kind === 'image' ? m.h : src.videoHeight; if (!sw || !sh) return;
  const W = cv.width, H = cv.height, turn = (c.rot || 0) % 180 === 90, iw = turn ? sh : sw, ih = turn ? sw : sh, { s: st } = times(), i = P.clips.indexOf(c), kb = c.kind === 'image' && c.kb ? 1 + .15 * Math.min(1, Math.max(0, (T - st[i]) / len(c))) : 1;
  const one = (k, f, a) => { const w = iw * k * (o.zoom || 1) * kb * (c.zm || 1), h = ih * k * (o.zoom || 1) * kb * (c.zm || 1); cx.save(); cx.globalAlpha = a; cx.filter = f; cx.translate(W / 2 + (o.dx || 0) * W - (c.px || 0) * W * ((c.zm || 1) - 1) / 2, H / 2 - (c.py || 0) * H * ((c.zm || 1) - 1) / 2); cx.rotate((c.rot || 0) * Math.PI / 180); if (c.flip) cx.scale(-1, 1); const dw = turn ? h : w, dh = turn ? w : h; cx.drawImage(src, -dw / 2, -dh / 2, dw, dh); cx.restore(); };
  if (c.fit === 'blur' && !(c.kind === 'image' && c.kb)) { one(Math.max(W / iw, H / ih), css(c.f) .replace('none', '') + ' blur(' + Math.round(W / 40) + 'px) brightness(.94)', o.alpha ?? 1); one(Math.min(W / iw, H / ih), css(c.f), o.alpha ?? 1); }
  else one(c.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih), css(c.f), o.alpha ?? 1);
}
// ---------- text: laid out word by word, so a caption can light up the word being said and a hook can move ----------
const FONT = '"SF Arabic","Geeza Pro","Segoe UI",Tahoma,Arial,sans-serif', ease = p => 1 - Math.pow(1 - p, 3);
function wordsOf(t) { const lines = (t.text || ' ').split('\n').map(l => l.split(/\s+/).filter(Boolean)), flat = lines.flat();
  if (t.words?.length === flat.length) return { lines, w: t.words };
  const L = flat.reduce((a, w) => a + w.length + 1, 0) || 1; let at = t.start; const w = flat.map(x => { const d = t.dur * (x.length + 1) / L, o = { w: x, s: at, e: at + d }; at += d; return o; }); return { lines, w }; }
const popK = r => r < .12 ? .6 + .55 * (r / .12) : r < .25 ? 1.15 - .15 * ((r - .12) / .13) : 1;
function stateAt(t, time) { // everything about how a text looks at one moment
  const r = time - t.start, st = { k: 1, dx: 0, dy: 0, a: Math.max(0, Math.min(1, t.fi ? r / t.fi : 1, t.fo ? (t.start + t.dur - time) / t.fo : 1)), upto: 1e9, act: -1 };
  if (t.anim === 'pop') st.k = popK(r); else if (t.anim === 'shake' && r < .7) st.dx = Math.sin(r * 55) * .018 * (1 - r / .7); else if (t.anim === 'zoom') st.k = 1 + .1 * Math.min(1, r / Math.max(.1, t.dur)); else if (t.anim === 'slide' && r < .35) { const p = ease(r / .35); st.dy = (1 - p) * .06; st.a *= p; }
  if (t.anim === 'words' || t.hl) { const { w } = wordsOf(t); let n = 0; w.forEach((x, i) => { if (x.s <= time + 1e-6) n = i + 1; }); if (t.anim === 'words') st.upto = Math.max(1, n); if (t.hl) st.act = Math.max(0, n - 1); if (t.hl === 'one') st.k *= popK(time - (w[st.act]?.s ?? t.start)); }
  return st; }
function layout(t, ctx, W, H, st) {
  const fs = t.size * H, { lines: L0, w } = wordsOf(t); let lines = L0, base = 0; if (t.hl === 'one') { lines = [[w[Math.max(0, st.act)]?.w || '']]; base = Math.max(0, st.act); }
  ctx.font = `${t.weight || 700} ${fs}px ${FONT}`; const sp = ctx.measureText(' ').width, lh = fs * 1.32, pad = t.bg === 'box' ? fs * .45 : fs * .15;
  let gi = base; const max = W * .88 - pad * 2, rows = []; // a line wider than the picture wraps onto the next
  for (const l of lines) { let cur = []; const flush = () => { if (!cur.length) return; rows.push({ ws: cur, wd: cur.reduce((a, b) => a + b.wd, 0) + sp * (cur.length - 1), rtl: isAr(cur.map(c => c.x).join(' ')) }); cur = []; };
    for (const x of l) { const o = { x, i: gi++, wd: ctx.measureText(x).width }; if (cur.length && cur.reduce((a, b) => a + b.wd + sp, 0) + o.wd > max) flush(); cur.push(o); } flush(); }
  if (!rows.length) rows.push({ ws: [], wd: 0, rtl: false });
  const bw = Math.max(1, ...rows.map(r => r.wd)), bh = lh * rows.length - (lh - fs) * .2; return { fs, sp, lh, pad, rows, w: bw + pad * 2, h: bh + pad * 2, cx: (t.x + st.dx) * W, cy: (t.y + st.dy) * H, k: st.k }; }
function textBox(t, ctx, W, H, st = stateAt(t, T)) { const b = layout(t, ctx, W, H, st); return { ...b, w: b.w * b.k, h: b.h * b.k }; }
function drawText(t, ctx, W, H, st = stateAt(t, T)) {
  const b = layout(t, ctx, W, H, st); if (st.a <= 0) return { x: b.cx, y: b.cy, w: 0, h: 0 };
  ctx.save(); ctx.globalAlpha = st.a; ctx.translate(b.cx, b.cy); ctx.scale(b.k, b.k); const x0 = -b.w / 2, y0 = -b.h / 2;
  if (t.bg === 'bar') { ctx.save(); ctx.fillStyle = t.bgc || '#000'; ctx.globalAlpha = st.a * (t.bgo ?? .75); ctx.fillRect(-b.cx / b.k, y0, W / b.k, b.h); ctx.restore(); }
  if (t.bg === 'box') { ctx.save(); ctx.fillStyle = t.bgc || '#000'; ctx.globalAlpha = st.a * (t.bgo ?? .85); ctx.beginPath(); ctx.roundRect(x0, y0, b.w, b.h, b.fs * .3); ctx.fill(); ctx.restore(); }
  ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  b.rows.forEach((r, ri) => { const y = y0 + b.pad + b.lh * ri + b.fs * .5; let x = r.rtl ? r.wd / 2 : -r.wd / 2;
    for (const wd of r.ws) { const wx = r.rtl ? x - wd.wd : x; x = r.rtl ? x - wd.wd - b.sp : x + wd.wd + b.sp; if (wd.i >= st.upto) continue; const on = st.act === wd.i && t.hl && t.hl !== 'one', said = t.hl === 'fill' && st.act >= wd.i;
      if (on && t.hl === 'box') { ctx.save(); ctx.fillStyle = t.hlc || '#7c3aed'; ctx.beginPath(); ctx.roundRect(wx - b.fs * .15, y - b.fs * .62, wd.wd + b.fs * .3, b.fs * 1.24, b.fs * .22); ctx.fill(); ctx.restore(); }
      if (on && t.hl === 'under') { ctx.save(); ctx.fillStyle = t.hlc || '#f97316'; ctx.beginPath(); ctx.roundRect(wx, y + b.fs * .5, wd.wd, b.fs * .14, b.fs * .07); ctx.fill(); ctx.restore(); }
      ctx.direction = isAr(wd.x) ? 'rtl' : 'ltr'; ctx.textAlign = isAr(wd.x) ? 'right' : 'left'; const tx = isAr(wd.x) ? wx + wd.wd : wx, col = (on && t.hl === 'color') || said ? (t.hlc || '#facc15') : t.hl === 'one' ? (t.hlc || t.color) : (t.color || '#fff');
      ctx.save(); if (t.dim && t.hl && !on) ctx.globalAlpha *= .45; if (t.hard) { ctx.save(); ctx.fillStyle = t.hard; for (let d = 1; d <= 4; d++) ctx.fillText(wd.x, tx + b.fs * .018 * d, y + b.fs * .022 * d); ctx.restore(); } if (t.shadow) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = b.fs * .18; ctx.shadowOffsetY = b.fs * .05; } if (t.glow) { ctx.shadowColor = t.glowc || col; ctx.shadowBlur = b.fs * .55; }
      if (t.stroke) { ctx.lineWidth = b.fs * .14 * (t.sw || 1); ctx.strokeStyle = t.strokec || '#000'; ctx.strokeText(wd.x, tx, y); }
      ctx.fillStyle = col; ctx.fillText(wd.x, tx, y); if (t.glow) ctx.fillText(wd.x, tx, y); ctx.restore(); } });
  ctx.restore(); return { x: b.cx - b.w * b.k / 2, y: b.cy - b.h * b.k / 2, w: b.w * b.k, h: b.h * b.k }; }
function render() {
  const W = cv.width, H = cv.height, { s } = times(); cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  const on = P.clips.map((c, i) => [c, i]).filter(([c, i]) => T >= s[i] && T < s[i] + len(c) + (i === P.clips.length - 1 ? .001 : 0));
  if (on.length === 2) { const [[A, i], [B]] = on, d = trd(i), p = Math.min(1, Math.max(0, (T - s[i + 1]) / d)), ty = A.tr.t;
    if (ty === 'slideleft' || ty === 'slideright') { const g = ty === 'slideleft' ? -1 : 1; drawClip(A, T, { dx: g * p }); drawClip(B, T, { dx: -g * (1 - p) }); }
    else if (ty === 'wipeleft' || ty === 'wiperight' || ty === 'circleopen') { drawClip(A, T); cx.save(); cx.beginPath(); if (ty === 'circleopen') cx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * p, 0, 7); else if (ty === 'wipeleft') cx.rect(W * (1 - p), 0, W * p, H); else cx.rect(0, 0, W * p, H); cx.clip(); drawClip(B, T); cx.restore(); }
    else if (ty === 'zoomin') { drawClip(B, T); drawClip(A, T, { zoom: 1 + p * .6, alpha: 1 - p }); }
    else { drawClip(A, T); drawClip(B, T, { alpha: p }); } }
  else if (on.length) drawClip(on[0][0], T);
  for (const t of P.texts) if (T >= t.start && T < t.start + t.dur) drawText(t, cx, W, H);
  $('#empty').hidden = !!P.clips.length || !!P.texts.length; $('#time').textContent = fmt(T) + ' / ' + fmt(times().total); placeBox();
}
// ---------- playing: every element follows the timeline clock ----------
let clock = null;
function sync(force) {
  const { s } = times(), want = new Map();
  P.clips.forEach((c, i) => { if (c.kind !== 'video') return; const pad = .4; if (T >= s[i] - pad && T < s[i] + len(c)) want.set(c.id, [c, c.in + Math.max(0, T - s[i]) * (c.sp || 1), T >= s[i], c.vol ?? 1, c.sp || 1]); });
  P.audio.forEach(a => { if (T >= a.start - .4 && T < a.start + a.out - a.in) want.set(a.id, [a, a.in + Math.max(0, T - a.start), T >= a.start, (a.vol ?? 1) * Math.max(0, Math.min(1, a.fi ? (T - a.start) / a.fi : 1, a.fo ? (a.start + a.out - a.in - T) / a.fo : 1))]); });
  for (const [id, p] of players) if (!want.has(id)) { p.pause(); }
  for (const [id, [it, at, live, vol, rate = 1]] of want) { const p = player(it); if (!p) continue; p.volume = Math.max(0, Math.min(1, vol)); p.muted = !!window.REC; if (p.playbackRate !== rate) p.playbackRate = rate;
    if (playing && live) { if (force || Math.abs(p.currentTime - at) > .25) p.currentTime = at; if (p.paused) p.play().catch(() => {}); }
    else { p.pause(); if (force || Math.abs(p.currentTime - at) > .04) p.currentTime = at; } }
}
function play(on) {
  if (typeof on !== 'boolean') { if (window.REC) return $('#vhold').click(); on = !playing; } // while recording, Space and the play button pause the recording too
  const end = Math.max(times().total, ...P.texts.map(t => t.start + t.dur), ...P.audio.map(a => a.start + a.out - a.in), 0); if (on && !end) return;
  playing = on; $('#play').textContent = on ? '❚❚' : '▶';
  if (on) { if (T >= end - .05) T = 0; const t0 = performance.now(), T0 = T; sync(true); const tick = now => { if (!playing) return; T = T0 + (now - t0) / 1000; if (T >= end) { T = end; play(false); } sync(); render(); movePH(); clock = requestAnimationFrame(tick); }; clock = requestAnimationFrame(tick); }
  else { cancelAnimationFrame(clock); sync(true); render(); movePH(); }
}
function seek(t) { T = Math.max(0, t); clampT(); sync(true); render(); movePH(); setTimeout(render, 80); setTimeout(render, 250); }

// ---------- text box on the preview: drag to move, corner to resize ----------
const box = $('#txbox');
function placeBox() { const t = sel?.t === 't' && find(sel); if (!t || T < t.start || T >= t.start + t.dur) { box.hidden = true; return; } const b = textBox(t, cx, cv.width, cv.height), r = cv.getBoundingClientRect(), st = $('#stage').getBoundingClientRect(), k = r.width / cv.width;
  Object.assign(box.style, { left: (r.left - st.left + (b.cx - b.w / 2) * k) + 'px', top: (r.top - st.top + (b.cy - b.h / 2) * k) + 'px', width: b.w * k + 'px', height: b.h * k + 'px' }); box.hidden = false; }
box.innerHTML = '<i></i>';
box.onpointerdown = e => { const t = find(sel); if (!t) return; e.preventDefault(); box.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, o = { x: t.x, y: t.y, size: t.size }, before = snap(), rs = e.target.tagName === 'I';
  box.onpointermove = ev => { if (rs) t.size = Math.max(.015, Math.min(.3, o.size * (1 + (ev.clientX - x0 + ev.clientY - y0) / 200))); else { t.x = Math.min(1, Math.max(0, o.x + (ev.clientX - x0) / r.width)); t.y = Math.min(1, Math.max(0, o.y + (ev.clientY - y0) / r.height)); if (Math.abs(t.x - .5) < .015) t.x = .5; } render(); };
  box.onpointerup = () => { box.onpointermove = null; if (snap() !== before) { past.push(before); future = []; changed(true); } }; };
cv.onpointerdown = e => { const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * cv.width, y = (e.clientY - r.top) / r.height * cv.height;
  const hit = [...P.texts].reverse().find(t => { if (T < t.start || T >= t.start + t.dur) return false; const b = textBox(t, cx, cv.width, cv.height); return Math.abs(x - b.cx) < b.w / 2 && Math.abs(y - b.cy) < b.h / 2; });
  if (hit) { select({ t: 't', id: hit.id }); requestAnimationFrame(() => box.onpointerdown(e)); } };

// ---------- timeline ----------
const PAD = 64; // #tlin's left padding (the track names): the playhead and pointer positions are measured from there, like the clips and the ruler
const tl = $('#tl'), tlin = $('#tlin'), X0 = 64, px = t => X0 + t * zoom, at = x => (x - X0) / zoom;
// the page is right-to-left, where a scroll box starts at its right end and counts scrollLeft below 0: these read and set it as if it ran left to right
const SLmax = () => Math.max(0, tl.scrollWidth - tl.clientWidth), RTLs = () => getComputedStyle(tl).direction === 'rtl', getSL = () => RTLs() ? tl.scrollLeft + SLmax() : tl.scrollLeft, setSL = v => { v = Math.max(0, Math.min(SLmax(), v)); tl.scrollLeft = RTLs() ? v - SLmax() : v; };
function laneOf(list, it) { const lanes = []; return list.map(x => { let l = 0; while ((lanes[l] || []).some(y => x.start < y.e && y.s < x.start + (x.dur ?? x.out - x.in))) l++; (lanes[l] ||= []).push({ s: x.start, e: x.start + (x.dur ?? x.out - x.in) }); return l; }); }
function drawTL() {
  const { s, total } = times(), end = Math.max(total, ...P.texts.map(t => t.start + t.dur), ...P.audio.map(a => a.start + a.out - a.in), 0) + 8;
  tlin.style.width = (X0 + end * zoom + 40) + 'px';
  const ru = $('#ruler'); ru.replaceChildren(); const step = [.5, 1, 2, 5, 10, 15, 30, 60, 120].find(x => x * zoom >= 70);
  for (let t = 0; t <= end; t += step / 5) { const big = Math.abs(t / step - Math.round(t / step)) < 1e-6, i = el('i', big ? 'b' : ''); i.style.left = px(t) + 'px'; ru.append(i); if (big) { const sp = el('span', '', fmt(t).replace(/\.0$/, '')); sp.style.left = px(t) + 'px'; ru.append(sp); } }
  const V = $('#trV'), Tr = $('#trT'), A = $('#trA'); for (const tr of [V, Tr, A]) [...tr.querySelectorAll('.it,.ins')].forEach(x => x.remove());
  P.clips.forEach((c, i) => { const m = M[c.src] || {}, d = el('div', 'it' + (sel?.id === c.id ? ' sel' : '')); d.style.left = px(s[i]) + 'px'; d.style.width = Math.max(6, len(c) * zoom) + 'px'; if (m.thumb) d.style.backgroundImage = `url("${m.thumb}")`; d.append(el('span', 'nm', (c.kind === 'image' ? '🖼 ' : '') + c.src.split(/[\\/]/).pop()), el('div', 'h l'), el('div', 'h r')); if (trd(i) > 0) d.append(el('span', 'tr', '⇄')); d.dataset.t = 'v'; d.dataset.id = c.id; V.append(d); });
  const tl2 = laneOf(P.texts); Tr.style.height = Math.max(44, (Math.max(0, ...tl2) + 1) * 30 + 4) + 'px';
  P.texts.forEach((t, i) => { const d = el('div', 'it ' + (t.cap ? 'cap' : 'tx') + (sel?.id === t.id ? ' sel' : '')); Object.assign(d.style, { left: px(t.start) + 'px', width: Math.max(6, t.dur * zoom) + 'px', top: (tl2[i] * 30 + 2) + 'px', bottom: 'auto', height: '26px' }); d.append(el('span', 'nm', t.text.replace(/\n/g, ' ')), el('div', 'h l'), el('div', 'h r')); d.dataset.t = 't'; d.dataset.id = t.id; Tr.append(d); });
  const al = laneOf(P.audio); A.style.height = Math.max(44, (Math.max(0, ...al) + 1) * 40 + 4) + 'px';
  P.audio.forEach((a, i) => { const m = M[a.src] || {}, d = el('div', 'it au' + (sel?.id === a.id ? ' sel' : '')); Object.assign(d.style, { left: px(a.start) + 'px', width: Math.max(6, (a.out - a.in) * zoom) + 'px', top: (al[i] * 40 + 2) + 'px', bottom: 'auto', height: '36px' }); if (m.peaks?.length) d.append(wave(m, a)); d.append(el('span', 'nm', '♪ ' + a.src.split(/[\\/]/).pop()), el('div', 'h l'), el('div', 'h r')); d.dataset.t = 'a'; d.dataset.id = a.id; A.append(d); });
  movePH();
}
function wave(m, a) { const c = el('canvas'), w = Math.max(6, Math.min(4000, (a.out - a.in) * zoom)); c.width = w; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#99f6e4'; for (let x = 0; x < w; x += 2) { const t = a.in + (x / w) * (a.out - a.in), v = m.peaks[Math.min(m.peaks.length - 1, Math.floor(t / m.dur * m.peaks.length))] || 0, h = Math.max(1, v * 32); g.fillRect(x, 18 - h / 2, 1.5, h); } return c; }
function movePH() { $('#ph').style.left = PAD + px(T) + 'px'; const x = px(T) - getSL(); if (playing && (x > tl.clientWidth - 40 || x < X0)) setSL(px(T) - X0 - 40); }
// seeking: the ruler and the playhead handle
function scrub(e) { const r = tlin.getBoundingClientRect(), mv = ev => { play(false); seek(at(ev.clientX - r.left - PAD)); }; mv(e); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); }
$('#ruler').onpointerdown = scrub; $('#ph i').onpointerdown = scrub;
// dragging items: the body moves, the edges trim
tlin.addEventListener('pointerdown', e => {
  const d = e.target.closest('.it'); if (!d) { if (e.target.closest('.track')) { select(null); scrub(e); } return; }
  e.preventDefault(); const s0 = { t: d.dataset.t, id: d.dataset.id }; select(s0); const it = find(s0), m = M[it.src], edge = e.target.classList.contains('h') ? (e.target.classList.contains('l') ? 'l' : 'r') : null, x0 = e.clientX, o = JSON.parse(JSON.stringify(it)), before = snap(), snapTo = sn();
  let moved = false, ins = null, to = 0;
  const mv = ev => { const dt = (ev.clientX - x0) / zoom; if (Math.abs(ev.clientX - x0) > 3) moved = true; if (!moved) return;
    if (s0.t === 'v') {
      if (edge === 'r') { if (it.kind === 'image') it.dur = Math.max(.3, o.dur + dt); else it.out = Math.min(m?.dur ?? o.out, Math.max(o.in + .2, o.out + dt)); }
      else if (edge === 'l') { if (it.kind === 'image') it.dur = Math.max(.3, o.dur - dt); else it.in = Math.max(0, Math.min(o.out - .2, o.in + dt)); }
      else { // reorder: where the pointer is among the other clips
        const { s } = times(), t = at(ev.clientX - tlin.getBoundingClientRect().left - PAD); to = P.clips.filter((c, i) => c.id !== it.id && t > s[i] + len(c) / 2).length; ins ??= el('div', 'ins'); const others = P.clips.filter(c => c.id !== it.id), idx = P.clips.map(c => c.id); let xs = 0; for (let i = 0; i < to; i++) xs += len(others[i]); ins.style.left = px(xs) + 'px'; $('#trV').append(ins); d.classList.add('ghost'); return; }
    } else if (s0.t === 't') {
      if (edge === 'r') it.dur = Math.max(.2, snapTo(o.start + o.dur + dt) - o.start); else if (edge === 'l') { const st = Math.min(o.start + o.dur - .2, Math.max(0, snapTo(o.start + dt))); it.dur = o.dur + o.start - st; it.start = st; } else it.start = Math.max(0, snapTo(o.start + dt, o.dur));
    } else {
      const L = o.out - o.in; if (edge === 'r') it.out = Math.min(m?.dur ?? o.out, Math.max(o.in + .2, snapTo(o.start + L + dt) - o.start + o.in)); else if (edge === 'l') { let st = Math.max(0, snapTo(o.start + dt)); st = Math.max(o.start - o.in, Math.min(o.start + L - .2, st)); it.in = o.in + (st - o.start); it.start = st; } else it.start = Math.max(0, snapTo(o.start + dt, L));
    }
    drawTL(); render(); };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); ins?.remove(); if (s0.t === 'v' && !edge && moved) { const i = P.clips.indexOf(it); P.clips.splice(i, 1); P.clips.splice(to, 0, it); } if (snap() !== before) { past.push(before); future = []; } changed(true); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
});
// snapping to the playhead and to clip edges, within 8 pixels
function sn() { const { s } = times(), pts = [T, 0, ...s, ...P.clips.map((c, i) => s[i] + len(c)), ...P.texts.flatMap(t => [t.start, t.start + t.dur]), ...P.audio.flatMap(a => [a.start, a.start + a.out - a.in])];
  return (t, L) => { for (const p of pts) { if (Math.abs(p - t) * zoom < 8) return p; if (L != null && Math.abs(p - (t + L)) * zoom < 8) return p - L; } return t; }; }

// ---------- adding ----------
async function addFiles(list, where) {
  for (const f of list) { const m = await media(f.path); if (m.error) { status(m.error, true); continue; }
    if (m.kind === 'audio') commit(() => P.audio.push({ id: nid(), src: f.path, start: where ?? Math.max(0, T), in: 0, out: m.dur, vol: 1, fi: 0, fo: .5 }));
    else commit(() => { const c = { id: nid(), src: f.path, kind: m.kind, in: 0, out: m.dur || 4, dur: m.kind === 'image' ? 4 : undefined, fit: 'cover', vol: 1, f: {}, fp: 'none', tr: { t: 'none', d: .5 } }; if (m.kind === 'video') delete c.dur; P.clips.push(c); });
    binAdd(f.path); }
  if (P.clips.length === list.length && list.length) { const m = M[P.clips[0].src]; if (m.w && m.h && !past.slice(0, -list.length).length) { const r = m.w / m.h, best = Object.entries(SIZES).sort((a, b) => Math.abs(a[1][0] / a[1][1] - r) - Math.abs(b[1][0] / b[1][1] - r))[0][0]; P.ratio = best; setRatio(best, true); } }
  drawTL(); render(); setTimeout(render, 300);
}
function binAdd(path) { if ($(`#bin [data-p="${CSS.escape(path)}"]`)) return; const m = M[path], d = el('div', 'mi' + (m.kind === 'audio' ? ' aud' : '') + (m.error ? ' bad' : '')); d.dataset.p = path; d.title = path;
  if (m.kind === 'audio') d.append('♪'); else if (m.thumb) { const i = el('img'); i.src = m.thumb; d.append(i); } if (m.dur) d.append(el('em', '', fmt(m.dur).replace(/^00:/, '0:'))); d.append(el('span', 'nm', path.split(/[\\/]/).pop()));
  const x = el('button', 'mx', '×'); x.title = 'إزالة من المشروع'; x.setAttribute('aria-label', 'إزالة من المشروع'); x.onclick = e => { e.stopPropagation(); binRemove(path); }; d.append(x);
  d.onclick = () => addFiles([{ path }]); d.draggable = true; d.ondragstart = e => e.dataTransfer.setData('text/fs-path', path); $('#bin').append(d); }
// takes a file out of the project, with every piece of it on the timeline (the file itself stays on the computer)
function binRemove(path) { const used = P.clips.filter(c => c.src === path).length + P.audio.filter(a => a.src === path).length;
  if (used && !confirm(`هذا الملف مستخدم ${used} مرة في الخط الزمني. إزالته من المشروع ستحذف هذه المقاطع أيضًا (الملف نفسه لن يُحذف من جهازك).`)) return;
  commit(() => { capsGone(c => c.src === path); P.clips = P.clips.filter(c => c.src !== path); P.audio = P.audio.filter(a => a.src !== path); }); $(`#bin [data-p="${CSS.escape(path)}"]`)?.remove(); }
// voice-over: records from the playhead while the timeline plays silently, then lands on the audio track at that point
{ let rec = null, keep = true, len = 0, since = 0, tick = null; const V = $('#vbar'), b = $('#voice');
  const PAUSE = '<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor"><rect x="4" y="3" width="4.2" height="14" rx="1.2"/><rect x="11.8" y="3" width="4.2" height="14" rx="1.2"/></svg>', GO = '<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor"><path d="M5.5 3.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7z"/></svg>';
  const now = () => len + (since ? performance.now() - since : 0), clock = () => { const x = Math.floor(now() / 1000); $('#vt').textContent = Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0'); };
  const face = held => { V.classList.toggle('held', held); $('#vhold').innerHTML = held ? GO : PAUSE; const l = (window.T || (x => x))(held ? 'استئناف التسجيل' : 'إيقاف مؤقت'); $('#vhold').title = l; $('#vhold').setAttribute('aria-label', l); };
  // the picture stops and goes on together with the recording, so the voice stays on its place
  $('#vhold').onclick = () => { if (!rec) return; if (rec.state === 'recording') { rec.pause(); len = now(); since = 0; face(true); play(false); status('التسجيل متوقف مؤقتًا'); } else if (rec.state === 'paused') { rec.resume(); since = performance.now(); face(false); if (T < times().total - .05) play(true); status('جارٍ التسجيل… تحدّث الآن، ويُعرض الفيديو بدون صوت'); } };
  $('#vstop').onclick = () => { if (rec) { keep = true; rec.stop(); } }; $('#vx').onclick = () => { if (rec) { keep = false; rec.stop(); } };
  b.onclick = async () => { if (rec) return; b.disabled = true;
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { return status('لا يوجد إذن للميكروفون: الإعدادات ← الخصوصية والأمن ← الميكروفون', true); } finally { b.disabled = false; }
    const at = Math.max(0, T), parts = []; keep = true; rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm' }); rec.ondataavailable = e => e.data.size && parts.push(e.data);
    rec.onstop = async () => { stream.getTracks().forEach(t => t.stop()); clearInterval(tick); window.REC = false; play(false); rec = null; since = 0; V.hidden = true; b.hidden = false; if (!keep) return status('أُلغي التسجيل'); status('جارٍ حفظ التسجيل…');
      const r = await api.mt('voice', new Uint8Array(await new Blob(parts).arrayBuffer())); if (r?.error) return status(r.error, true); await addFiles([{ path: r.path }], at); status('أُضيف تسجيلك إلى خط الصوت'); };
    window.REC = true; rec.start(500); len = 0; since = performance.now(); face(false); clock(); clearInterval(tick); tick = setInterval(clock, 200); b.hidden = true; V.hidden = false; status('جارٍ التسجيل… تحدّث الآن، ويُعرض الفيديو بدون صوت'); play(true); }; }
// ready templates: one choice sets the frame, quality, frame rate and file type for where the video is going
$('#tpl').onchange = e => { const t = { reel: ['9:16', '1080', '30', 'mp4'], yt: ['16:9', '1080', '30', 'mp4'], post: ['4:5', '1080', '30', 'mp4'], sq: ['1:1', '1080', '30', 'mp4'], gif: [null, '720', '30', 'gif'] }[e.target.value]; e.target.value = ''; if (!t) return;
  if (t[0]) $(`#ratio [data-r="${t[0]}"]`)?.click(); for (const [id, v] of [['q', t[1]], ['fps', t[2]], ['fmt', t[3]]]) { const s = $('#' + id); if (s.value !== v) { s.value = v; s.dispatchEvent(new Event('change')); } } status('تم ضبط المقاس والجودة للقالب'); };
$('#add').onclick = async () => { const l = await api.mt('pick'); for (const f of l) await media(f.path), binAdd(f.path); if (!P.clips.length) addFiles(l); };
for (const z of [$('#stage'), $('#tl')]) { z.ondragover = e => { e.preventDefault(); $('#stage').classList.add('drop'); }; z.ondragleave = () => $('#stage').classList.remove('drop');
  z.ondrop = async e => { e.preventDefault(); $('#stage').classList.remove('drop'); const p = e.dataTransfer.getData('text/fs-path'), files = p ? [{ path: p }] : [...e.dataTransfer.files].map(f => ({ path: api.path(f) })).filter(f => f.path); let where; if (z.id === 'tl') where = Math.max(0, at(e.clientX - tlin.getBoundingClientRect().left)); addFiles(files, where); }; }
TPRE.forEach(([name, st]) => { const b = el('button', '', name); b.style.fontWeight = st.weight; if (st.bg === 'box') { b.style.background = st.bgc; b.style.color = st.color; } b.onclick = () => { const { hook, ...rest } = st, t = { id: nid(), text: 'اكتب هنا', start: hook ? 0 : T, dur: 3, x: .5, fi: hook ? 0 : .3, fo: .3, ...rest }; commit(() => P.texts.push(t)); select({ t: 't', id: t.id }); setTimeout(() => { const a = $('#insp textarea'); a?.focus(); a?.select(); }, 30); }; $('#tpre').append(b); });

// ---------- editing ----------
function select(s) { sel = s; drawTL(); insp(); render(); }
function split() { const s0 = sel && find(sel) ? sel : null; let it = s0 && find(s0), t = s0?.t;
  if (!it || t === 'v') { const { s } = times(); const i = it ? P.clips.indexOf(it) : P.clips.findIndex((c, i) => T > s[i] && T < s[i] + len(c)); if (i < 0) return; const c = P.clips[i], k = T - s[i]; if (k < .1 || k > len(c) - .1) return;
    commit(() => { const b = JSON.parse(JSON.stringify(c)); b.id = nid(); if (c.kind === 'image') { b.dur = c.dur - k; c.dur = k; } else { c.out = c.in + k; b.in = c.out; } b.tr = c.tr; c.tr = { t: 'none', d: .5 }; P.clips.splice(i + 1, 0, b); }); return; }
  if (t === 't') { const k = T - it.start; if (k < .1 || k > it.dur - .1) return; commit(() => { const b = { ...it, id: nid(), start: T, dur: it.dur - k }; it.dur = k; P.texts.push(b); }); }
  else { const k = T - it.start; if (k < .1 || k > it.out - it.in - .1) return; commit(() => { const b = { ...it, id: nid(), start: T, in: it.in + k }; it.out = it.in + k; P.audio.push(b); }); } }
function del() { if (!sel) return; commit(() => { if (P.clips.some(c => c.id === sel.id)) capsGone(c => c.id === sel.id); for (const k of ['clips', 'texts', 'audio']) P[k] = P[k].filter(x => x.id !== sel.id); }); sel = null; insp(); }
$('#split').onclick = split; $('#del').onclick = del; $('#play').onclick = () => play(); $('#undo').onclick = undo; $('#redo').onclick = redo;
$('#zoom').oninput = e => { const c = T; zoom = +e.target.value; drawTL(); setSL(px(c) - tl.clientWidth / 2); };
addEventListener('keydown', e => { if (e.target.closest('input,textarea,select')) return; const mod = e.metaKey || e.ctrlKey;
  if (e.code === 'Space') { e.preventDefault(); play(); } else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.key.toLowerCase() === 's' && !mod) split(); else if (e.key === 'Delete' || e.key === 'Backspace') del(); else if (e.key === 'ArrowLeft') { play(false); seek(T - (e.shiftKey ? 1 : 1 / 30)); } else if (e.key === 'ArrowRight') { play(false); seek(T + (e.shiftKey ? 1 : 1 / 30)); } else if (e.key === 'Home') seek(0); else if (e.key === 'End') seek(times().total); else if (e.key === '=' || e.key === '+') { $('#zoom').value = zoom = Math.min(300, zoom * 1.25); drawTL(); } else if (e.key === '-') { $('#zoom').value = zoom = Math.max(10, zoom / 1.25); drawTL(); } else if (e.key === 'Escape') select(null); });
function setRatio(r, quiet) { P.ratio = r; $('#q').value = P.q || '1080'; $('#fps').value = String(P.fps || 30); $('#fmt').value = P.fmt || 'mp4'; document.querySelectorAll('#ratio button').forEach(b => b.classList.toggle('on', b.dataset.r === r)); fitCanvas(); }
document.querySelectorAll('#ratio button').forEach(b => b.onclick = () => commit(() => setRatio(b.dataset.r)));
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b)); document.querySelectorAll('section[data-p]').forEach(s => s.hidden = s.dataset.p !== b.dataset.t); });

// ---------- the side panel for what's selected ----------
const I = $('#insp');
function field(label, input, val) { const f = el('label', 'f'), sp = el('span'); sp.append(el('span', '', label)); if (val != null) sp.append(el('b', '', val)); f.append(sp, input); return f; }
function slider(label, min, max, step, get, set, show = v => v) { const r = el('input'); r.type = 'range'; Object.assign(r, { min, max, step, value: get() }); let before = null; const f = field(label, r, show(get()));
  r.onpointerdown = () => before = snap(); r.oninput = () => { set(+r.value); f.querySelector('b').textContent = show(+r.value); render(); }; r.onchange = () => { if (before !== null && before !== snap()) { past.push(before); future = []; } before = null; changed(true); }; return f; }
function chips(opts, v, on) { const c = el('div', 'chips'); for (const [k, name] of opts) { const b = el('button', k === v ? 'on' : '', name); b.onclick = () => on(k); c.append(b); } return c; }
function insp() {
  const it = find(sel); I.replaceChildren(); if (!it) { I.append(el('div', 'none', 'اختر عنصرًا من الخط الزمني لتعديله')); return; }
  if (sel.t === 'v') { const m = M[it.src] || {}, i = P.clips.indexOf(it);
    I.append(el('h3', '', it.kind === 'image' ? 'صورة' : 'مقطع فيديو'), el('small', 'hint', it.src.split(/[\\/]/).pop()));
    if (it.kind === 'image') I.append(slider('المدة', .5, 20, .1, () => it.dur, v => it.dur = v, v => v.toFixed(1) + ' ث'));
    else I.append(el('small', 'hint', `من ${fmt(it.in)} إلى ${fmt(it.out)} · اسحب أطراف المقطع في الخط الزمني لقصّه`), slider('الصوت', 0, 2, .05, () => it.vol ?? 1, v => it.vol = v, v => Math.round(v * 100) + '%'));
    if (it.kind === 'video') I.append(field('السرعة', chips([[.25, '0.25x'], [.5, '0.5x'], [1, '1x'], [1.5, '1.5x'], [2, '2x'], [3, '3x']], it.sp || 1, v => commit(() => it.sp = v, true))));
    I.append(field('العرض', chips([['cover', 'يملأ الشاشة'], ['blur', 'خلفية مموّهة'], ['contain', 'كامل بحواف']], it.fit, v => commit(() => it.fit = v, true))));
    if (it.kind === 'image') I.append(field('حركة الصورة', chips([[false, 'ثابتة'], [true, 'تكبير بطيء']], !!it.kb, v => commit(() => it.kb = v, true))));
    const tw = el('div', 'chips'); for (const [n, f] of [['↻ تدوير 90°', () => it.rot = ((it.rot || 0) + 90) % 360], ['⇋ قلب', () => it.flip = !it.flip], ['⧉ نسخة', () => { const b = JSON.parse(JSON.stringify(it)); b.id = nid(); P.clips.splice(P.clips.indexOf(it) + 1, 0, b); }]]) { const b = el('button', '', n); b.onclick = () => commit(f, true); tw.append(b); } I.append(field('أدوات', tw));
    I.append(slider('تكبير الإطار', 1, 3, .05, () => it.zm || 1, v => it.zm = v, v => Math.round(v * 100) + '%'));
    if ((it.zm || 1) > 1.01) { I.append(slider('تحريك أفقي', -1, 1, .02, () => it.px || 0, v => it.px = v, v => Math.round(v * 100))); I.append(slider('تحريك رأسي', -1, 1, .02, () => it.py || 0, v => it.py = v, v => Math.round(v * 100))); }
    if (it.kind === 'video') { const ex = el('div', 'chips'); for (const [k, n] of [['rev', '⇄ تشغيل بالعكس'], ['dn', 'تنقية الصوت من الضوضاء']]) { const b = el('button', 'chip' + (it[k] ? ' on' : ''), n); b.onclick = () => commit(() => it[k] = !it[k]); ex.append(b); } I.append(field('صوت وحركة', ex)); if (it.rev) I.append(el('p', 'hint', 'العكس يظهر في الفيديو بعد التصدير.')); }
    I.append(field('فلتر', chips(Object.entries(FILTERS).map(([k, [n]]) => [k, n]), it.fp || 'none', v => commit(() => { it.fp = v; it.f = { ...FILTERS[v][1] }; }, true))));
    I.append(slider('الإضاءة', .5, 1.6, .01, () => it.f?.b ?? 1, v => (it.f ||= {}).b = v, v => Math.round(v * 100) + '%'), slider('التباين', .5, 1.8, .01, () => it.f?.c ?? 1, v => (it.f ||= {}).c = v, v => Math.round(v * 100) + '%'), slider('تشبّع الألوان', 0, 2, .01, () => it.f?.s ?? 1, v => (it.f ||= {}).s = v, v => Math.round(v * 100) + '%'));
    if (i < P.clips.length - 1) { I.append(field('الانتقال إلى المقطع التالي', chips(Object.entries(TRANS), it.tr?.t || 'none', v => commit(() => it.tr = { t: v, d: it.tr?.d || .5 }, true)))); if (it.tr?.t && it.tr.t !== 'none') I.append(slider('مدة الانتقال', .2, 2, .1, () => it.tr.d, v => it.tr.d = v, v => v.toFixed(1) + ' ث')); }
    const all = el('button', 'btn', 'طبّق الفلتر والانتقال على كل المقاطع'); all.onclick = () => commit(() => P.clips.forEach(c => { if (c === it) return; c.fp = it.fp; c.f = { ...it.f }; c.tr = { ...it.tr }; }), true); I.append(all);
  } else if (sel.t === 't') {
    const ta = el('textarea'); ta.value = it.text; ta.dir = 'auto'; let before = null; ta.onfocus = () => before = snap(); ta.oninput = () => { it.text = ta.value; render(); drawTL(); }; ta.onblur = () => { if (before && before !== snap()) { past.push(before); future = []; changed(true); } before = null; };
    I.append(el('h3', '', it.cap ? 'ترجمة' : 'نص'), field('الكلام', ta), slider('الحجم', .015, .2, .001, () => it.size, v => it.size = v, v => Math.round(v * 1000)));
    const sw = el('div', 'sw'), col = el('input'); col.type = 'color'; col.value = it.color || '#ffffff'; col.oninput = () => { it.color = col.value; render(); }; col.onchange = () => changed(true);
    for (const c of ['#ffffff', '#111111', '#facc15', '#ef4444', '#22c55e', '#7c3aed']) { const b = el('button', 'btn sm', ' '); b.style.background = c; b.style.width = '30px'; b.onclick = () => commit(() => it.color = c, true); sw.append(b); } sw.append(col); I.append(field('اللون', sw));
    I.append(field('الخط', chips([[500, 'عادي'], [700, 'عريض'], [900, 'ثقيل']], it.weight, v => commit(() => it.weight = v, true))));
    I.append(field('الشكل', chips([['none', 'بدون'], ['box', 'خلفية'], ['shadow', 'ظل'], ['stroke', 'حدود']], it.bg === 'box' ? 'box' : it.stroke ? 'stroke' : it.shadow ? 'shadow' : 'none', v => commit(() => { it.bg = v === 'box' ? 'box' : 'none'; it.shadow = v === 'shadow'; it.stroke = v === 'stroke'; }, true))));
    if (it.bg === 'box') { const bc = el('input'); bc.type = 'color'; bc.value = it.bgc || '#000000'; bc.oninput = () => { it.bgc = bc.value; render(); }; bc.onchange = () => changed(true); I.append(field('لون الخلفية', bc)); }
    I.append(field('المكان', chips([[.15, 'فوق'], [.5, 'النص'], [.82, 'تحت']], null, v => commit(() => { it.y = v; it.x = .5; }, true))));
    I.append(field('الحركة', chips([['none', 'بدون'], ['pop', 'ظهور بارز'], ['shake', 'هزة'], ['zoom', 'تكبير'], ['slide', 'انزلاق'], ['words', 'كلمة بكلمة']], it.anim || 'none', v => commit(() => it.anim = v, true))));
    I.append(field('تلوين الكلمة المنطوقة', chips([[null, 'بدون'], ['color', 'لون'], ['fill', 'يتلوّن'], ['box', 'خلفية'], ['under', 'خط تحت'], ['one', 'كلمة منفردة']], it.hl || null, v => commit(() => { it.hl = v; if (v && !it.hlc) it.hlc = v === 'box' ? '#7c3aed' : '#facc15'; }, true))));
    if (it.hl && it.hl !== 'one') { const hc = el('input'); hc.type = 'color'; hc.value = it.hlc || '#facc15'; hc.oninput = () => { it.hlc = hc.value; render(); }; hc.onchange = () => changed(true); I.append(field('لون الكلمة', hc)); }
    I.append(slider('الظهور التدريجي', 0, 1.5, .1, () => it.fi || 0, v => it.fi = v, v => v.toFixed(1) + ' ث'), slider('الاختفاء التدريجي', 0, 1.5, .1, () => it.fo || 0, v => it.fo = v, v => v.toFixed(1) + ' ث'));
    if (it.cap) { const b = el('button', 'btn', 'طبّق هذا الشكل على كل الترجمة'); b.onclick = () => commit(() => P.texts.forEach(t => { if (t.cap && t !== it) Object.assign(t, { size: it.size, color: it.color, weight: it.weight, bg: it.bg, bgc: it.bgc, shadow: it.shadow, stroke: it.stroke, x: it.x, y: it.y }); }), true); I.append(b); }
  } else {
    I.append(el('h3', '', 'صوت'), el('small', 'hint', it.src.split(/[\\/]/).pop()), slider('مستوى الصوت', 0, 2, .05, () => it.vol, v => it.vol = v, v => Math.round(v * 100) + '%'), slider('يرتفع تدريجيًا', 0, 5, .1, () => it.fi, v => it.fi = v, v => v.toFixed(1) + ' ث'), slider('ينخفض تدريجيًا', 0, 5, .1, () => it.fo, v => it.fo = v, v => v.toFixed(1) + ' ث'));
    const b = el('button', 'btn', 'اجعله بطول الفيديو'); b.onclick = () => commit(() => { const tot = times().total; it.start = 0; it.out = Math.min(M[it.src]?.dur ?? it.out, it.in + tot); }); I.append(b);
  }
  const d = el('button', 'btn', 'حذف'); d.onclick = del; I.append(d);
}

// ---------- captions from the speech ----------
const lines42 = (t, n = 42) => { const w = t.split(/\s+/), l = ['']; for (const x of w) { if (l.at(-1) && (l.at(-1) + ' ' + x).length > n) l.push(x); else l[l.length - 1] = (l.at(-1) ? l.at(-1) + ' ' : '') + x; } return l; };
$('#capgo').onclick = async () => { if (!P.clips.length) return status('أضف فيديو أولًا', true); play(false); busy('جارٍ كتابة الترجمة…', 'قد تستغرق المرة الأولى وقتًا أطول'); const r = await api.mt('captions', proj()); busy(null);
  if (r.error) { $('#capmsg').textContent = r.error; return; } if (!r.segs.length) { $('#capmsg').textContent = 'لم أجد كلامًا في الفيديو'; return; }
  applyCaps(r.segs); };
function applyCaps(segs) { const r = { segs };
  const style = { ...CAPS[P.capStyle || 'karaoke'][1], x: .5, y: P.ratio === '16:9' ? .84 : .72 };
  commit(() => { P.texts = P.texts.filter(t => !t.cap); for (const s of r.segs) { const one = style.hl === 'one', l = lines42(s.text, one ? 18 : P.ratio === '9:16' ? 28 : 42), parts = []; for (let i = 0; i < l.length; i += one ? 1 : 2) parts.push(l.slice(i, i + (one ? 1 : 2)).join('\n'));
    const sw = s.words || [], flat = s.text.split(/\s+/).filter(Boolean), exact = sw.length === flat.length; let wi = 0; const tl = parts.reduce((a, p) => a + p.length, 0) || 1; let t = s.t0 / 1000;
    for (const p of parts) { const n = p.split(/\s+/).filter(Boolean).length; let st = t, d = (s.t1 - s.t0) / 1000 * p.length / tl, words; if (exact) { const ws = sw.slice(wi, wi + n); st = ws[0].t0 / 1000; const en = (sw[wi + n]?.t0 ?? s.t1) / 1000; d = Math.max(.3, en - st); words = ws.map(w => ({ w: w.w, s: w.t0 / 1000, e: w.t1 / 1000 })); wi += n; }
      P.texts.push({ id: nid(), cap: true, text: p, words, start: st, dur: Math.max(.3, d), fi: 0, fo: 0, ...style }); t = st + d; } } });
  $('#capmsg').textContent = `تمت كتابة ${P.texts.filter(t => t.cap).length} جملة. اضغط على أي منها في الخط الزمني لتصحيحها أو تغيير شكلها.`; }
// caption designs: picking one restyles the captions already made
function capStyles() { const g = $('#capsty'); g.replaceChildren(); for (const [k, [name, st]] of Object.entries(CAPS)) { const b = el('button', (P.capStyle || 'karaoke') === k ? 'on' : ''), c = el('canvas'); c.width = 300; c.height = 120; const x = c.getContext('2d');
    x.fillStyle = '#2a2f3a'; x.fillRect(0, 0, 300, 120); const t = { ...st, text: 'هذا الكلام', x: .5, y: .5, start: 0, dur: 1, size: Math.min(.48, st.size * 8.5) }; drawText(t, x, 300, 120, { k: 1, dx: 0, dy: 0, a: 1, upto: 1e9, act: 1 });
    b.title = name; b.append(c, el('small', '', name));
    b.onclick = () => { commit(() => { P.capStyle = k; for (const t of P.texts) if (t.cap) { for (const x of SKEYS) delete t[x]; Object.assign(t, st); } }, true); capStyles(); }; g.append(b); } }
api.on('mtcap', m => { $('#bnote').textContent = m.note || ''; if (m.p != null) $('#bbar').style.width = Math.round(m.p * 100) + '%'; });

// ---------- export ----------
function proj() { const [W0, H0] = SIZES[P.ratio], q = { '720': 2 / 3, '1080': 1, '4k': 2 }[P.q || '1080'], W = Math.round(W0 * q / 2) * 2, H = Math.round(H0 * q / 2) * 2; return { fmt: P.fmt || 'mp4', W, H, fps: P.fps || 30, clips: P.clips.map(c => ({ src: c.src, kind: c.kind, in: c.in, out: c.out, dur: c.dur, fit: c.fit, vol: c.vol ?? 1, f: c.f || {}, tr: c.tr, sp: c.sp || 1, rot: c.rot || 0, flip: !!c.flip, kb: !!c.kb, zm: c.zm || 1, px: c.px || 0, py: c.py || 0, rev: !!c.rev, dn: !!c.dn })), audio: P.audio.map(a => ({ src: a.src, start: a.start, in: a.in, out: a.out, vol: a.vol, fi: a.fi, fo: a.fo })), layers: [] }; }
// a text becomes a few still pictures: one per change (a word lighting up, a step of a pop, a step of a fade)
function moments(t, tot) {
  const end = Math.min(tot, t.start + t.dur), cuts = new Set([t.start, end]), step = 1 / 15, add = (a, b) => { for (let x = a; x < b; x += step) cuts.add(Math.min(end, Math.max(t.start, x))); };
  if (t.fi) add(t.start, t.start + t.fi); if (t.fo) add(end - t.fo, end);
  if (t.anim === 'pop') add(t.start, t.start + .25); if (t.anim === 'shake') add(t.start, t.start + .7); if (t.anim === 'slide') add(t.start, t.start + .35); if (t.anim === 'zoom') add(t.start, end);
  if (t.anim === 'words' || t.hl) for (const w of wordsOf(t).w) { if (w.s > t.start && w.s < end) cuts.add(w.s); if (t.hl === 'one') add(w.s, Math.min(end, w.s + .25)); }
  const c = [...cuts].sort((a, b) => a - b), out = [];
  for (let i = 0; i < c.length - 1; i++) { const d = c[i + 1] - c[i]; if (d < 1e-3) continue; const st = stateAt(t, c[i] + d / 2), k = JSON.stringify(st); if (out.length && out.at(-1).k === k) out.at(-1).dur += d; else out.push({ start: c[i], dur: d, st, k }); }
  return out; }
async function framePng(t, st, W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; drawText(t, c.getContext('2d'), W, H, st); return await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer(); }
async function layers(W, H, tot, tell) {
  const all = P.texts.filter(t => t.start < tot).flatMap(t => moments(t, tot).map(m => ({ t, ...m }))).sort((a, b) => a.start - b.start), lanes = [], list = [], cache = new Map(); let n = 0;
  for (const m of all) { if (m.st.a <= .001) continue; const key = m.t.id + m.k; let idx = cache.get(key); if (idx == null) { idx = list.length; list.push(await framePng(m.t, m.st, W, H)); cache.set(key, idx); } if (++n % 10 === 0) tell(n / all.length);
    let L = lanes.find(l => l.end <= m.start + 1e-4); if (!L) lanes.push(L = { end: 0, items: [] }); L.items.push({ start: m.start, dur: m.dur, png: idx }); L.end = m.start + m.dur; }
  const b = document.createElement('canvas'); b.width = W; b.height = H; const blank = await (await new Promise(ok => b.toBlob(ok, 'image/png'))).arrayBuffer();
  return { layers: lanes.map(l => l.items), pngs: { list, blank } }; }
let jobId = null, lastOut = null;
$('#q').onchange = e => commit(() => P.q = e.target.value, true); $('#fps').onchange = e => commit(() => P.fps = +e.target.value, true); $('#fmt').onchange = e => commit(() => P.fmt = e.target.value, true);
$('#new').onclick = () => busy('مشروع جديد؟', 'سيُمسح الخط الزمني الحالي (لن تُحذف الملفات نفسها).', [['ابدأ من جديد', () => { commit(() => { P.clips = []; P.texts = []; P.audio = []; }); sel = null; busy(null); seek(0); }], ['إلغاء', () => busy(null)]]);
$('#help').onclick = () => { const W = window.api?.win, T = window.T || (x => x), k = t => W ? t.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+') : t; /* Windows uses Ctrl where the Mac uses ⌘ */ busy(T('اختصارات'), k(T('Space تشغيل وإيقاف · S تقسيم عند المؤشر · Delete حذف · ⌘Z تراجع · ⇧⌘Z إعادة · ← → إطار بإطار (مع Shift ثانية) · + − تكبير الخط الزمني · Esc إلغاء التحديد. اسحب أطراف أي مقطع لقصّه، واسحبه من منتصفه لتغيير ترتيبه.')), [['حسنًا', () => busy(null)]]); };
for (const e of ['🔥', '😂', '😍', '👀', '💯', '✅', '❌', '⭐', '❤️', '👇', '👉', '🎉', '💸', '⚠️', '🤯', '🙏', '📌', '🚀']) { const b = el('button', '', e); b.onclick = () => { const t = { id: nid(), text: e, start: T, dur: 2, x: .5, y: .4, size: .1, weight: 400, color: '#ffffff', bg: 'none', anim: 'pop', fi: 0, fo: .2 }; commit(() => P.texts.push(t)); select({ t: 't', id: t.id }); }; $('#stick').append(b); }
$('#export').onclick = async () => { if (!P.clips.length) return status('أضف فيديو أو صورة إلى الخط الزمني أولًا', true); play(false); const p = proj(), tot = times().total; busy('جارٍ تجهيز الكتابة…');
  const r = await layers(p.W, p.H, tot, k => $('#bnote').textContent = Math.round(k * 100) + '%'); p.layers = r.layers;
  jobId = await api.mt('export', p, r.pngs); if (!jobId) return busy(null); busy('جارٍ تصدير الفيديو…', '0%'); };
api.on('mtjob', j => { if (j.id !== jobId) return; if (j.state === 'run' || j.state === 'wait') { $('#bnote').textContent = (j.p != null ? Math.floor(j.p * 100) + '%' : 'يبدأ…'); $('#bbar').style.width = Math.round((j.p || 0) * 100) + '%'; }
  else if (j.state === 'done') { lastOut = j.out; busy('الفيديو جاهز 🎉', j.name, [['فتح المكان', () => api.mt('reveal', lastOut)], ['حسنًا', () => busy(null)]]); $('#bbar').style.width = '100%'; }
  else { busy('تعذّر التصدير', j.msg || '', [['حسنًا', () => busy(null)]]); } });
function busy(title, note, acts) { $('#busy').hidden = !title; if (!title) return; $('#btitle').textContent = title; $('#bnote').textContent = note || ''; $('#bbar').style.width = '0'; $('#bring').hidden = !!acts; $('#bacts').replaceChildren(...(acts || []).map(([n, f], i) => { const b = el('button', 'btn' + (i ? '' : ' pri'), n); b.onclick = f; return b; })); }
let stT; function status(t, bad) { $('#status').textContent = t; $('#status').style.color = bad ? 'var(--err)' : ''; clearTimeout(stT); stT = setTimeout(() => $('#status').textContent = '', 5000); }

// ---------- start ----------
new ResizeObserver(fitCanvas).observe($('#stage'));
(async () => { const r = await api.mt('init'); capStyles();
  if (r.files.length) { setRatio(P.ratio, true); await addFiles(r.files); }
  else if (r.last?.clips) { P = r.last; for (const x of [...P.clips, ...P.audio]) await media(x.src).then(() => binAdd(x.src)); const ok = x => !M[x.src]?.error; P.clips = P.clips.filter(ok); P.audio = P.audio.filter(ok); setRatio(P.ratio, true); }
  else setRatio(P.ratio, true);
  capStyles(); changed(true); past = []; $('#undo').disabled = true; $('#redo').disabled = true; seek(0); })();

// open with the timeline at its start (0 s), not at its far end
{ const d0 = drawTL; let first = true; drawTL = function (...a) { const r = d0.apply(this, a); if (first && SLmax() > 0) { first = false; setSL(0); } return r; }; }
