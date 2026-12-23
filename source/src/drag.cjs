// Watches for a file drag anywhere on macOS using public AppKit class methods (no special permission needed).
module.exports = function watch({ keys, onWheel, onRelease, onMove, onCancel }) {
  const k = require('koffi'), lib = k.load('/usr/lib/libobjc.A.dylib');
  const cls = lib.func('void *objc_getClass(const char *name)'), sel = lib.func('void *sel_registerName(const char *name)');
  const push = lib.func('void *objc_autoreleasePoolPush()'), pop = lib.func('void objc_autoreleasePoolPop(void *p)');
  const P = lib.func('objc_msgSend', 'void *', ['void *', 'void *']), PP = lib.func('objc_msgSend', 'void *', ['void *', 'void *', 'void *']), PI = lib.func('objc_msgSend', 'void *', ['void *', 'void *', 'uint64_t']);
  const PS = lib.func('objc_msgSend', 'void *', ['void *', 'void *', 'const char *']), I = lib.func('objc_msgSend', 'int64_t', ['void *', 'void *']), STR = lib.func('objc_msgSend', 'const char *', ['void *', 'void *']);
  const s = {}; for (const n of ['stringWithUTF8String:', 'pasteboardWithName:', 'changeCount', 'pressedMouseButtons', 'modifierFlags', 'pasteboardItems', 'count', 'objectAtIndex:', 'stringForType:', 'URLWithString:', 'filePathURL', 'path', 'UTF8String', 'retain']) s[n] = sel(n);
  const NSString = cls('NSString'), NSEvent = cls('NSEvent'), NSURL = cls('NSURL'), NSPasteboard = cls('NSPasteboard');
  const ns = t => P(PS(NSString, s['stringWithUTF8String:'], t), s.retain);
  const name = ns('Apple CFPasteboard drag'), type = ns('public.file-url');
  const board = () => PP(NSPasteboard, s['pasteboardWithName:'], name);
  const files = () => { const items = P(board(), s.pasteboardItems), out = []; if (!items) return out;
    for (let i = 0, n = Math.min(500, Number(I(items, s.count))); i < n; i++) { const u = PP(PI(items, s['objectAtIndex:'], i), s['stringForType:'], type); if (!u) continue;
      let url = PP(NSURL, s['URLWithString:'], u); if (!url) continue; url = P(url, s.filePathURL) || url; const p = P(url, s.path); if (p) out.push(STR(p, s.UTF8String)); } return out; };
  let last = null, drag = null, shown = false, prev = {};
  let keyState = null; try { keyState = k.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics').func('bool CGEventSourceKeyState(int32_t state, uint16_t key)'); } catch (e) { console.error('tab key', e); }
  const modes = () => { const f = Number(I(NSEvent, s.modifierFlags)); const K = keys(), bit = { shift: 17, ctrl: 18, alt: 19, cmd: 20 }, o = {}; for (const n in K) o[n] = !!(f & (1 << bit[K[n]])); return o; };
  const tick = () => { const pool = push(); try {
    const down = Number(I(NSEvent, s.pressedMouseButtons)) & 1;
    if (!down) { if (shown) { const f = files(); onRelease(f.length > (drag?.length || 0) ? f : drag); } drag = null; shown = false; prev = {}; last = Number(I(board(), s.changeCount)); return; }
    if (drag && keyState && keyState(0, 53)) { if (shown) onCancel(); drag = []; shown = false; return; } // Esc
    if (shown) onMove();
    { const c = Number(I(board(), s.changeCount)); if (last !== null && c !== last) { last = c; drag = files(); } else if (drag && !shown && drag.length) { const f = files(); if (f.length > drag.length) drag = f; } } // Finder may add the rest of the files after the first
    if (drag && drag.length) { const m = modes(); for (const n in m) if (m[n] && !prev[n]) { onWheel(drag, n, !shown); shown = true; break; } prev = m; }
  } catch (e) { console.error('drag', e); } finally { pop(pool); } };
  return setInterval(tick, 40);
};
