// lists Arabic texts in the app that have no English yet
import fs from 'fs'; import { createRequire } from 'module'; const { tr } = createRequire(import.meta.url)('../ui/i18n.js');
const AR = /[\u0600-\u06FF]/, out = [];
for (const d of ['ui', 'src']) for (const f of fs.readdirSync(d)) { if (!/\.(html|js|cjs|mjs)$/.test(f) || /^i18n|^tour|pdfread|pdfout/.test(f)) continue;
  let s = fs.readFileSync(d + '/' + f, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;}{])\/\/.*$/gm, '$1'); const set = new Set();
  for (const m of s.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) set.add(m[1] ?? m[2] ?? m[3]);
  if (f.endsWith('.html')) for (const m of s.matchAll(/>([^<>]+)</g)) if (!/[;{}]|=>/.test(m[1])) set.add(m[1].trim());
  for (const t of set) { if (!AR.test(t) || /\\u06|<|=>|\bfunction\b|\[\^/.test(t)) continue; const v = tr(t.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '7').replace(/\\n/g, '\n').replace(/\\'/g, "'")); if (AR.test(v)) out.push(f + ': ' + t.slice(0, 200)); } }
console.log(out.join('\n')); console.log(out.length);
