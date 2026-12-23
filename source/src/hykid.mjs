// the text translation model, in a program of its own: if it ever crashes, or the graphics card driver does, FileShift itself goes on
import { createRequire } from 'module'; const require = createRequire(import.meta.url);
let ctx = null, line = Promise.resolve();
const NAMES = { zh: 'Chinese', en: 'English', fr: 'French', pt: 'Portuguese', es: 'Spanish', ja: 'Japanese', tr: 'Turkish', ru: 'Russian', ar: 'Arabic', ko: 'Korean', th: 'Thai', it: 'Italian', de: 'German', vi: 'Vietnamese', ms: 'Malay', id: 'Indonesian', tl: 'Filipino', hi: 'Hindi', pl: 'Polish', cs: 'Czech', nl: 'Dutch', fa: 'Persian', ur: 'Urdu', he: 'Hebrew', bn: 'Bengali', ta: 'Tamil', uk: 'Ukrainian', te: 'Telugu', kk: 'Kazakh' };
// the right word for the subject at hand (a stand at a fair, a size of clothes, everyday Egyptian phrases): only those found in this text are shown to the model
const TERMS = (() => { try { const j = JSON.parse(require('fs').readFileSync(new URL('./terms.json', import.meta.url), 'utf8')), o = {}; for (const k in j) o[k] = j[k].map(([re, a, b, need, say]) => { const w = r => new RegExp(`(?<![\\p{L}\\p{N}])([وفبلك]?(?:ال)?)(?:${r})(?![\\p{L}\\p{N}])`, 'iu'); return { re: w(re), a, b, need: need && w(`${need}`), say }; }); return o; } catch (e) { console.error('terms', e.message); return {}; } })();
export const terms = (text, from, to) => (TERMS[from + '-' + to] || []).filter(t => t.re.test(text) && (!t.need || t.need.test(text))).slice(0, 10);
// a word the model takes for another one is said in standard Arabic first
export const plainer = (text, g) => g.reduce((t, x) => x.say ? t.replace(new RegExp(x.re.source, 'giu'), (_, pre) => (pre || '') + x.say) : t, text);
const ask = async m => { const g = terms(m.text, m.from, m.to), content = (g.length ? `Reference the following translations:\n${g.map(t => `${t.a} translates to ${t.b}`).join('\n')}\n\n` : '') + `Translate the following text into ${NAMES[m.to] || 'Arabic'}. Note that you should only output the translated result without any additional explanation:\n\n${plainer(m.text, g)}`;
  const r = await ctx.completion({ messages: [{ role: 'user', content }], jinja: true, temperature: 0, top_k: 1, penalty_repeat: 1.05, n_predict: Math.min(900, 48 + Math.ceil(m.text.length * 1.3)) }, () => {});
  return String(r.content || r.text || '').replace(/[ \t]+\n/g, '\n').replace(/<[|｜][^>]*>/g, '').trim(); };
if (process.send) process.on('message', m => { line = line.then(async () => { try {
  if (m.load) { const { LlamaContext } = require(m.load.lib); ctx = await new LlamaContext({ model: m.load.model, n_ctx: 2048, n_batch: 1024, n_ubatch: 512, n_gpu_layers: m.load.gpu ? 99 : 0, n_threads: m.load.threads, use_mmap: true }, () => {}); await ask({ text: 'Hello', to: 'ar' }); /* the first run prepares the graphics card */ process.send({ ready: true }); return; }
  process.send({ id: m.id, text: await ask(m) });
} catch (e) { process.send({ id: m.id, e: String(e?.message || e), load: !!m.load }); } }); });
if (process.send) process.on('disconnect', () => process.exit(0));
