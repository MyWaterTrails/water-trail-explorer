// NOAA harbor current model (NYOFS), surface cells about 300 x 392 m at 4.5 m depth, hourly frames.
// Extracted by the GitHub Action on the model-data branch (tools/model/nyofs_extract.py). Forecast · Area.
import { getJSON, cached, nm } from '../util.js';

export const MODEL_URL = 'https://raw.githubusercontent.com/MyWaterTrails/water-trail-explorer/model-data/nyofs.json';

export async function loadModel() {
  const j = await cached('mwt14-nyofs', 3 * 3600e3, () => getJSON(MODEL_URL));
  const g = j.meta.grid;
  const tt = j.meta.times.map((t) => Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(9, 11), +t.slice(11, 13)));
  const cells = j.cells.map(([r, c]) => ({ r, c, lat: g.oy + r * g.dy, lon: g.ox + c * g.dx }));
  const fr = j.frames.map((b) => { const s = atob(b), a = new Int8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = (s.charCodeAt(i) << 24) >> 24; return a; });
  const idx = new Map(); cells.forEach((c, i) => idx.set(c.r * g.nx + c.c, i));
  return { meta: j.meta, g, tt, cells, fr, idx };
}

/** Model current {kt, dir TO} at cell i and time T, linear between hourly frames; null outside the run. */
export function modelAt(M, i, T) {
  if (!M) return null; const tt = M.tt;
  if (T < tt[0] || T > tt[tt.length - 1]) return null;
  let k = 0; while (k < tt.length - 2 && tt[k + 1] <= T) k++;
  const f = Math.max(0, Math.min(1, (T - tt[k]) / (tt[k + 1] - tt[k] || 1))), a = M.fr[k], b = M.fr[k + 1] || a;
  const u = ((1 - f) * a[2 * i] + f * b[2 * i]) * 0.05, v = ((1 - f) * a[2 * i + 1] + f * b[2 * i + 1]) * 0.05;
  return { kt: Math.hypot(u, v), dir: ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360 };
}

/** Model cells within maxNm of p, nearest first. */
export function cellsNear(M, p, maxNm = 0.4) {
  if (!M) return [];
  const g = M.g, r0 = Math.round((p.lat - g.oy) / g.dy), c0 = Math.round((p.lon - g.ox) / g.dx), out = [];
  const R = Math.ceil((maxNm * 1852) / 300) + 1;
  for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
    const i = M.idx.get((r0 + dr) * g.nx + (c0 + dc)); if (i == null) continue;
    const d = nm(p, M.cells[i]); if (d <= maxNm) out.push({ i, d });
  }
  return out.sort((a, b) => a.d - b.d);
}

/** Vector-average of model cells near p at time T (an area reading). */
export function modelArea(M, p, T, maxNm = 0.4) {
  const near = cellsNear(M, p, maxNm).slice(0, 9);
  if (!near.length) return null;
  let u = 0, v = 0, n = 0;
  for (const c of near) { const m = modelAt(M, c.i, T); if (!m) continue; const r = (m.dir * Math.PI) / 180; u += m.kt * Math.sin(r); v += m.kt * Math.cos(r); n++; }
  if (!n) return null;
  u /= n; v /= n;
  return { kt: Math.hypot(u, v), dir: ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360, cells: n, nearest: near[0].d, issue: M.meta.issue };
}
