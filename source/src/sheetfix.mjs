// Excel "clean" and "remove duplicates" that keep the sheet as it was: colours, borders, widths and merged cells.
// An order whose pieces sit on several rows under one merged cell is handled as one unit, so a second piece is
// never mistaken for a copy of another order's piece.
import { createRequire } from 'module';
// exceljs and its own libraries ship in vendor/, kept apart from the rest of the app's packages
const ExcelJS = createRequire(new URL('../vendor/node_modules/', import.meta.url))('exceljs');

const text = v => {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(r => r.text).join('');
    if ('result' in v) return text(v.result);
    if (v.text != null) return String(v.text);
    if (v.error) return v.error;
    return JSON.stringify(v);
  }
  return typeof v === 'string' ? (v.replace(/\s+/g, ' ').trim() || null) : v;
};

const parse = a => { const m = /^([A-Z]+)(\d+)$/.exec(a), c = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0); return { r: +m[2], c }; };
const col = n => { let s = ''; for (; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };

function units(ws) {
  const merges = (ws.model.merges || []).map(m => { const [a, b] = m.split(':'); const p = parse(a), q = parse(b || a); return { r0: p.r, c0: p.c, r1: q.r, c1: q.c }; });
  const last = ws.rowCount, join = new Array(last + 2).fill(0); // join[r] = 1 when row r belongs with row r-1
  for (const m of merges) for (let r = m.r0 + 1; r <= m.r1; r++) join[r] = 1;
  const out = []; for (let r = 1; r <= last; r++) { if (join[r] && out.length) out.at(-1).r1 = r; else out.push({ r0: r, r1: r }); }
  return { merges, out };
}

const rowVals = (ws, r, w) => { const row = ws.getRow(r), o = []; for (let c = 1; c <= w; c++) { const cell = row.getCell(c); o.push(text(cell.isMerged ? cell.master.value : cell.value)); } return o; };

// drops whole row blocks and moves the merged areas below them up
function dropRows(ws, gone, merges) {
  if (!gone.length) return;
  for (const m of merges) ws.unMergeCells(m.r0, m.c0, m.r1, m.c1);
  const dead = new Set(); for (const u of gone) for (let r = u.r0; r <= u.r1; r++) dead.add(r);
  for (const u of [...gone].sort((a, b) => b.r0 - a.r0)) ws.spliceRows(u.r0, u.r1 - u.r0 + 1);
  const shift = r => { let n = 0; for (const d of dead) if (d < r) n++; return r - n; };
  for (const m of merges) { if (dead.has(m.r0)) continue; ws.mergeCells(shift(m.r0), m.c0, shift(m.r1), m.c1); }
  return merges.filter(m => !dead.has(m.r0)).map(m => ({ ...m, r0: shift(m.r0), r1: shift(m.r1) }));
}

export async function fix(src, how) {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(src); let removed = 0, cols = 0;
  for (const ws of wb.worksheets) {
    const w = ws.columnCount; let { merges, out } = units(ws);
    const vals = out.map(u => { const rs = []; for (let r = u.r0; r <= u.r1; r++) rs.push(rowVals(ws, r, w)); return rs; });
    const empty = i => vals[i].every(r => r.every(v => v == null || v === ''));
    let gone = [];
    if (how === 'dedupe') { const seen = new Set(); out.forEach((u, i) => { if (empty(i)) return; const k = JSON.stringify(vals[i]); if (seen.has(k)) gone.push(u); else seen.add(k); }); }
    else {
      // tidy the spaces inside cells; formulas, dates and rich text are left as they are
      ws.eachRow({ includeEmpty: false }, row => row.eachCell({ includeEmpty: false }, cell => { if (!cell.isMerged || cell.master === cell) { const v = cell.value; if (typeof v === 'string') { const t = v.replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n */g, '\n').trim(); if (t !== v) cell.value = t || null; } } }));
      gone = out.filter((u, i) => empty(i));
    }
    removed += gone.reduce((n, u) => n + u.r1 - u.r0 + 1, 0); merges = dropRows(ws, gone, merges) || merges;
    if (how === 'clean') { // empty columns that no merged area touches
      for (let c = ws.columnCount; c >= 1; c--) { let used = merges.some(m => c >= m.c0 && c <= m.c1); if (!used) ws.getColumn(c).eachCell({ includeEmpty: false }, cell => { if (text(cell.value) != null) used = true; }); if (!used && c <= w) { for (const m of merges) ws.unMergeCells(m.r0, m.c0, m.r1, m.c1); ws.spliceColumns(c, 1); merges = merges.map(m => m.c0 > c ? { ...m, c0: m.c0 - 1, c1: m.c1 - 1 } : m); for (const m of merges) ws.mergeCells(m.r0, m.c0, m.r1, m.c1); cols++; } }
    }
  }
  return { wb, removed, cols };
}

export const save = async ({ wb }) => Buffer.from(await wb.xlsx.writeBuffer());
export { col };
