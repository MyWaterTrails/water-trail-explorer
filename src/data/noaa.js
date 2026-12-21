// NOAA CO-OPS: current stations and predictions, tide stations and predictions, water temperature.
// Ported from Water Trail Explorer. Rules kept: harmonic stations use NOAA's native six-minute series with linear
// interpolation between adjacent samples; other stations use NOAA's series when offered, otherwise the Table 3
// estimate between published Slack and Max (marked estimated). Slack is shown for a published Slack in the step.
import { getJSON, cached, lsGet, lsSet, DAY, nm } from '../util.js';

export const NOAA = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
export const MDAPI = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json';
// NYC harbor plus Long Island's south shore inlets (Jones, Fire Island / Democrat Point) and western Long Island Sound
// (owner decision, Dec 18). Only stations on screen load their predictions.
const BOX = { s: 40.45, n: 41.05, w: -74.3, e: -72.9 };
const inBox = (x) => x.lat > BOX.s && x.lat < BOX.n && x.lon > BOX.w && x.lon < BOX.e;
const gmt = (t) => Date.parse(String(t).trim().replace(' ', 'T') + 'Z');
const ymd = (d) => new Date(d).toISOString().slice(0, 10).replace(/-/g, '');
const num = (x) => (x == null || x === '' ? NaN : Number(x));

async function api(p) {
  const j = await getJSON(NOAA + '?' + new URLSearchParams({ units: 'english', time_zone: 'gmt', format: 'json', application: 'MyWaterTrails', ...p }));
  if (j.error) throw new Error(j.error.message || 'NOAA error');
  return j;
}

/** Every NOAA current prediction station in the harbor box, one entry per station (shallowest bin), as the earlier
 *  Explorer did. No filter on NOAA's type code: v14 kept only "H" and "S" and lost stations NOAA codes otherwise.
 *  Stations within about half a nautical mile of a kept one are dropped, harmonic stations first.
 *  stationTypes records what NOAA sent, for the diagnostics page. */
export let stationTypes = {};
export async function currentStations() {
  const c = lsGet('mwt14-cst4', null);
  if (c && Date.now() - c.at < 14 * DAY) { stationTypes = c.types || {}; return c.d; }
  const j = await getJSON(MDAPI + '?type=currentpredictions');
  const byId = {}, types = {};
  for (const x of j.stations || []) {
    const s = { id: String(x.id), name: String(x.name || x.id), lat: +x.lat, lon: +(x.lng ?? x.lon), bin: x.currbin ?? null, depth: x.depth != null ? +x.depth : null, dt: x.depthType || null, type: x.type || null };
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon) || !inBox(s)) continue;
    const o = byId[s.id]; // shallowest bin: paddlers are at the surface
    if (!o || (s.depth != null && (o.depth == null || s.depth < o.depth))) byId[s.id] = s;
  }
  for (const s of Object.values(byId)) types[s.type ?? 'none'] = (types[s.type ?? 'none'] || 0) + 1;
  const all = Object.values(byId).sort((a, b) => (a.type === 'H' ? 0 : 1) - (b.type === 'H' ? 0 : 1));
  const d = [];
  for (const s of all) if (!d.some((k) => nm(k, s) < 0.55)) d.push(s);
  types.kept = d.length; stationTypes = types;
  lsSet('mwt14-cst4', { at: Date.now(), d, types });
  return d;
}

export async function tideStations() {
  const c = lsGet('mwt14-tst2', null);
  if (c && Date.now() - c.at < 14 * DAY) return c.d;
  const j = await getJSON(MDAPI + '?type=tidepredictions');
  const d = (j.stations || []).map((x) => ({ id: String(x.id), name: String(x.name || x.id), lat: +x.lat, lon: +(x.lng ?? x.lon) })).filter(inBox);
  lsSet('mwt14-tst2', { at: Date.now(), d });
  return d;
}

function parseCurrent(j, eventsOnly) {
  const cp = j?.current_predictions?.cp;
  if (!Array.isArray(cp)) return [];
  return cp.map((e) => {
    let v = num(e.Velocity_Major); const ty = String(e.Type ?? '').toLowerCase();
    if (ty === 'slack') v = 0; else if (eventsOnly && ty === 'ebb' && v > 0) v = -v; else if (eventsOnly && ty === 'flood' && v < 0) v = -v;
    return { t: gmt(e.Time), v, ty, fd: num(e.meanFloodDir), ed: num(e.meanEbbDir) };
  }).filter((e) => Number.isFinite(e.t) && Number.isFinite(e.v) && (!eventsOnly || ['flood', 'ebb', 'slack'].includes(e.ty))).sort((a, b) => a.t - b.t);
}

/** Events (Slack, Max Flood, Max Ebb) for 16 days. Throws if NOAA cannot be reached. */
export async function currentEvents(s, from = Date.now() - DAY, hours = 16 * 24) {
  const start = new Date(from);
  const p = { product: 'currents_predictions', station: s.id, begin_date: ymd(start), range: String(hours), interval: 'MAX_SLACK' };
  if (s.bin != null) p.bin = s.bin;
  return cached(`mwt14-cpe-${s.id}-${ymd(start)}-${hours}`, 6 * 3600e3, async () => parseCurrent(await api(p), true));
}
/** Merge event lists by time, keeping one entry per published event. */
export function mergeEvents(a, b) { const m = new Map(); for (const e of [...(a || []), ...(b || [])]) m.set(e.t + e.ty, e); return [...m.values()].sort((x, y) => x.t - y.t); }
/** NOAA's 6-minute series for the 60 hours starting at `from` (ms), enough for today's slider, which runs 24 hours ahead of now. Harmonic stations always have one; NOAA may also
 *  compute one for a subordinate station. If NOAA declines, return [] and the map estimates between published events. */
export async function currentSeries(s, from) {
  const p = { product: 'currents_predictions', station: s.id, begin_date: ymd(from), range: '60', interval: '6' };
  if (s.bin != null) p.bin = s.bin;
  const get = async () => parseCurrent(await api(p), false);
  if (s.type === 'H') return cached(`mwt14-cps3-${s.id}-${ymd(from)}`, 6 * 3600e3, get);
  return cached(`mwt14-cps3-${s.id}-${ymd(from)}`, 6 * 3600e3, async () => { try { return await get(); } catch (e) { return []; } });
}
/** Merge series chunks into one sorted, de-duplicated array. */
export const mergeSeries = (...arrs) => { const m = new Map(); for (const a of arrs) for (const e of a || []) m.set(e.t, e); return [...m.values()].sort((a, b) => a.t - b.t); };

const HALF_STEP = 7.5 * 60e3; // the slider moves in 15-minute steps
/** Speed at t between two published events, by the method of NOAA's Tidal Current Tables (Table 3):
 *  current rises from slack to maximum, and falls from maximum to slack, along a sine curve. */
function table3(ev, t) {
  const k = ev.findIndex((e) => e.t > t);
  if (k <= 0) return null;
  const a = ev[k - 1], b = ev[k], span = b.t - a.t;
  if (span <= 0 || span > 9 * 3600e3) return null; // no published neighbour close enough: show nothing
  if (a.ty === 'slack' && b.ty !== 'slack') return { v: b.v * Math.sin((Math.PI / 2) * (t - a.t) / span), row: b };
  if (a.ty !== 'slack' && b.ty === 'slack') return { v: a.v * Math.sin((Math.PI / 2) * (b.t - t) / span), row: a };
  return null; // max to max (the current does not reach slack) or slack to slack: NOAA gives no basis for a speed
}
/** Current at time t for a station: {kt, type: flood|ebb|slack, dir (TO), estimated, source} or null.
 *  Order: a published Slack within this 15-minute step; NOAA's 6-minute series; the Table 3 estimate between events. */
export function currentAt(s, pred, t) {
  if (!pred) return null;
  const ev = pred.events || [], series = pred.series || [];
  const floodDir = ev.map((e) => e.fd).find((x) => Number.isFinite(x) && x >= 0 && x <= 360);
  const exact = ev.find((e) => e.t === t);
  const slack = exact?.ty === 'slack' ? exact : ev.find((e) => e.ty === 'slack' && Math.abs(e.t - t) < HALF_STEP);
  if (slack) return { kt: 0, type: 'slack', dir: floodDir ?? null, estimated: false, source: 'event', event: slack };
  let v, row = exact, estimated = false, source = 'event';
  if (exact) v = exact.v;
  else {
    const k = series.length ? series.findIndex((e) => e.t >= t) : -1;
    if (k >= 0 && series[k].t === t) { row = series[k]; v = row.v; source = 'series'; }
    else if (k > 0 && series[k].t - series[k - 1].t <= 6 * 60e3 + 1000) {
      const a = series[k - 1], b = series[k]; row = a; v = a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t); source = 'series'; // within NOAA's own 6-minute curve: not an estimate
    } else {
      const e = table3(ev, t);
      if (!e) return null;
      v = e.v; row = e.row; estimated = true; source = 'table3';
    }
  }
  if (!Number.isFinite(v)) return null;
  if (Math.abs(v) < 0.05) return { kt: 0, type: 'slack', dir: floodDir ?? null, estimated: true, source, event: null };
  const type = v > 0 ? 'flood' : 'ebb', f = type === 'flood' ? 'fd' : 'ed';
  const dir = [row?.[f], ...ev.map((e) => e[f])].find((x) => Number.isFinite(x) && x >= 0 && x <= 360);
  if (dir == null) return null;
  return { kt: Math.abs(v), type, dir: dir % 360, estimated, source };
}
export const nextEvent = (pred, t, ty) => (pred?.events || []).find((e) => e.t > t && (!ty || e.ty === ty)) || null;

/** Tide high/low events for 16 days, MLLW, feet. */
export async function tideHilo(id, from = Date.now() - DAY, hours = 16 * 24) {
  const start = new Date(from);
  return cached(`mwt14-th-${id}-${ymd(start)}-${hours}`, 6 * 3600e3, async () => ((await api({ product: 'predictions', station: id, datum: 'MLLW', begin_date: ymd(start), interval: 'hilo', range: String(hours) })).predictions || []).map((p) => ({ t: gmt(p.t), v: +p.v, type: p.type })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v)));
}
/** Merge high/low lists by time. */
export const mergeHilo = (a = [], b = []) => { const m = new Map(); for (const e of [...a, ...b]) m.set(e.t, e); return [...m.values()].sort((x, y) => x.t - y.t); };
/** Tide 6-minute series for 36 hours from `from`. */
export async function tideSeries(id, from) {
  return cached(`mwt14-ts3-${id}-${ymd(from)}`, 6 * 3600e3, async () => ((await api({ product: 'predictions', station: id, datum: 'MLLW', begin_date: ymd(from), interval: '6', range: '60' })).predictions || []).map((p) => ({ t: gmt(p.t), v: +p.v })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v)));
}
/** Tide Height at t: from the 6-minute series when covered, else cosine between published high/low (estimated). */
export function tideAt(tp, t) {
  if (!tp) return null;
  const s = tp.series || [];
  if (s.length && t >= s[0].t && t <= s[s.length - 1].t) {
    const k = s.findIndex((e) => e.t >= t), b = s[k], a = s[Math.max(0, k - 1)];
    const h = b.t === t ? b.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1);
    const ahead = s[Math.min(s.length - 1, k + 2)];
    return { h, rising: ahead.v > h, estimated: false };
  }
  const ev = tp.hilo || [];
  for (let i = 0; i < ev.length - 1; i++) if (ev[i].t <= t && ev[i + 1].t > t) {
    const a = ev[i], b = ev[i + 1], f = (t - a.t) / (b.t - a.t);
    return { h: a.v + ((b.v - a.v) * (1 - Math.cos(Math.PI * f))) / 2, rising: b.type === 'H', estimated: true };
  }
  return null;
}

/** Latest water temperature (Actual, °F) from the nearest CO-OPS sensor that reports it. */
export async function waterTemp(stationIds) {
  for (const id of stationIds) {
    try {
      const j = await api({ product: 'water_temperature', station: id, date: 'latest' });
      const d = (j.data || [])[0];
      if (d && Number.isFinite(+d.v) && Date.now() - gmt(d.t) < 6 * 3600e3) return { f: +d.v, t: gmt(d.t), id, name: j.metadata?.name || id };
    } catch (e) {}
  }
  return null;
}

// NOAA Tidal Current Tables naming: a slack is "before Flood" or "before Ebb" according to the
// published maximum that follows it (or, failing that, the opposite of the one before it).
// Never inferred from tide height. Plain "Slack" when neither neighbour is in the published data.
export function slackPhase(events, e) {
  if (!e || e.ty !== 'slack' || !events) return null;
  const nx = events.find((x) => x.t > e.t && (x.ty === 'flood' || x.ty === 'ebb'));
  if (nx) return nx.ty;
  let pv = null; for (const x of events) { if (x.t >= e.t) break; if (x.ty === 'flood' || x.ty === 'ebb') pv = x; }
  return pv ? (pv.ty === 'flood' ? 'ebb' : 'flood') : null;
}
export function slackName(events, e) { const ph = slackPhase(events, e); return ph ? `Slack before ${ph === 'flood' ? 'Flood' : 'Ebb'}` : 'Slack'; }

// ---------- observation ("data") stations: Actual readings ----------
// Listed from NOAA's own station metadata (MDAPI types waterlevels, met and currents = real-time current meters),
// never typed in by hand. Each type is fetched independently; one failing does not hide the others.
export async function obsStations() {
  const c = lsGet('mwt14-obs2', null);
  if (c && Date.now() - c.at < 14 * DAY) return c.d;
  const types = [['waterlevels', 'wl'], ['met', 'met'], ['currents', 'cur']];
  const res = await Promise.allSettled(types.map(([t]) => getJSON(MDAPI + '?type=' + t)));
  if (res.every((r) => r.status !== 'fulfilled')) throw new Error('NOAA station lists unavailable');
  const byId = {};
  res.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    for (const x of r.value.stations || []) {
      const s = { id: String(x.id), name: String(x.name || x.id), lat: +x.lat, lon: +(x.lng ?? x.lon) };
      if (!Number.isFinite(s.lat) || !inBox(s)) continue;
      const o = byId[s.id] || (byId[s.id] = { ...s, wl: false, met: false, cur: false, bin: null });
      o[types[i][1]] = true;
      if (types[i][1] === 'cur' && x.currbin != null) o.bin = x.currbin;
    }
  });
  const d = Object.values(byId);
  lsSet('mwt14-obs2', { at: Date.now(), d });
  return d;
}

/** Latest Actual readings for an observation station. Each value is null when NOAA has no recent reading. */
export async function obsLatest(s) {
  const one = async (p) => { try { const j = await api({ station: s.id, ...p }); const d = (j.data || []).filter((r) => r && (r.v != null || r.s != null)); return d.length ? d[d.length - 1] : null; } catch (e) { return null; } };
  const fresh = (r, h = 3) => r && Date.now() - gmt(r.t) < h * 3600e3;
  const wlP = s.wl ? one({ product: 'water_level', date: 'latest', datum: 'MLLW' }) : null;
  const metOk = s.wl || s.met;
  const [wl, wind, air, water, cur] = await Promise.all([
    wlP,
    metOk ? one({ product: 'wind', date: 'latest' }) : null,
    metOk ? one({ product: 'air_temperature', date: 'latest' }) : null,
    metOk ? one({ product: 'water_temperature', date: 'latest' }) : null,
    s.cur ? one({ product: 'currents', range: '1', ...(s.bin != null ? { bin: String(s.bin) } : {}) }) : null,
  ]);
  return {
    at: Date.now(),
    wl: fresh(wl) && Number.isFinite(num(wl.v)) ? { ft: num(wl.v), t: gmt(wl.t) } : null,
    // CO-OPS english units: wind in knots; direction is where the wind comes FROM
    wind: fresh(wind) && Number.isFinite(num(wind.s)) ? { kt: num(wind.s), dir: num(wind.d), gust: Number.isFinite(num(wind.g)) ? num(wind.g) : null, t: gmt(wind.t) } : null,
    air: fresh(air) && Number.isFinite(num(air.v)) ? { f: num(air.v), t: gmt(air.t) } : null,
    water: fresh(water) && Number.isFinite(num(water.v)) ? { f: num(water.v), t: gmt(water.t) } : null,
    // observed currents: knots, direction TOWARD which the water flows (sea_water_velocity_to_direction)
    cur: fresh(cur) && Number.isFinite(num(cur.s)) ? { kt: num(cur.s), dir: num(cur.d), t: gmt(cur.t) } : null,
  };
}

/** Observed wind for the past 24 hours (6-minute data, averaged by hour), for the hours of today before the NWS
 *  forecast begins. Tries each station in order and uses the first that reports (The Battery's wind sensor is not
 *  always reporting; Robbins Reef is in Upper New York Bay). CO-OPS english units: knots, direction FROM.
 *  Returns { id, name, rows: [{t, kt, gust, dir}] }. */
export async function windToday(ids) {
  return cached(`mwt14-wobs4-${ids.join('-')}-${Math.floor(Date.now() / (20 * 60e3))}`, 20 * 60e3, async () => {
    const tried = [];
    for (const id of ids) {
      let j; try { j = await api({ product: 'wind', station: id, range: '24' }); } catch (e) { tried.push(id); continue; }
      const by = new Map(); let latest = null;
      for (const r of j.data || []) {
        const t = gmt(r.t), kt = num(r.s); if (!Number.isFinite(t) || !Number.isFinite(kt)) continue;
        if (!latest || t > latest.t) { const g = num(r.g), d = num(r.d); latest = { t, kt, gust: Number.isFinite(g) ? g : null, dir: Number.isFinite(d) ? d : null }; }
        const h = Math.floor(t / 3600e3) * 3600e3, o = by.get(h) || { t: h, n: 0, kt: 0, gust: null, dir: num(r.d) };
        o.n++; o.kt += kt; const g = num(r.g); if (Number.isFinite(g)) o.gust = Math.max(o.gust ?? 0, g); by.set(h, o);
      }
      const rows = [...by.values()].map((o) => ({ t: o.t, kt: o.kt / o.n, gust: o.gust, dir: o.dir })).sort((a, b) => a.t - b.t);
      if (rows.length && latest && Date.now() - latest.t < 3 * 3600e3) return { id, name: (j.metadata && j.metadata.name) || id, rows, latest, tried, kind: 'noaa' };
      tried.push(id);
    }
    return { tried };
  });
}
