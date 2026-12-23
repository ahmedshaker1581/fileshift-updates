// The app's own wheel used as a counter: its wedges fill up as the work goes on
function makeRing(host, n = 12) {
  const N = 'http://www.w3.org/2000/svg', P = (a, r) => [50 + r * Math.sin(a), 50 - r * Math.cos(a)].map(v => v.toFixed(2)), w = 2 * Math.PI / n, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const make = (t, a) => { const e = document.createElementNS(N, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = make('svg', { viewBox: '-14 -14 128 128', 'aria-hidden': 'true' }), g = make('g', { class: 'wg' }), wedges = [];
  for (let i = 0; i < n; i++) { const a = i * w + .05, b = (i + 1) * w - .05, e = make('path', { d: `M${P(a, 49)}A49,49 0 0 1 ${P(b, 49)}L${P(b, 33)}A33,33 0 0 0 ${P(a, 33)}Z` }); wedges.push(e); g.append(e); }
  const tick = make('path', { class: 'tick', d: 'M36 51l10 10 19-21', pathLength: 1 }), cross = make('path', { class: 'cross', d: 'M41 41l18 18M59 41l-18 18' }), dots = make('g', { class: 'dots' });
  for (let i = 0; i < 10; i++) { const [x, y] = P(i * Math.PI / 5 + .3, 51), [u, v] = P(i * Math.PI / 5 + .3, 13), c = make('circle', { cx: x, cy: y, r: i % 2 ? 2.6 : 3.6 }); c.style.setProperty('--x', (u - 50) + 'px'); c.style.setProperty('--y', (v - 50) + 'px'); if (i % 2) c.setAttribute('class', 'b'); dots.append(c); }
  const num = document.createElement('b'); svg.append(g, dots, tick, cross); host.classList.add('ring'); host.append(svg, num); host.setAttribute('role', 'progressbar'); host.setAttribute('aria-valuemin', 0); host.setAttribute('aria-valuemax', 100);
  let shown = 0, goal = 0, raf = 0, end = null, mode = '';
  const paint = () => { const v = Math.max(0, Math.min(1, shown)), k = v * n; wedges.forEach((e, i) => e.style.setProperty('--f', Math.max(0, Math.min(1, k - i)).toFixed(3))); num.textContent = Math.floor(v * 100 + .001) + '%'; host.setAttribute('aria-valuenow', Math.floor(v * 100)); };
  const step = () => { raf = 0; const d = goal - shown; shown = still || Math.abs(d) < .004 ? goal : shown + d * (end ? .22 : .12); paint(); if (shown !== goal) raf = requestAnimationFrame(step); else if (end) { const f = end; end = null; f(); } };
  const run = () => { raf ||= requestAnimationFrame(step); }, cls = m => { if (m !== mode) { host.classList.remove('ok', 'bad', 'ind'); if (m) host.classList.add(m); mode = m; } };
  return {
    start() { cancelAnimationFrame(raf); raf = 0; end = null; shown = goal = 0; cls(''); paint(); },
    set(p) { end = null; if (p == null) { if (!goal) cls('ind'); return; } cls(''); goal = Math.max(goal, Math.min(.99, p)); run(); }, // no real figure from the engine: it turns, and shows no invented number
    done(f) { cls(''); goal = 1; end = () => { cls('ok'); f?.(); }; run(); }, fail() { cancelAnimationFrame(raf); raf = 0; end = null; cls('bad'); }
  };
}
