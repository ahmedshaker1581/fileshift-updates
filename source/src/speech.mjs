// Speech to text, on this computer (whisper.cpp). The model is downloaded once, the first time it's needed.
import fs from 'fs'; import path from 'path'; import os from 'os'; import crypto from 'crypto'; import { spawn, fork } from 'child_process'; import zlib from 'zlib'; import * as JOBS from './jobctx.mjs'; import { createRequire } from 'module'; const require = createRequire(import.meta.url);
// 'turbo': fast and good. 'best': the full large model, slower and more accurate, specially with dialect
export const MODELS = { turbo: 'ggml-large-v3-turbo-q8_0.bin', best: 'ggml-large-v3-q5_0.bin', fast: 'ggml-small-q8_0.bin' }; // fast: for weak computers, several times quicker, a little less accurate
const URL = k => 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + MODELS[k];
const DIR = () => process.env.FS_MODELS || path.join(os.homedir(), '.fileshift-models');
const kindOf = k => MODELS[k] ? k : 'turbo';
// a model can also come inside the installer (FS_MODELS2): a downloaded one is used first
export const modelPath = k => { const f = path.join(DIR(), MODELS[kindOf(k)]), b = process.env.FS_MODELS2 && path.join(process.env.FS_MODELS2, MODELS[kindOf(k)]); return !fs.existsSync(f) && b && fs.existsSync(b) ? b : f; };
export const haveModel = k => fs.existsSync(modelPath(k));

// ---------- the model: downloaded once, checked against the checksum the site publishes ----------
const getting = {};
export function getModel(k, progress = () => {}) {
  k = kindOf(k); if (haveModel(k)) return Promise.resolve(modelPath(k));
  const g = getting[k]; if (g) { g.listeners.push(progress); return g.p; }
  const ls = [progress], tell = (p, n) => ls.forEach(f => { try { f(p, n); } catch {} });
  getting[k] = { listeners: ls, p: download(k, tell).finally(() => { delete getting[k]; }) };
  return getting[k].p;
}
const download = (k, tell) => fetchTo(URL(k), modelPath(k), tell);
async function fetchTo(url, dest, tell) {
  fs.mkdirSync(DIR(), { recursive: true }); const part = dest + '.part';
  let have = 0; try { have = fs.statSync(part).size; } catch {}
  let r;
  for (let i = 0; ; i++) {
    try { r = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'follow' }); if (r.status === 416) { have = 0; fs.rmSync(part, { force: true }); continue; } if (!r.ok) throw new Error('HTTP ' + r.status); break; }
    catch (e) { if (i >= 2) throw new Error('تعذّر تحميل نموذج تحويل الصوت، تأكد من الاتصال بالإنترنت وحاول مرة أخرى'); await new Promise(ok => setTimeout(ok, 2000)); }
  }
  if (r.status !== 206) have = 0;
  const total = have + +(r.headers.get('content-length') || 0), sha = (r.headers.get('x-linked-etag') || '').replace(/"/g, '');
  const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' }); let got = have, last = 0;
  try {
    for await (const c of r.body) { if (!out.write(c)) await new Promise(ok => out.once('drain', ok)); got += c.length; const n = Date.now(); if (n - last > 300 && total) { last = n; tell(got / total, `جارٍ تحميل نموذج تحويل الصوت للمرة الأولى ${Math.floor(got / total * 100)}% (${Math.round(got / 1e6)} من ${Math.round(total / 1e6)} ميجابايت)`); } }
  } finally { await new Promise(ok => out.end(ok)); }
  if (total && got !== total) throw new Error('توقف التحميل في المنتصف، حاول مرة أخرى وسيكمل من حيث توقف');
  tell(1, 'جارٍ التحقق من النموذج');
  if (/^[0-9a-f]{64}$/.test(sha)) { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(part)) h.update(c); if (h.digest('hex') !== sha) { fs.rmSync(part, { force: true }); throw new Error('النموذج المحمَّل تالف، حاول مرة أخرى'); } }
  fs.renameSync(part, dest); return dest;
}

// ---------- the engine: loaded once, let go after 10 idle minutes ----------
let ctx = null, ctxKind = null, ctxDev = null, idle, lock = Promise.resolve(), cur = null;
// stops the pass that is running now
export function cancel() { try { cur?.stop()?.catch?.(() => {}); } catch {} }
// stop the speech work of one conversion job, if it is the one running now (a job still waiting for its turn sees it was stopped and doesn't start)
export function cancelFor(id) { if (cur?.owner === id) cancel(); }
const track = j => { cur = j; j.owner = JOBS?.current()?.id; j.promise.finally(() => { if (cur === j) cur = null; }).catch(() => {}); return j.promise; };
const WIN = process.platform === 'win32';
const gpuTry = () => path.join(DIR(), 'gpu-try2'); const gpuFa = () => path.join(DIR(), 'gpu-fa'); // the graphics card works only with flash attention on this computer // (1.9.23's first try was spoiled by the model path below, so it starts again)
// whisper's Windows build cannot open a file whose path has Arabic (or any non-English) letters, like the data folder «محول الملفات»:
// it gets a hard link to the same model in an English-only folder (no extra disk space), or else Windows' short 8.3 name
export function asciiPath(f) {
  if (process.platform !== 'win32' || !/[^\x00-\x7f]/.test(f)) return f;
  try { const dst = path.join(process.env.ProgramData || 'C:\\ProgramData', 'FileShift', 'models', path.basename(f));
    if (!/[^\x00-\x7f]/.test(dst)) { let ok = false; try { ok = fs.statSync(dst).size === fs.statSync(f).size && fs.statSync(dst).ino === fs.statSync(f).ino; } catch {}
      if (!ok) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.rmSync(dst, { force: true }); fs.linkSync(f, dst); } return dst; } } catch (e) { console.error('model link', e.message); }
  try { const r = require('child_process').execFileSync('cmd', ['/d', '/c', `for %I in ("${f}") do @echo %~sI`], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/).pop(); if (r && !/[^\x00-\x7f]/.test(r) && fs.existsSync(r)) return r; } catch (e) { console.error('model short name', e.message); }
  return f;
}
async function context(k) {
  clearTimeout(idle);
  let dev = 'auto'; try { dev = fs.readFileSync(path.join(DIR(), 'speech-device'), 'utf8').trim() || 'auto'; } catch {} // the user's choice in the settings: auto / gpu (graphics card) / cpu (processor)
  if (ctx && ctxKind === k && ctxDev === dev) return ctx;
  if (ctx) { await ctx.release().catch(() => {}); ctx = null; } ctxKind = k; ctxDev = dev; const modelPath = () => path.join(DIR(), MODELS[k]);
  const { initWhisper } = await import('@fugood/whisper.node');
  // Windows: the graphics card (Vulkan) is much faster; if it ever crashed the engine, stay on the processor
  // Windows: try the graphics card (Vulkan) once. Some drivers hang instead of failing, so the first use is a 1-second test with a time limit:
  // if it hangs, the engine quits (FileShift starts it again) and the gpu-try mark left behind keeps this computer on the processor from then on
  if (process.platform === 'win32' && dev !== 'cpu' && (dev === 'gpu' || !fs.existsSync(gpuTry()) && !fs.existsSync(gpuTry() + '-no'))) {
    try { fs.writeFileSync(gpuTry(), ''); const fa = fs.existsSync(gpuFa()); const g = await initWhisper({ filePath: asciiPath(modelPath()), useGpu: true, useFlashAttn: fa }, 'vulkan'); g.fa = fa;
      const t = setTimeout(() => { console.error('speech: graphics card did not answer, using the processor from now on'); try { fs.renameSync(gpuTry(), gpuTry() + '-no'); } catch {} process.exit(3); }, 25e3);
      const T = Date.now(); await g.transcribeData(new Int16Array(16000).buffer, { language: 'en', maxThreads: 2, audioCtx: 'auto' }); clearTimeout(t);
      if (/no GPU|gpu = 0/i.test(String(g.info || ''))) throw new Error('no gpu');
      g.gpu = true; fs.rmSync(gpuTry(), { force: true }); console.error('speech: graphics card in use, test took', Date.now() - T, 'ms'); ctx = g; return ctx;
    } catch (e) { console.error('speech: graphics card not usable', e?.message || e); try { fs.renameSync(gpuTry(), gpuTry() + '-no'); } catch {} ctx = null; }
  }
  if (process.platform === 'win32' && dev !== 'gpu' && fs.existsSync(gpuTry())) { try { fs.renameSync(gpuTry(), gpuTry() + '-no'); } catch {} } // a test that never finished (the engine was stopped): stay on the processor
  ctx = await initWhisper({ filePath: asciiPath(modelPath()), useGpu: process.platform === 'darwin' && dev !== 'cpu' }, 'default'); console.error('speech: on the processor' + (dev === 'cpu' ? ' (chosen in the settings)' : '')); return ctx;
}
function rest() { clearTimeout(idle); idle = setTimeout(() => { const c = ctx; ctx = null; c?.release().catch(() => {}); }, 10 * 60e3); idle.unref?.(); }

// audio of any file -> 16 kHz mono 16-bit samples
export function pcm(ffmpeg, src) {
  return new Promise((ok, no) => {
    const p = spawn(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { windowsHide: true });
    const b = [], err = []; p.stdout.on('data', d => b.push(d)); p.stderr.on('data', d => err.push(d)); p.on('error', no);
    p.on('close', c => { const d = Buffer.concat(b); if (d.length < 3200) return no(new Error(c ? 'تعذّرت قراءة الصوت من هذا الملف' : 'لا يحتوي الملف على صوت')); ok(d); });
  });
}
// a sample of how people talk, so the words come out in the same spelling and with punctuation
const PROMPT = 'أهلًا، إزيك؟ أنا كنت عايز أقولك حاجة مهمة: النهارده هنتكلم عن الموضوع ده بالتفصيل. تمام، يلا بينا.';
// tokens -> words with their own times (a word starts where a token begins with a space)
function words(tok) { const out = []; for (const t of tok || []) { const x = t.text || ''; if (!x.trim() || /^\s*(\[_|<\|)/.test(x) || t.t0 < 0) continue; if (!out.length || /^\s/.test(x)) out.push({ w: x.trim(), t0: t.t0, t1: t.t1 }); else { const w = out.at(-1); w.w += x; w.t1 = t.t1; } } return out.filter(w => w.w); }
const NOISE = /نانسي قنقر|اشتركوا? في القناة|subscribe to (my|the) channel|amara\.org/i;
const loud = d => { const S = new Int16Array(d.buffer, d.byteOffset, Math.floor((d.byteLength ?? d.length) / 2)); let n = 0; for (let i = 0; i < S.length; i += 16) if (Math.abs(S[i]) > 1500) n++; return n > S.length / 16 * .02; }; // over 2% of the samples are clearly not silence
const padTo = (d, s) => { const b = Buffer.alloc(Math.ceil(16000 * 2 * s)); Buffer.from(d.buffer ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d).copy(b); return b; };
export async function transcribe(data, { lang = 'ar', model = 'turbo', progress = () => {} } = {}) {
  model = kindOf(model);
  const run = lock.then(async () => { if (JOBS.stopped()) throw new Error('تم الإلغاء'); // stopped while waiting for its turn
    const len = data.byteLength ?? data.length; if (len < 16000 * 2 * .3) { console.error('speech: no sound recorded', len); return []; }
    if (len < 16000 * 2 * 1.5) data = padTo(data, 1.5);
    const T0 = Date.now(); console.error('speech start', model, lang, 'file', (data.byteLength ?? data.length) / 32000 | 0, 's');
    await getModel(model, progress); progress(0, 'جارٍ تجهيز محرك الكلام');
    let c = await context(model); console.error('speech ready', Date.now() - T0, 'ms'); const th = (WIN ? Math.max(2, Math.min(8, os.cpus().length - 1)) : Math.min(8, Math.max(2, os.cpus().length - 1)));
    // the language spoken. An unsure guess is taken as `or`: dialects are often mistaken for Persian, Urdu, Hebrew or even Japanese
    const heardAs = async (part, or = 'ar') => { try { const n = Math.min(part.byteLength ?? part.length, 28 * 16000 * 2), g = await track(c.transcribeData(part.subarray ? part.subarray(0, n - n % 2) : part.slice(0, n - n % 2), { language: 'auto', maxThreads: th, beamSize: 1, bestOf: 1, temperature: 0, maxTokens: 4, singleSegment: true }));
        const p = g.languageProb ?? 1, l = g.language, near = ['fa', 'ur', 'ps', 'sd', 'he', 'mt', 'so', 'am', 'ha', 'ja', 'la', 'nn', 'cy'].includes(l); const as = l && (l === 'ar' || p >= (near ? .85 : .6)) ? l : or; console.error('language heard', l, Math.round(p * 100) + '%', as !== l ? '- taken as ' + as : ''); return as; } catch (e) { if (JOBS.stopped() || /cancel|abort/i.test(e.message)) throw e; console.error('detect auto', e.message); return or; } };
    const pick = part => heardAs(part);
    const full = async (...a) => (await fullR(...a)).segments;
    const fullR = async (part, lang, p0 = 0, p1 = 1) => (await track(c.transcribeData(part, { language: lang, maxThreads: th, beamSize: WIN && !c.gpu ? 1 : 5, bestOf: WIN && !c.gpu ? 1 : 5, tokenTimestamps: true, includeTokens: true, temperature: 0, temperatureInc: .2, prompt: lang === 'ar' ? PROMPT : undefined, onProgress: p => progress(Math.min(.99, p0 + (p1 - p0) * p / 100), `جارٍ كتابة الكلام ${Math.floor((p0 + (p1 - p0) * p / 100) * 100)}%`) })));
    let segs = []; const lang0 = lang; for (let round = 0; ; round++) { lang = lang0; segs = [];
    { if (lang === 'auto') { progress(0, 'جارٍ التعرف على اللغة'); const n = Math.min(data.byteLength ?? data.length, 20 * 16000 * 2); lang = await pick(data.subarray ? data.subarray(0, n - n % 2) : data.slice(0, n - n % 2)); } segs = await full(data, lang); }
    // some graphics cards (Vulkan) run without an error but give back no words at all: try once more with flash attention, then the processor, and remember what worked
    if (true) break; /* 1.9.26: no retry. The card works (a 14 s clip in 7 s on the test PC); an empty result was a file with music and no talking, and the retry would have
       wrongly turned the card off for good after such a file. The loop is kept so it can come back with a real check later */
    if (!c.gpu || segs.some(x => x.text.trim()) || !loud(data) || round > 1) break;
    console.error('speech: graphics card gave no words', c.fa ? '(flash attention)' : '', '- trying', c.fa ? 'the processor' : 'flash attention');
    try { if (!c.fa) fs.writeFileSync(gpuFa(), ''); else { fs.rmSync(gpuFa(), { force: true }); fs.writeFileSync(gpuTry() + '-no', ''); } } catch {}
    await c.release().catch(() => {}); ctx = null; ctxKind = null; c = await context(model); progress(0, 'جارٍ المحاولة مرة أخرى'); }
    if (c.gpu) fs.rmSync(gpuTry(), { force: true }); console.error('speech done', Date.now() - T0, 'ms', segs.length, 'parts');
    let prev = ''; // drops the noise whisper is known to invent on silence, and a line repeated in a loop
    return segs.map(s => ({ text: s.text.trim(), t0: s.t0, t1: s.t1, q: s.noSpeechProb, words: words(s.tokens) })).filter(s => { if (!s.text || NOISE.test(s.text) || s.q > .85 || /^[\s.…\-–♪*()[\]]+$/.test(s.text) || s.text === prev) return false; prev = s.text; return true; });
  }).finally(rest);
  lock = run.catch(() => {}); return run;
}

// ---------- what gets written ----------
const isAr = t => (t.match(/[\u0600-\u06FF]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length;
export function paragraphs(segs) {
  const out = []; let cur = '', prev = null;
  for (const s of segs) { const brk = prev && (s.t0 - prev.t1 > 1500 || cur.length > 600 && /[.!?؟،]$/.test(prev.text)); if (brk && cur) { out.push(cur); cur = ''; } cur += (cur ? ' ' : '') + s.text; prev = s; }
  if (cur) out.push(cur); return out;
}
export const toTxt = segs => Buffer.from(paragraphs(segs).join('\n\n') + '\n', 'utf8');
export async function toDocx(segs) {
  const D = await import('docx');
  const children = paragraphs(segs).map(t => { const ar = isAr(t); return new D.Paragraph({ bidirectional: ar, alignment: ar ? D.AlignmentType.RIGHT : D.AlignmentType.LEFT, spacing: { after: 160, line: 320 }, children: [new D.TextRun({ text: t, rightToLeft: ar, font: 'Arial', size: 26, language: { value: 'en-US', bidirectional: 'ar-SA' } })] }); });
  const doc = new D.Document({ sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children: children.length ? children : [new D.Paragraph('')] }] });
  return Buffer.from(await D.Packer.toBuffer(doc));
}
const ts = ms => { ms = Math.max(0, Math.round(ms)); const h = Math.floor(ms / 3600e3), m = Math.floor(ms / 60e3) % 60, s = Math.floor(ms / 1e3) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
// subtitles: at most two lines of about 42 letters on screen at a time; long sentences are shared out over their time by length
function lines(t, n = 42) { const w = t.split(/\s+/), l = ['']; for (const x of w) { if (l.at(-1) && (l.at(-1) + ' ' + x).length > n) l.push(x); else l[l.length - 1] = (l.at(-1) ? l.at(-1) + ' ' : '') + x; } return l; }
export function toSrt(segs) {
  const cues = [];
  for (const s of segs) { const l = lines(s.text); const parts = []; for (let i = 0; i < l.length; i += 2) parts.push(l.slice(i, i + 2)); const len = parts.reduce((a, p) => a + p.join(' ').length, 0) || 1; let t = s.t0;
    for (const p of parts) { const d = (s.t1 - s.t0) * p.join(' ').length / len; cues.push([t, t + d, p.join('\n')]); t += d; } }
  return Buffer.from(cues.map((c, i) => `${i + 1}\n${ts(c[0])} --> ${ts(c[1])}\n${c[2]}\n`).join('\n'), 'utf8');
}

// live: a few seconds of sound, written in the language it was spoken in; what came before is given as context
export async function live(data, { model = 'turbo', prompt = '', lang = '', part = false, fix = false } = {}) {
  model = kindOf(model);
  const run = lock.then(async () => {
    if ((data.byteLength ?? data.length) < 16000 * 2 * 1.5) data = padTo(data, 1.5);
    const T0 = Date.now(); await getModel(model, () => {}); const c = await context(model); console.error('live pass start', Date.now() - T0, 'ms'); const th = (WIN ? Math.max(2, Math.min(8, os.cpus().length - 1)) : Math.min(8, Math.max(2, os.cpus().length - 1)));
    // a short or noisy bit can set the model going round in circles for seconds while everything after it waits: no second tries, and no more words than can be said in that time
    const sec = (data.byteLength ?? data.length) / 32000, hear = l => track(c.transcribeData(data, { audioCtx: 'auto', language: l, maxThreads: th, beamSize: WIN || part ? 1 : 2, bestOf: 1, temperature: 0, temperatureInc: 0, singleSegment: true, maxTokens: Math.round(16 + sec * 11), prompt: prompt || undefined }));
    const set = lang && (part || fix); /* fix: the user picked the language */ let r = await hear(set ? lang : 'auto'), l = set ? lang : r.language || lang || 'en'; if (c.gpu) fs.rmSync(gpuTry(), { force: true });
    if (!part && lang && l !== lang && (r.languageProb ?? 1) < .8) { console.error('live language', l, Math.round((r.languageProb ?? 1) * 100) + '%', '- stays', lang); r = await hear(lang); l = lang; } // one unclear bit does not change the language
    const raw = r.segments.filter(x => x.text.trim() && !NOISE.test(x.text) && (x.noSpeechProb ?? 0) < .7 && !/^[\s.…\-–♪*()[\]]+$/.test(x.text)).map(x => x.text.trim()).join(' ').replace(/[\[(][^\])]{0,30}[\])]/g, ' ').replace(/\s+/g, ' ').trim();
    let text = raw.replace(/((?:\S+ ){0,9}\S+)(?: \1){2,}(?: \S+){0,9}$/, '$1'); if (text.length < raw.length * .4 && part) text = ''; // said over and over: the model, not the speaker
    console.error('live pass done', Date.now() - T0, 'ms', part ? 'part' : 'full', sec.toFixed(1) + 's', l, text.length, text !== raw ? 'loop cut' : ''); return { text, lang: l };
  }).finally(rest);
  lock = run.catch(() => {}); return run;
}
// ---------- the better text translation model (Hy-MT2 1.8B by Tencent, Apache 2.0): optional, 1.1 GB, downloaded from the requirements page. Languages it does not know stay with NLLB (ui/translate.html) ----------
const HY = 'Hy-MT2-1.8B-Q4_K_M.gguf', HY_URL = 'https://huggingface.co/tencent/Hy-MT2-1.8B-GGUF/resolve/main/' + HY, LV = '1.8.0';
// the program part that runs it, from the npm registry: exactly these files, checked before use
const LIBS = { 'darwin-arm64': [['darwin-arm64', 'DsufMfuYa1JkQhTQpsD5XbYvq3d+2efOy1NxZjWwgXCfC8gixwhlTY9AWN75HbskfS71foflllH4ekC2yXmCmg==']], 'win32-x64': [['win32-x64-vulkan', '5gvgJTY3KRlA8Fqw5Gb5A5ap9b9YVnAGGDm5r8Yj/J/r4TKdGgwDTHLKuf1U8gHMZcbsxbN3llOD1f99tIkPhA=='], ['win32-x64', 'B7cH8uXpREGPirGcyD9qEPsRMEVcf8fnEP4fRtC3U6UzEOGkdRGmCqzHV5kwPfObgaEEgKHnP6tgTExZqdKeJg==']] }[process.platform + '-' + process.arch] || (process.env.FS_HYLIB ? [['test', '']] : []);
const hyF = f => path.join(DIR(), f), hyLib = n => process.env.FS_HYLIB || hyF(`hy-llama-${n}-${LV}.node`);
let gettingHy = null;
export const getHy = progress => gettingHy ||= (async () => {
  if (!LIBS.length) throw new Error('هذا النموذج لا يعمل على هذا الجهاز'); fs.mkdirSync(DIR(), { recursive: true });
  for (const [n, sum] of LIBS) { if (fs.existsSync(hyLib(n))) continue; let b; try { const r = await fetch(`https://registry.npmjs.org/@fugood/node-llama-${n}/-/node-llama-${n}-${LV}.tgz`); if (!r.ok) throw new Error('HTTP ' + r.status); b = Buffer.from(await r.arrayBuffer()); } catch (e) { console.error('translation engine', e?.message); throw new Error('تعذّر التحميل، تأكد من الاتصال بالإنترنت'); }
    if (crypto.createHash('sha512').update(b).digest('base64') !== sum) throw new Error('النموذج المحمَّل تالف، حاول مرة أخرى');
    const t = zlib.gunzipSync(b); let at = 0, got = null; while (at + 512 <= t.length && t[at]) { const name = t.toString('utf8', at, at + 100).replace(/\0.*$/s, ''), size = parseInt(t.toString('ascii', at + 124, at + 136), 8) || 0; if (name === 'package/index.node') got = t.subarray(at + 512, at + 512 + size); at += 512 + Math.ceil(size / 512) * 512; }
    if (!got) throw new Error('النموذج المحمَّل تالف، حاول مرة أخرى'); fs.writeFileSync(hyLib(n) + '.part', got, { mode: 0o755 }); fs.renameSync(hyLib(n) + '.part', hyLib(n)); }
  if (!fs.existsSync(hyF(HY))) await fetchTo(HY_URL, hyF(HY), progress); return true;
})().finally(() => { gettingHy = null; });
export function dropHy() { stopHy(); for (const f of [HY, HY + '.part', ...LIBS.map(([n]) => path.basename(hyLib(n)))]) fs.rmSync(hyF(f), { force: true }); if (process.platform === 'win32') try { fs.rmSync(path.join(process.env.ProgramData || 'C:\\ProgramData', 'FileShift', 'models', HY), { force: true }); } catch {} }
let kid = null, kidIdle; const asks = new Map(); let askN = 0;
export function stopHy() { clearTimeout(kidIdle); const k = kid; kid = null; k?.then(p => p.kill(), () => {}); }
const startHy = (n, gpu) => new Promise((ok, no) => { const p = fork(new globalThis.URL('./hykid.mjs', import.meta.url), [], { execPath: process.execPath, env: process.env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); let tail = '', up = false;
  p.stderr.on('data', d => { tail = (tail + d).slice(-1500); }); const T = setTimeout(() => { p.kill(); no(new Error('no answer')); }, 90e3);
  p.on('message', m => { if (m.ready) { up = true; clearTimeout(T); return ok(p); } if (m.load && m.e) { clearTimeout(T); p.kill(); return no(new Error(m.e + ' ' + tail.slice(-300))); } const a = asks.get(m.id); if (a) { asks.delete(m.id); m.e ? a.no(new Error(m.e)) : a.ok(m.text); } });
  p.on('exit', (c, sg) => { clearTimeout(T); if (!up) return no(new Error(`closed ${c ?? sg} ${tail.slice(-300)}`)); if (kid && p.isUp) kid = null; for (const [id, a] of asks) if (a.p === p) { asks.delete(id); a.no(new Error('closed')); } });
  p.send({ load: { lib: hyLib(n), model: asciiPath(hyF(HY)), gpu, threads: Math.max(2, Math.min(8, os.cpus().length - 1)) } }); });
// graphics card first, then the processor
const hyUp = () => kid ||= (async () => { let dev = 'auto', err; try { dev = fs.readFileSync(path.join(DIR(), 'speech-device'), 'utf8').trim() || 'auto'; } catch {} const T = Date.now();
  for (const [n, gpu] of [...(dev === 'cpu' ? [] : [[LIBS[0][0], true]]), [LIBS.at(-1)[0], false]]) try { const p = await startHy(n, gpu); p.isUp = true; console.error('translation model ready', n, gpu ? 'graphics card' : 'processor', Date.now() - T, 'ms'); return p; } catch (e) { err = e; console.error('translation model', n, gpu, e.message); } throw err; })().catch(e => { kid = null; throw e; });
export async function translate(text, to, from) { clearTimeout(kidIdle); const T = Date.now(), p = await hyUp(), id = ++askN;
  try { const r = await new Promise((ok, no) => { asks.set(id, { ok, no, p }); p.send({ id, text, to, from }); }); if (!r) throw new Error('empty'); console.error('translated', text.length, 'letters', Date.now() - T, 'ms'); return r.replace(/((?:\S+ ){0,7}\S+)(?: \1){4,}(?: \S+)?$/, '$1'); }
  finally { clearTimeout(kidIdle); kidIdle = setTimeout(stopHy, 5 * 60e3); kidIdle.unref?.(); } }
