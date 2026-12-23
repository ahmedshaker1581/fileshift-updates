// Which job the engine is working for at each moment, so one job can be stopped without touching the others:
// every program a job starts (ffmpeg and the like) is remembered under it and killed when that job is stopped.
import { AsyncLocalStorage } from 'async_hooks'; import { createRequire } from 'module';
const require = createRequire(import.meta.url), cp = require('child_process'), { syncBuiltinESMExports } = require('module');
export const als = new AsyncLocalStorage(); const live = new Map();
export const current = () => als.getStore();
export const stopped = () => !!als.getStore()?.cancelled;
for (const k of ['spawn']) { const orig = cp[k]; cp[k] = function (...a) { const p = orig.apply(this, a), st = als.getStore(); if (st && p) { st.procs.add(p); p.once('close', () => st.procs.delete(p)); if (st.cancelled) try { p.kill('SIGKILL'); } catch {} } return p; }; }
syncBuiltinESMExports(); // modules that imported spawn by name get the version above too
export function run(id, fn) { const st = { id, procs: new Set(), cancelled: false }; live.set(id, st); return als.run(st, fn).finally(() => live.delete(id)); }
export function cancel(id) { const st = live.get(id); if (!st) return false; st.cancelled = true; for (const p of st.procs) try { p.kill('SIGKILL'); } catch {} return true; }
