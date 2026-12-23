// Montage: turns a timeline (clips one after another, text on top, music under) into one MP4 with ffmpeg.
import fs from 'fs'; import path from 'path'; import os from 'os';
import { ff, probe } from './ops.mjs'; import { free } from './engine.mjs';
const n = v => Number.isFinite(+v) ? +v : 0, r3 = v => Math.max(0, n(v)).toFixed(3);
export const len = c => Math.max(.05, c.kind === 'image' ? n(c.dur) : (n(c.out) - n(c.in)) / (n(c.sp) || 1));
const tempo = sp => { const o = []; let r = sp; while (r > 2) { o.push('atempo=2'); r /= 2; } while (r < .5) { o.push('atempo=0.5'); r /= .5; } if (Math.abs(r - 1) > .001) o.push('atempo=' + r.toFixed(4)); return o; };
// where each clip starts: a transition overlaps the end of a clip with the start of the next
export function times(clips) {
  const s = []; let t = 0;
  clips.forEach((c, i) => { s.push(t); t += len(c) - (i < clips.length - 1 ? trans(clips, i) : 0); });
  return { starts: s, total: clips.length ? s.at(-1) + len(clips.at(-1)) : 0 };
}
export const trans = (clips, i) => { const c = clips[i], d = c.tr && c.tr.t !== 'none' ? n(c.tr.d) : 0; return clips[i + 1] ? Math.min(d, len(c) / 2, len(clips[i + 1]) / 2) : 0; };
const XF = { fade: 'fade', dissolve: 'dissolve', wipeleft: 'wipeleft', wiperight: 'wiperight', slideleft: 'slideleft', slideright: 'slideright', circleopen: 'circleopen', zoomin: 'zoomin' };
// the same look the preview draws with CSS filters: brightness, contrast, saturation, sepia
function colors(f = {}) {
  const b = n(f.b ?? 1), c = n(f.c ?? 1), s = n(f.s ?? 1), p = Math.min(1, n(f.sep)), o = [];
  if (Math.abs(b - 1) > .01) o.push(`colorchannelmixer=rr=${b}:gg=${b}:bb=${b}`);
  if (Math.abs(c - 1) > .01 || Math.abs(s - 1) > .01) o.push(`eq=contrast=${c}:saturation=${s}`);
  if (p > .01) { const m = (a, x) => (1 - p) * a + p * x, S = [[.393, .769, .189], [.349, .686, .168], [.272, .534, .131]], k = 'rgb'; o.push('colorchannelmixer=' + S.flatMap((row, i) => row.map((x, j) => `${k[i]}${k[j]}=${m(i === j ? 1 : 0, x).toFixed(4)}`)).join(':')); }
  return o;
}
async function build(p, { audioOnly } = {}) {
  const W = p.W, H = p.H, fps = p.fps || 30, clips = p.clips || [], { starts, total } = times(clips);
  if (!clips.length) throw new Error('أضف فيديو أو صورة إلى الخط الزمني أولًا');
  const args = [], g = []; let k = 0;
  for (const [i, c] of clips.entries()) {
    const L = len(c), info = c.kind === 'image' ? {} : await probe(c.src);
    const sp = n(c.sp) || 1; if (c.kind === 'image') args.push('-loop', '1', '-framerate', String(fps), '-t', r3(L), '-i', c.src); else args.push('-ss', r3(c.in), '-t', r3(n(c.out) - n(c.in)), '-i', c.src);
    if (!audioOnly) {
      const turn = { 90: ['transpose=1'], 180: ['transpose=1', 'transpose=1'], 270: ['transpose=2'] }[n(c.rot) % 360] || [], pre = [...turn, ...(c.flip ? ['hflip'] : []), ...(c.kind === 'video' && c.rev ? ['reverse'] : []), ...(c.kind === 'video' && sp !== 1 ? [`setpts=(PTS-STARTPTS)/${sp}`] : [])], zoom = n(c.zm) > 1.01 ? [`scale=${Math.round(W * n(c.zm) / 2) * 2}:${Math.round(H * n(c.zm) / 2) * 2}`, `crop=${W}:${H}:(iw-${W})*${(.5 + n(c.px) / 2).toFixed(3)}:(ih-${H})*${(.5 + n(c.py) / 2).toFixed(3)}`] : [], post = [...zoom, 'setsar=1', `fps=${fps}`, 'format=yuv420p', ...colors(c.f), 'tpad=stop_mode=clone:stop_duration=2', `trim=duration=${r3(L)}`, 'setpts=PTS-STARTPTS'];
      // a slow zoom on a picture is drawn at twice the size so it moves smoothly
      const kb = c.kind === 'image' && c.kb ? [`scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2}`, `zoompan=z='1+0.15*on/${Math.max(1, Math.round(L * fps))}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${fps}`] : null;
      if (c.fit === 'blur' && !kb) g.push(`[${k}:v]${[...pre, 'split'].join(',')}[f${i}][b${i}]`, `[b${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=40:4,eq=brightness=-0.06[bb${i}]`, `[f${i}]scale=${W}:${H}:force_original_aspect_ratio=decrease[ff${i}]`, `[bb${i}][ff${i}]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2,${post.join(',')}[v${i}]`);
      else { const fit = kb || [c.fit === 'contain' ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black` : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`]; g.push(`[${k}:v]${[...pre, ...fit, ...post].join(',')}[v${i}]`); }
    }
    g.push(info.a && n(c.vol ?? 1) > 0 ? `[${k}:a]${['aresample=48000', 'aformat=channel_layouts=stereo', ...(c.kind === 'video' && c.rev ? ['areverse'] : []), ...(c.dn ? ['highpass=f=80', 'afftdn=nf=-25:tn=1'] : []), ...(c.kind === 'video' ? tempo(sp) : []), `volume=${n(c.vol ?? 1)}`, 'asetpts=PTS-STARTPTS', 'apad', `atrim=0:${r3(L)}`].join(',')}[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${r3(L)}[a${i}]`);
    k++;
  }
  let v = 'v0', a = 'a0', cur = len(clips[0]);
  for (let i = 1; i < clips.length; i++) {
    const d = trans(clips, i - 1), t = XF[clips[i - 1].tr?.t] || 'fade';
    if (d > .02) { if (!audioOnly) g.push(`[${v}][v${i}]xfade=transition=${t}:duration=${r3(d)}:offset=${r3(cur - d)}[x${i}]`); g.push(`[${a}][a${i}]acrossfade=d=${r3(d)}[y${i}]`); cur += len(clips[i]) - d; }
    else { if (!audioOnly) g.push(`[${v}][v${i}]concat=n=2:v=1:a=0[x${i}]`); g.push(`[${a}][a${i}]concat=n=2:v=0:a=1[y${i}]`); cur += len(clips[i]); }
    v = 'x' + i; a = 'y' + i;
  }
  // text drawn by the app as pictures (so Arabic is joined and shaped exactly as on screen), laid over its time
  // each layer is a run of whole-frame pictures that never overlap in time, read as one stream: few inputs however many captions
  if (!audioOnly && (p.layers || []).some(L => L.some(it => !it.png || !fs.existsSync(it.png)))) throw new Error('لم تصل الكتابة إلى التصدير، أغلق البرنامج وافتحه مرة أخرى ثم حاول');
  if (!audioOnly) for (const [j, L] of (p.layers || []).entries()) {
    const list = [], q = s => `file '${s.replace(/'/g, "'\\''")}'`; let at = 0, last = p.blank;
    for (const it of L) { const st = Math.min(total, n(it.start)), d = Math.min(total, st + n(it.dur)) - st; if (d <= .001) continue; if (st > at + .001) list.push(q(p.blank), 'duration ' + r3(st - at)); list.push(q(it.png), 'duration ' + r3(d)); at = st + d; last = it.png; }
    if (total > at + .001) { list.push(q(p.blank), 'duration ' + r3(total - at)); last = p.blank; } list.push(q(last));
    const lf = path.join(path.dirname(p.blank), `l${j}.txt`); fs.writeFileSync(lf, list.join('\n')); args.push('-f', 'concat', '-safe', '0', '-i', lf);
    g.push(`[${k}:v]format=rgba,setpts=PTS-STARTPTS[t${j}]`, `[${v}][t${j}]overlay=0:0:eof_action=pass:format=auto[o${j}]`); v = 'o' + j; k++;
  }
  const mix = [a];
  for (const [j, s] of (p.audio || []).entries()) {
    const L = Math.max(.05, n(s.out) - n(s.in)); if (n(s.start) >= total) continue; args.push('-ss', r3(s.in), '-t', r3(L), '-i', s.src);
    const fi = Math.min(n(s.fi), L / 2), fo = Math.min(n(s.fo), L / 2), ms = Math.round(n(s.start) * 1000);
    g.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${n(s.vol ?? 1)}${fi > .01 ? `,afade=t=in:d=${r3(fi)}` : ''}${fo > .01 ? `,afade=t=out:st=${r3(L - fo)}:d=${r3(fo)}` : ''},adelay=${ms}:all=1[m${j}]`); mix.push('m' + j); k++;
  }
  if (mix.length > 1) { g.push(`${mix.map(x => `[${x}]`).join('')}amix=inputs=${mix.length}:normalize=0:duration=first[mx]`); a = 'mx'; }
  const script = path.join(os.tmpdir(), `mt-${process.pid}-${Date.now()}.txt`); fs.writeFileSync(script, g.join(';\n'));
  return { args, script, v, a, total, fps };
}
export async function render(job, o) {
  const p = JSON.parse(fs.readFileSync(o.proj, 'utf8')), b = await build(p);
  const fmt = ['mov', 'gif', 'mp3'].includes(p.fmt) ? p.fmt : 'mp4', out = free(job.dir, p.name || job.name + ' - مونتاج', fmt), part = path.join(job.dir, `.${path.basename(out)}.part.${fmt === 'mp3' ? 'mp3' : fmt === 'mov' ? 'mov' : 'mp4'}`), gp = fmt === 'gif' ? path.join(job.dir, `.${path.basename(out)}.part.gif`) : null;
  try {
    if (fmt === 'mp3') await ff([...b.args, '-filter_complex_script', b.script, '-map', `[${b.a}]`, '-c:a', 'libmp3lame', '-b:a', '256k', '-t', r3(b.total), part], { progress: job.progress, dur: b.total });
    else await ff([...b.args, '-filter_complex_script', b.script, '-map', `[${b.v}]`, '-map', `[${b.a}]`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', fmt === 'gif' ? '16' : '20', '-pix_fmt', 'yuv420p', '-r', String(b.fps), '-c:a', 'aac', '-b:a', '192k', ...(fmt === 'mov' ? [] : ['-movflags', '+faststart']), '-t', r3(b.total), part], { progress: fmt === 'gif' ? (q, n) => job.progress?.(q * .8, n) : job.progress, dur: b.total });
    if (gp) { await ff(['-i', part, '-vf', `fps=15,scale='min(720,iw)':-2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=200:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0', gp], {}); fs.rmSync(part, { force: true }); fs.renameSync(gp, out); }
    else fs.renameSync(part, out); return out; }
  catch (e) { fs.rmSync(part, { force: true }); if (gp) fs.rmSync(gp, { force: true }); throw e; }
  finally { fs.rmSync(b.script, { force: true }); fs.rmSync(path.dirname(o.proj), { recursive: true, force: true }); }
}
// the timeline's sound alone, for writing captions
export async function audio(file) {
  const p = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(path.dirname(file), { recursive: true, force: true }); const b = await build(p, { audioOnly: true }), out = path.join(os.tmpdir(), `mt-${process.pid}-${Date.now()}.pcm`);
  try { await ff([...b.args, '-filter_complex_script', b.script, '-map', `[${b.a}]`, '-ac', '1', '-ar', '16000', '-f', 's16le', '-t', r3(b.total), out]); return out; } finally { fs.rmSync(b.script, { force: true }); }
}
