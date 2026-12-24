// Small SVG time-series charts with a local cursor (independent of the global scrubber), from the v13 chart study.
import { timeLabel, hourLabel, clamp, HOUR } from '../util.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 344, PADR = 10;
const BAND = 44; // band above the plot for the value bubble, so it never covers the curve (owner decision, Dec 17)
/** Smooth path through the points that never overshoots them (monotone cubic), for wind and gusts. */
function smoothD(P) {
  const n = P.length; if (n < 3) return P.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / ((P[i + 1][0] - P[i][0]) || 1));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b; if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  let out = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) { const dx = (P[i + 1][0] - P[i][0]) / 3; out += ` C${(P[i][0] + dx).toFixed(1)} ${(P[i][1] + m[i] * dx).toFixed(1)} ${(P[i + 1][0] - dx).toFixed(1)} ${(P[i + 1][1] - m[i + 1] * dx).toFixed(1)} ${P[i + 1][0].toFixed(1)} ${P[i + 1][1].toFixed(1)}`; }
  return out;
}

function el(tag, attrs, parent, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  parent && parent.append(n);
  return n;
}

/**
 * opts: { t0, t1, height, yMin, yMax, yStep, yFmt, unit, lines:[{pts:[{t,v}], color, width, dash, fill, split0}],
 *         bars:[{pts:[{t,v,w}], color, yMax, top, bottom}], dots:[{t,v,color,label}], nowT, readout(t)->{a,b,top}, label, aria,
 *         padL, bands:[{from,to,label,cls}] (named value ranges drawn behind the data, label in the left margin),
 *         foot:[{t,text}] (a row of small labels under the time axis) }
 */
export function timeChart(host, o) {
  host.innerHTML = '';
  const PADL = o.padL ?? 28, FOOT = o.foot ? 16 : 0;
  const H = (o.height || 190) + BAND + FOOT, top = 26 + BAND, bot = H - 22 - FOOT;
  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'slider', tabindex: '0', 'aria-label': o.aria || 'Inspect chart by time', 'aria-valuemin': o.t0, 'aria-valuemax': o.t1 }, host);
  const X = (t) => PADL + ((t - o.t0) / (o.t1 - o.t0)) * (W - PADL - PADR);
  const Y = (v) => bot - ((v - o.yMin) / (o.yMax - o.yMin)) * (bot - top);
  // named value ranges behind everything (rain intensity: Light, Moderate, Heavy), with the name in the left margin
  for (const b of o.bands || []) {
    const y1 = Y(Math.min(b.to, o.yMax)), y0 = Y(Math.max(b.from, o.yMin));
    el('rect', { x: PADL, y: y1, width: W - PADR - PADL, height: y0 - y1, class: 'band ' + (b.cls || '') }, svg);
    if (b.label) el('text', { x: 2, y: (y0 + y1) / 2 + 3.5, class: 'bandname' }, svg, b.label);
  }
  // grid
  // with bands, lines only at the band edges, so each band reads as one range
  const gridVs = o.bands ? [o.yMin, ...o.bands.map((b) => b.to).filter((v) => v < o.yMax)] : [];
  if (!o.bands) for (let v = o.yMin; v <= o.yMax + 1e-9; v += o.yStep) gridVs.push(v);
  for (const v of gridVs) {
    el('line', { x1: PADL, x2: W - PADR, y1: Y(v), y2: Y(v), stroke: Math.abs(v) < 1e-9 ? 'var(--axis)' : o.bands ? 'var(--axis)' : 'var(--grid)', 'stroke-dasharray': Math.abs(v) < 1e-9 || o.bands ? '' : '3 3', opacity: o.bands && Math.abs(v) > 1e-9 ? 0.6 : 1 }, svg);
    if (!o.bands) el('text', { x: 2, y: Y(v) + 3.5 }, svg, o.yFmt ? o.yFmt(v) : v);
  }
  if (o.unit) el('text', { x: 2, y: top - 14 }, svg, o.unit);
  if (o.topLabel) el('text', { x: W - PADR, y: top - 14, 'text-anchor': 'end', style: `fill:${o.topLabel[1]};font-weight:600` }, svg, o.topLabel[0]);
  if (o.botLabel) el('text', { x: W - PADR, y: bot - 4, 'text-anchor': 'end', style: `fill:${o.botLabel[1]};font-weight:600` }, svg, o.botLabel[0]);
  // past shading for today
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
      const P = seg.map((p) => [X(clamp(p.t, o.t0, o.t1)), Y(clamp(p.v, o.yMin, o.yMax))]);
      const d = opt.smooth ? smoothD(P) : P.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ');
      if (opt.fill) el('path', { d: `${d} L${X(clamp(seg[seg.length - 1].t, o.t0, o.t1))} ${Y(Math.max(o.yMin, 0))} L${X(clamp(seg[0].t, o.t0, o.t1))} ${Y(Math.max(o.yMin, 0))}Z`, fill: col, opacity: 0.14 }, svg);
      el('path', { d, fill: 'none', stroke: col, 'stroke-width': opt.width || 2.3, 'stroke-dasharray': opt.dash || '', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    }
  }
  // today's past: dimmed, still scrubbable (owner decision, Dec 17, as in Apple Weather)
  if (o.nowT && o.nowT > o.t0 && o.nowT < o.t1) el('rect', { x: PADL, y: top - 6, width: X(o.nowT) - PADL, height: bot - top + 6, fill: 'var(--surface)', opacity: 0.5, class: 'past', 'pointer-events': 'none' }, svg);
  if (o.nowT && o.nowT > o.t0 && o.nowT < o.t1) el('line', { x1: X(o.nowT), x2: X(o.nowT), y1: top - 6, y2: bot, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0.55, class: 'nowline' }, svg);
  // event dots, then their labels. Labels never overlap (owner feedback, Dec 19; review "event label collisions"): each
  // label is placed in time order and, if it would touch one already placed, moves a row further from its dot.
  const labels = [];
  for (const d of o.dots || []) {
    if (d.t < o.t0 || d.t > o.t1) continue;
    const cx = X(d.t), cy = Y(clamp(d.v, o.yMin, o.yMax));
    const c = el('circle', { cx, cy, r: d.r || 3.2, fill: 'var(--surface)', stroke: d.color, 'stroke-width': 1.8 }, svg);
    if (d.label) el('title', {}, c, d.label);
    // event time at the dot, value on the other side (owner decision, Dec 18, as in Tide Guide and Tideline)
    if (o.eventTimes && d.time) {
      const up = d.up ?? d.v >= 0, past = o.nowT && d.t < o.nowT ? { opacity: 0.5 } : {};
      if (past.opacity) c.setAttribute('opacity', 0.5);
      labels.push({ cx, cy, out: up ? -1 : 1, text: d.time, cls: 'evt', fs: 12, past });
      if (d.val) labels.push({ cx, cy, out: up ? 1 : -1, text: d.val, cls: 'evv', fs: 11, past });
    }
  }
  const placed = [], ROW = 14, GAP = 3, cw = (t, fs) => t.length * fs * 0.64 + 2;
  // the FLOOD / EBB corner labels count as taken space
  if (o.topLabel) { const w = cw(o.topLabel[0], 12); placed.push({ x0: W - PADR - w, x1: W - PADR, y0: top - 26, y1: top - 12 }); }
  if (o.botLabel) { const w = cw(o.botLabel[0], 12); placed.push({ x0: W - PADR - w, x1: W - PADR, y0: bot - 16, y1: bot - 2 }); }
  const free = (b) => !placed.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0);
  for (const L of labels.sort((a, b) => a.cx - b.cx || (a.cls === 'evt' ? -1 : 1))) {
    const w = cw(L.text, L.fs), x = clamp(L.cx, PADL + w / 2, W - PADR - w / 2);
    const at = (side, lane) => { const base = side < 0 ? L.cy - 10 - lane * ROW : L.cy + (L.cls === 'evt' ? 19 : 17) + lane * ROW; return { x0: x - w / 2 - GAP, x1: x + w / 2 + GAP, y0: base - L.fs, y1: base + 2, base }; };
    // own side first, then the other side of the dot, then one row further out on each side
    const tries = [[L.out, 0], [-L.out, 0], [L.out, 1], [-L.out, 1], [L.out, 2]];
    let box = null;
    for (const [side, lane] of tries) { const b = at(side, lane); if (b.y0 >= 0 && b.y1 <= H && free(b)) { box = b; break; } }
    box = box || at(L.out, 0);
    placed.push(box);
    el('text', { x, y: box.base, 'text-anchor': 'middle', class: L.cls, ...L.past }, svg, L.text);
  }
  // time axis (charts without event times: wind, rain, weather)
  if (!o.eventTimes) {
    const span = o.t1 - o.t0, step = span > 20 * HOUR ? 6 * HOUR : 3 * HOUR;
    for (let t = Math.ceil(o.t0 / step) * step; t <= o.t1; t += step) {
      el('line', { x1: X(t), x2: X(t), y1: bot, y2: bot + 4, stroke: 'var(--axis)' }, svg);
      el('text', { x: X(t), y: H - 6 - FOOT, 'text-anchor': 'middle' }, svg, hourLabel(t));
    }
  }
  for (const f of o.foot || []) if (f.t >= o.t0 && f.t <= o.t1 && f.text) el('text', { x: X(f.t), y: H - 4, 'text-anchor': 'middle', class: 'foot' }, svg, f.text);
  // cursor
  const cur = el('g', { visibility: 'hidden' }, svg);
  const rule = el('line', { y1: BAND - 4, y2: bot, stroke: 'var(--cursor)', 'stroke-width': 1.2 }, cur);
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
    tip.innerHTML = `<span>${r.top ?? timeLabel(sel)}</span><strong>${r.a ?? ''}</strong>`; tip.hidden = false; // time and value only
    const hw = host.clientWidth || W, px = (x / W) * hw, tw = tip.offsetWidth || 90;
    tip.style.left = clamp(px - tw / 2, 0, Math.max(0, hw - tw)) + 'px'; tip.style.top = '0px';
    svg.setAttribute('aria-valuenow', sel); svg.setAttribute('aria-valuetext', `${r.top ?? timeLabel(sel)}, ${r.text || r.a || ''}`);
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
