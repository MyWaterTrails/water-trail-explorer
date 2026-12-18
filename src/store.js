// Application state and data loading. UI modules subscribe to 'change' and read state; nothing here touches the DOM.
import { lsGet, lsSet, localMidnight, HOUR, nm, DAY } from './util.js';
import PLACES from './data/places.json';
import * as noaa from './data/noaa.js';
import * as nws from './data/nws.js';
import { loadModel } from './data/model.js';
import { waveGrid, buoy44065 } from './data/waves.js';

export { PLACES };
export const placeById = Object.fromEntries(PLACES.map((p) => [p.id, p]));

const DEFAULT_LAYERS = { currents: true, data: true, tides: false, spatial: false, launch: false, landing: false, pullin: false };
const refFromPlace = (p) => ({ kind: 'place', id: p.id, name: p.name, sub: `${p.waterway} · ${p.borough}`, lat: p.lat, lon: p.lon });

export const S = {
  sheet: innerWidth < 900 ? 'partial' : 'partial',
  ref: refFromPlace(placeById[lsGet('mwt14-ref', 'pier-4-beach')] || placeById['pier-4-beach']),
  focus: null, // inspected location; null = the reference
  t: null, // null = Now; otherwise ms (a 15-minute step, or an exact published event time)
  exact: false, // false, or the type of the exact published event at t: 'slack' | 'flood' | 'ebb'
  day: 0, // 0 = today, up to 14
  tideView: 'charts', weatherView: 'charts', atmoTab: 'wind',
  layers: { ...DEFAULT_LAYERS, ...lsGet('mwt14-layers2', {}) },
  place: null, // open place overlay
  measure: null, // {to:{lat,lon}} straight-line measurement from the reference launch
  screen: 'explore', // explore | notifications | route | trip | settings
  cgone: {}, // current stations that failed after a retry (harbor model stands in)
  net: { offline: navigator.onLine === false, noaa: null, nws: null, lastOk: 0 },
  // data
  obs: null, obsLatest: {}, cfail: {}, cevFull: {}, cst: null, cev: {}, cser: {}, tst: null, thl: {}, tser: {}, model: null, modelErr: null,
  wx: {}, waves: {}, buoy: null, water: null, alerts: null, zone: null,
};
export const DEFAULT_LAYER_STATE = DEFAULT_LAYERS;

const subs = new Set();
let queued = false;
export const on = (fn) => subs.add(fn);
export function emit() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; for (const f of subs) f(S); }); }
export function set(patch) { Object.assign(S, patch); if ('layers' in patch) lsSet('mwt14-layers2', S.layers); emit(); }

export const loc = () => S.focus || S.ref;
export const isAway = () => !!S.focus;
export const dayStart = (d = S.day) => localMidnight(Date.now(), d);
/** The time shown on the map and in readings. */
export const viewT = () => S.t ?? (S.day === 0 ? Date.now() : dayStart() + 12 * HOUR);
/** Hours on the scrubber for the selected day (UTC ms of each whole hour). */
export function dayHours() {
  const a = dayStart(), b = dayStart(S.day + 1), out = [];
  const first = S.day === 0 ? Math.floor(Date.now() / HOUR) * HOUR : a;
  for (let t = first; t < b; t += HOUR) out.push(t);
  return out;
}

// ---------- network bookkeeping ----------
function ok(src) { S.net[src] = 'ok'; S.net.lastOk = Date.now(); }
function fail(src) { S.net[src] = 'error'; }
addEventListener('offline', () => { S.net.offline = true; emit(); });
addEventListener('online', () => { S.net.offline = false; emit(); refreshAll(); });

// ---------- current stations ----------
const pending = new Set();
export async function loadStations() {
  try { S.cst = await noaa.currentStations(); ok('noaa'); } catch (e) { fail('noaa'); }
  try { S.tst = await noaa.tideStations(); ok('noaa'); } catch (e) { fail('noaa'); }
  try { S.obs = await noaa.obsStations(); } catch (e) { S.obs = false; }
  emit();
}
/** NOAA current predictions for a station. full = 16 days of events (the inspected location's station);
 *  otherwise a light 3-day window around the selected day, so many map stations load quickly. */
/** Loads a station's events and its 6-minute series together, and only then makes the station available, so an
 *  arrow appears once with its final value instead of changing a moment later (owner decision, Dec 17: nothing is
 *  shown until a station has its speed). A failed station is retried once; if it still fails it is listed in
 *  S.cgone and the harbor model stands in for it on the map. */
const retried = new Set();
export async function ensureCurrent(s, from = dayStart(), full = true) {
  const k = s.id + '|' + from + '|' + full;
  if (pending.has(k)) return; pending.add(k);
  try {
    let ev = S.cev[s.id];
    if (full && !S.cevFull[s.id]) { ev = noaa.mergeEvents(ev, await noaa.currentEvents(s)); }
    else if (!full && !S.cevFull[s.id]) ev = noaa.mergeEvents(ev, await noaa.currentEvents(s, from - DAY, 72));
    const ser = await noaa.currentSeries(s, from);
    S.cser[s.id] = noaa.mergeSeries(S.cser[s.id], ser); S.cev[s.id] = ev; if (full) S.cevFull[s.id] = true;
    delete S.cfail[s.id]; delete S.cgone[s.id]; ok('noaa');
  } catch (e) {
    S.cfail[s.id] = String((e && e.message) || e).slice(0, 120); pending.delete(k);
    if (!retried.has(k)) { retried.add(k); setTimeout(() => ensureCurrent(s, from, full), 8000); }
    else { S.cgone[s.id] = true; fail('noaa'); }
  }
  emit();
}
/** Latest Actual readings for a NOAA observation station, refreshed at most every 6 minutes. */
export async function ensureObs(s) {
  const o = S.obsLatest[s.id];
  if ((o && Date.now() - o.at < 6 * 60e3) || pending.has('o' + s.id)) return; pending.add('o' + s.id);
  try { S.obsLatest[s.id] = await noaa.obsLatest(s); } catch (e) { S.obsLatest[s.id] = { at: Date.now(), error: true }; }
  pending.delete('o' + s.id); emit();
}
export const pred = (s) => (S.cev[s.id] ? { events: S.cev[s.id], series: S.cser[s.id] || [] } : null);

export async function ensureTide(id, from = dayStart()) {
  const k = 't' + id + '|' + from;
  if (pending.has(k)) return; pending.add(k);
  try {
    if (!S.thl[id]) S.thl[id] = await noaa.tideHilo(id);
    S.tser[id] = noaa.mergeSeries(S.tser[id], await noaa.tideSeries(id, from));
    ok('noaa');
  } catch (e) { fail('noaa'); pending.delete(k); }
  emit();
}
export const tidePred = (id) => (S.thl[id] ? { hilo: S.thl[id], series: S.tser[id] || [] } : null);

// ---------- weather, waves, notices ----------
export async function ensureWx(p) {
  const k = p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  if (S.wx[k] || pending.has('w' + k)) return S.wx[k]; pending.add('w' + k);
  try {
    const pt = await nws.point(p.lat, p.lon);
    const [g, h] = await Promise.allSettled([nws.grid(pt), nws.hourlyText(pt)]);
    if (g.status !== 'fulfilled') throw g.reason;
    S.wx[k] = { pt, g: g.value, text: h.status === 'fulfilled' ? h.value : [] };
    ok('nws');
  } catch (e) { fail('nws'); pending.delete('w' + k); }
  emit();
  return S.wx[k];
}
export const wxFor = (p) => S.wx[p.lat.toFixed(3) + ',' + p.lon.toFixed(3)] || null;

export async function ensureWaves(p) {
  const k = p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  if (k in S.waves || pending.has('v' + k)) return; pending.add('v' + k);
  try { S.waves[k] = await waveGrid(p); } catch (e) { S.waves[k] = null; }
  emit();
}
export const wavesFor = (p) => S.waves[p.lat.toFixed(3) + ',' + p.lon.toFixed(3)];

export async function loadOnce() {
  const r = S.ref;
  const tasks = [
    loadModel().then((m) => { S.model = m; S.modelErr = null; }).catch((e) => { S.modelErr = String(e.message || e); }),
    buoy44065().then((b) => { S.buoy = b; }).catch(() => { S.buoy = false; }),
    noaa.windToday(['8518750', '8530973', '8516945']).then((w) => { S.windObs = w; }).catch(() => { S.windObs = false; }), // observed wind before the NWS forecast
    noaa.waterTemp(['8518750', '8516945', '8530973']).then((w) => { S.water = w; }).catch(() => { S.water = false; }),
    nws.alerts(r.lat, r.lon).then((a) => { S.alerts = a; ok('nws'); }).catch(() => { S.alerts = false; }),
    nws.marineZone('ANZ338').then((z) => { S.zone = z; }).catch(() => { S.zone = false; }),
  ];
  await Promise.allSettled(tasks); emit();
}
export function refreshAll() { pending.clear(); loadStations(); loadOnce(); emit(); }

// ---------- area reading ----------
/** Nearest current stations to p within maxNm, nearest first. */
export const stationsNear = (p, maxNm = 1.2) => (S.cst || []).map((s) => ({ s, d: nm(p, s) })).filter((x) => x.d <= maxNm).sort((a, b) => a.d - b.d);
export const nearestTide = (p) => (S.tst || []).map((s) => ({ s, d: nm(p, s) })).sort((a, b) => a.d - b.d)[0] || null;
/** The station whose events drive the Slack chip and tidal charts for the current location. */
export function primaryStation(p = loc()) {
  if (p.kind === 'station') return (S.cst || []).find((s) => s.id === p.id) || null;
  const near = stationsNear(p, 1.5);
  return (near.find((x) => x.s.type === 'H') || near[0] || {}).s || null;
}
export const DAYS_WEATHER = 7, DAYS_TIDE = 14;
export const lastDay = () => DAYS_TIDE;
export const tidalOnly = () => S.day >= DAYS_WEATHER;
export const dayOf = (d) => dayStart(d);
export const inDay = (t) => t >= dayStart() && t < dayStart(S.day + 1);
export const DAYMS = DAY;
