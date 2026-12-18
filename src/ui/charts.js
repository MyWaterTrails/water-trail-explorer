// Small SVG time-series charts with a local cursor (independent of the global scrubber), from the v13 chart study.
import { timeLabel, hourLabel, clamp, HOUR } from '../util.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 344, PADL = 28, PADR = 10;

function el(tag, attrs, parent, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  parent && parent.append(n);
  return n;
}

/**
 * opts: { t0, t1, height, yMin, yMax, yStep, yFmt, unit, lines:[{pts:[{t,v}], color, width, dash, fill, split0}],
 *         bars:[{pts:[{t,v,w}], color, yMax, top, bottom}], dots:[{t,v,color,label}], nowT, readout(t)->{a,b}, label, aria }
 */
export function timeChart(host, o) {
  host.innerHTML = '';
  const H = o.height || 190, top = 26, bot = H - 22;
  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'slider', tabindex: '0', 'aria-label': o.aria || 'Inspect chart by time', 'aria-valuemin': o.t0, 'aria-valuemax': o.t1 }, host);
  const X = (t) => PADL + ((t - o.t0) / (o.t1 - o.t0)) * (W - PADL - PADR);
  const Y = (v) => bot - ((v - o.yMin) / (o.yMax - o.yMin)) * (bot - top);
  // grid
  for (let v = o.yMin; v <= o.yMax + 1e-9; v += o.yStep) {
    el('line', { x1: PADL, x2: W - PADR, y1: Y(v), y2: Y(v), stroke: Math.abs(v) < 1e-9 ? 'var(--axis)' : 'var(--grid)', 'stroke-dasharray': Math.abs(v) < 1e-9 ? '' : '3 3' }, svg);
    el('text', { x: 2, y: Y(v) + 3.5 }, svg, o.yFmt ? o.yFmt(v) : v);
  }
  if (o.unit) el('text', { x: 2, y: 12 }, svg, o.unit);
  if (o.topLabel) el('text', { x: W - PADR, y: 12, 'text-anchor': 'end', style: `fill:${o.topLabel[1]};font-weight:600` }, svg, o.topLabel[0]);
  if (o.botLabel) el('text', { x: W - PADR, y: bot - 4, 'text-anchor': 'end', style: `fill:${o.botLabel[1]};font-weight:600` }, svg, o.botLabel[0]);
  // past shading for today
  if (o.nowT && o.nowT > o.t0 && o.nowT < o.t1) el('rect', { x: PADL, y: top, width: X(o.nowT) - PADL, height: bot - top, fill: 'var(--canvas)', opacity: 0.55 }, svg);
  // bars
  for (const b of o.bars || []) for (const p of b.pts) {
    if (p.v == null) continue; const x = X(p.t), w = Math.max(2, X(p.t + (p.w || HOUR)) - x - 2);
    const yy = b.Y ? b.Y(p.v) : Y(p.v), y0 = b.Y ? b.Y(0) : Y(0);
    el('rect', { x: x + 1, y: Math.min(yy, y0), width: w, height: Math.abs(y0 - yy), rx: 2, fill: b.color, opacity: b.opacity ?? 1 }, svg);
  }
  // lines
  for (const l of o.lines || []) {
    const pts = l.pts.filter((p) => p.v != null && p.t >= o.t0 - HOUR && p.t <= o.t1 + HOUR);
    if (pts.length < 2) continue;
    if (l.split0) {
      // separate segments above and below zero so Flood and Ebb each get their own treatment
      let seg = [], sign = Math.sign(pts[0].v) || 1;
      const flush = () => { if (seg.length > 1) drawSeg(seg, sign > 0 ? l.color : l.color2); seg = []; };
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], s = Math.sign(p.v) || sign;
        if (s !== sign && seg.length) { const a = seg[seg.length - 1], f = a.v / (a.v - p.v), z = { t: a.t + f * (p.t - a.t), v: 0 }; seg.push(z); flush(); seg = [z]; sign = s; }
        seg.push(p);
      }
      flush();
    } else drawSeg(pts, l.color, l);
    function drawSeg(seg, col, opt = l) {
      const d = seg.map((p, i) => `${i ? 'L' : 'M'}${X(clamp(p.t, o.t0, o.t1)).toFixed(1)} ${Y(clamp(p.v, o.yMin, o.yMax)).toFixed(1)}`).join(' ');
      if (opt.fill) el('path', { d: `${d} L${X(clamp(seg[seg.length - 1].t, o.t0, o.t1))} ${Y(Math.max(o.yMin, 0))} L${X(clamp(seg[0].t, o.t0, o.t1))} ${Y(Math.max(o.yMin, 0))}Z`, fill: col, opacity: 0.14 }, svg);
      el('path', { d, fill: 'none', stroke: col, 'stroke-width': opt.width || 2.3, 'stroke-dasharray': opt.dash || '', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    }
  }
  // event dots
  for (const d of o.dots || []) {
    if (d.t < o.t0 || d.t > o.t1) continue;
    const c = el('circle', { cx: X(d.t), cy: Y(clamp(d.v, o.yMin, o.yMax)), r: d.r || 3.2, fill: 'var(--surface)', stroke: d.color, 'stroke-width': 1.8 }, svg);
    if (d.label) el('title', {}, c, d.label);
  }
  // time axis
  const span = o.t1 - o.t0, step = span > 20 * HOUR ? 6 * HOUR : 3 * HOUR;
  for (let t = Math.ceil(o.t0 / step) * step; t <= o.t1; t += step) {
    el('line', { x1: X(t), x2: X(t), y1: bot, y2: bot + 4, stroke: 'var(--axis)' }, svg);
    el('text', { x: X(t), y: H - 6, 'text-anchor': 'middle' }, svg, hourLabel(t));
  }
  // cursor
  const cur = el('g', { visibility: 'hidden' }, svg);
  const rule = el('line', { y1: top - 4, y2: bot, stroke: 'var(--cursor)', 'stroke-width': 1.2 }, cur);
  const dot = el('circle', { r: 4.6, fill: 'var(--lime)', stroke: 'var(--cursor)', 'stroke-width': 1.3 }, cur);
  let sel = null, drag = false;
  const out = host.parentElement.querySelector('.readout');
  // value bubble at the top of the cursor line, following the finger (owner decision, Dec 17; as in the Figma swell
  // card). The readout row above the chart keeps the overview instead of a value pinned to the left.
  host.style.position = 'relative';
  const tip = document.createElement('div'); tip.className = 'ctip'; tip.hidden = true; tip.setAttribute('aria-hidden', 'true'); host.appendChild(tip);
  function select(t, announce) {
    if (t == null) { sel = null; tip.hidden = true; cur.setAttribute('visibility', 'hidden'); if (out) out.innerHTML = o.summary ? o.summary() : ''; svg.setAttribute('aria-valuetext', 'Overview'); return; }
    sel = clamp(t, o.t0, o.t1);
    const r = o.readout(sel) || {}; const x = X(sel);
    rule.setAttribute('x1', x); rule.setAttribute('x2', x);
    if (r.v != null) { dot.setAttribute('cx', x); dot.setAttribute('cy', Y(clamp(r.v, o.yMin, o.yMax))); dot.setAttribute('visibility', 'visible'); } else dot.setAttribute('visibility', 'hidden');
    cur.setAttribute('visibility', 'visible');
    if (out) out.innerHTML = o.summary ? o.summary() : '';
    tip.innerHTML = `<span>${timeLabel(sel)}${r.b ? ' · ' + r.b : ''}</span><strong>${r.a ?? ''}</strong>`; tip.hidden = false;
    const hw = host.clientWidth || W, px = (x / W) * hw, tw = tip.offsetWidth || 90;
    tip.style.left = clamp(px - tw / 2, 0, Math.max(0, hw - tw)) + 'px';
    svg.setAttribute('aria-valuenow', sel); svg.setAttribute('aria-valuetext', `${timeLabel(sel)}, ${r.text || r.a || ''}`);
  }
  const snap = o.snap || 6 * 60e3;
  const at = (e) => { const b = svg.getBoundingClientRect(); const t = o.t0 + (((e.clientX - b.left) * (W / b.width) - PADL) / (W - PADL - PADR)) * (o.t1 - o.t0); select(Math.round(t / snap) * snap); };
  svg.addEventListener('pointerdown', (e) => { drag = true; svg.setPointerCapture(e.pointerId); at(e); });
  svg.addEventListener('pointermove', (e) => { if (drag) at(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(n, () => { drag = false; });
  svg.addEventListener('keydown', (e) => {
    const k = e.key; if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(k)) return; e.preventDefault();
    const base = sel ?? o.initial ?? o.t0;
    select(k === 'Escape' ? null : k === 'Home' ? o.t0 : k === 'End' ? o.t1 : base + (k === 'ArrowRight' ? HOUR : -HOUR));
  });
  select(o.initial ?? null);
  return { select };
}
