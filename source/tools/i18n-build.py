# builds ui/i18n.js from tools/i18n-en.json (Arabic text -> English). Run after adding strings.
import json,re
src=json.load(open('./tools/i18n-en.json',encoding='utf8'))
def parts(s):
    out=[];i=0;buf=''
    while i<len(s):
        if s.startswith('${',i):
            d=0;j=i+2;q=None
            while j<len(s):
                c=s[j]
                if q:
                    if c=='\\': j+=2; continue
                    if c==q: q=None
                elif c in "'\"`": q=c
                elif c=='{': d+=1
                elif c=='}':
                    if d==0: break
                    d-=1
                j+=1
            out.append(('t',buf)); buf=''; out.append(('x',s[i+2:j])); i=j+1
        else: buf+=s[i]; i+=1
    out.append(('t',buf)); return out
exact={}; pats=[]
for a,e in src.items():
    if '${' not in a:
        k=a.strip()
        if k: exact[k]=e.strip() if a.strip()==a else e.strip()
        continue
    ps=parts(a.strip()); exprs=[p[1] for p in ps if p[0]=='x']
    rx='^'+''.join(re.escape(p[1]) if p[0]=='t' else ('([\\d.,]+)' if j+1<len(ps) and ps[j+1][1].startswith('%') else '(.+?)') for j,p in enumerate(ps))+'$'
    ep=parts(e.strip()); tpl=''; used=0
    for p in ep:
        if p[0]=='t': tpl+=p[1].replace('{','{{').replace('}','}}')
        else:
            k=exprs.index(p[1]) if p[1] in exprs else min(used,len(exprs)-1); used+=1; tpl+='{%d}'%k
    pats.append([rx.replace('\\ ',' '),tpl])
pats.sort(key=lambda p:-len(re.sub(r'\(\.\+\?\)|\\','',p[0])))
js='''// FileShift in English. Made by tools/i18n-build.py from tools/i18n-en.json: edit those, not this file.
(function () {
const EX = %s;
const PAT = %s.map(([r, t]) => [new RegExp(r), t]);
const AR = /[\\u0600-\\u06FF]/, keys = Object.keys(EX).filter(k => k.length > 1).sort((a, b) => b.length - a.length);
const esc = s => s.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&');
const FR = new RegExp('(?<![\\u0600-\\u06FF])(' + keys.map(esc).join('|') + ')(?![\\u0600-\\u06FF])', 'g');
const one = s => s.replace(/(^|[^\\d.,×:/-])1 ((?:hidden |form )?)(pages|files|images|videos|frames|areas|selections|captions|fields|times|parts)\\b/g, (_, p, h, w) => p + '1 ' + h + w.slice(0, -1)); // 1 page, not 1 pages
let tr = function (s) {
  if (typeof s !== 'string' || !AR.test(s)) return s;
  const m = /^(\\s*)([\\s\\S]*?)(\\s*)$/.exec(s), a = m[1], t = m[2], z = m[3];
  if (EX[t] != null) return a + EX[t] + z;
  for (const [r, tpl] of PAT) { const x = r.exec(t); if (x) { const o = tpl.replace(/\\{(\\d+)\\}/g, (_, i) => tr(x[+i + 1] ?? '')).replace(/\\{\\{/g, '{').replace(/\\}\\}/g, '}'); if (!AR.test(o)) return a + one(o) + z; } } // a pattern that leaves Arabic behind was the wrong one
  const f = s.replace(FR, k => EX[k] ?? k).replace(/،\\s?/g, ', ').replace(/؟/g, '?').replace(/؛/g, ';'); return AR.test(f) ? s : f; // half-translated text reads worse than none
}
if (typeof module !== 'undefined') { module.exports = { tr }; return; }
const WIN = (() => { try { return !!window.api?.win; } catch { return false; } })(), tr0 = tr; tr = s => { const v = tr0(s); return WIN && v !== s ? v.replace(/\\bFinder\\b/g, 'File Explorer') : v; }; // Windows has File Explorer, not Finder
const lang = (() => { try { return window.api?.uiLang || 'ar'; } catch { return 'ar'; } })(); window.T = lang === 'en' ? tr : s => s; window.UI_LANG = lang;
if (lang !== 'en') return;
const de = document.documentElement; de.lang = 'en'; de.dir = 'ltr';
// what the user wrote (file names, text boxes, PDF text, subtitles) is never changed
const skip = n => { for (let e = n.nodeType === 1 ? n : n.parentElement; e; e = e.parentElement) { if (e.classList?.contains('nm') || e.tagName === 'BDI' && !/^\\d+ ملفات$/.test(e.textContent) || e.isContentEditable || /^(TEXTAREA|SCRIPT|STYLE|CODE)$/.test(e.tagName) || e.hasAttribute?.('data-raw') || e.classList?.contains('tx') || e.classList?.contains('nm')) return true; } return false; };
const ATTR = ['title', 'placeholder', 'aria-label', 'alt'];
// written only when it really changes: writing the same text again wakes the watcher below, which would write it again, for ever (an Arabic file name in a title froze the clipboard and the documents page)
const NAME = /[\\\\/]|\\.[A-Za-z0-9]{2,5}$/; // a path or a file name
const attr = (n, a) => { const v = n.getAttribute(a); if (v && AR.test(v) && !NAME.test(v)) { const t = tr(v); if (t !== v) n.setAttribute(a, t); } };
function walk(root) {
  if (root.nodeType === 3) { if (!skip(root)) { const v = tr(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; } return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) { if (root.parentElement && skip(root.parentElement)) return; for (const a of ATTR) attr(root, a); if (skip(root)) return; if (root.tagName === 'INPUT' && /^(button|submit)$/.test(root.type) && AR.test(root.value)) root.value = tr(root.value); }
  const w = document.createTreeWalker(root, 5); let n; while ((n = w.nextNode())) { if (n.nodeType === 3) { if (AR.test(n.nodeValue) && !skip(n)) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } } else if (!n.parentElement || !skip(n.parentElement)) { for (const a of ATTR) attr(n, a); if (skip(n)) continue; if (n.tagName === 'INPUT' && /^(button|submit)$/.test(n.type) && AR.test(n.value)) n.value = tr(n.value); } }
}
const head = () => { const t = document.title; if (AR.test(t) && !NAME.test(t)) { const v = tr(t); if (v !== t) document.title = v; } };
const go = () => { walk(document); head(); new MutationObserver(ms => { for (const m of ms) { if (m.type === 'childList') m.addedNodes.forEach(walk); else if (m.type === 'characterData') walk(m.target); else if (m.type === 'attributes') walk(m.target); } head(); }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR }); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
''' % (json.dumps(exact,ensure_ascii=False), json.dumps(pats,ensure_ascii=False))
open('./ui/i18n.js','w',encoding='utf8').write(js)
print(len(exact), len(pats))
