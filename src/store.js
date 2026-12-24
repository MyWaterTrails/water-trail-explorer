// Application state and data loading. UI modules subscribe to 'change' and read state; nothing here touches the DOM.
import { lsGet, lsSet, localMidnight, HOUR, nm, DAY } from './util.js';
import places from './data/places.json';
// Short display names (src/data/displayNames.json) are In review in the App Copy Matrix: not used until approved.
const PLACES = places.map((p) => ({ ...p, officialName: p.name }));
import * as noaa from './data/noaa.js';
import * as nws from './data/nws.js';
import { loadNbm, withNbm } from './data/nbm.js';
import { loadModel } from './data/model.js';
import { waveGrid, buoy44065, openMeteoWaves } from './data/waves.js';

export { PLACES };
export const placeById = Object.fromEntries(PLACES.map((p) => [p.id, p]));

const DEFAULT_LAYERS = { currents: true, data: true, tides: false, spatial: true, launch: true, landing: true };
/* Two access categories (owner approved, Dec 20, 2.7c): Launch & Landing and Shore Stops. Data keeps its finer types;
 * landings and pull-ins both show as Shore Stops. Limits and conditions stay in the place details. */
export const placeCat = (p) => (p.type === 'launch' ? 'launch' : 'landing');
export const placeTypeName = (p) => (p.type === 'launch' ? 'Launch & Landing' : 'Shore Stop');
const refFromPlace = (p) => ({ kind: 'place', id: p.id, name: p.name, sub: `${p.waterway} · ${p.borough}`, lat: p.lat, lon: p.lon });

export const S = {
  sheet: innerWidth < 900 ? 'partial' : 'expanded', // desktop opens with the full panel
  ref: refFromPlace(placeById[lsGet('mwt14-ref', 'pier-4-beach')] || placeById['pier-4-beach']),
  focus: null, // inspected location; null = the reference
  t: null, // null = Now; otherwise ms (a 15-minute step, or an exact published event time)
  exact: false, // false, or the type of the exact published event at t: 'slack' | 'flood' | 'ebb'
  day: 0, // 0 = today, up to 14
  tideView: 'charts', weatherView: 'charts', atmoTab: 'wind',
  layers: { ...DEFAULT_LAYERS, ...lsGet('mwt14-layers4', {}) },
  base: ['standard', 'satellite', 'chart'].includes(lsGet('mwt14-base', 'standard')) ? lsGet('mwt14-base', 'standard') : 'standard', // map selection in Layers (owner approved, Dec 21)
  place: null, // open place overlay
  measure: null, // {to:{lat,lon}} straight-line measurement from the reference launch
  screen: 'explore', // explore | notifications | route | trip | settings
  cgone: {}, // current stations that failed after a retry (harbor model stands in)
  net: { offline: navigator.onLine === false, noaa: null, nws: null, lastOk: 0 },
  // data
  obs: null, obsLatest: {}, cfail: {}, cevFull: {}, currentIndexFailed: false, tideIndexFailed: false, cst: null, cev: {}, cser: {}, tst: null, thl: {}, tser: {}, model: null, modelErr: null,
  wx: {}, waves: {}, mz: {}, wavesAt: {}, mzAt: {}, dload: {}, alertsFor: null, buoy: null, water: null, alerts: null, zone: null,
};
export const DEFAULT_LAYER_STATE = DEFAULT_LAYERS;

const subs = new Set();
let queued = false;
export const on = (fn) => subs.add(fn);
export function emit() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; for (const f of subs) f(S); }); }
export function set(patch) { Object.assign(S, patch); if ('layers' in patch) lsSet('mwt14-layers4', S.layers); if ('base' in patch) lsSet('mwt14-base', S.base); emit(); }

export const loc = () => S.focus || S.ref;
export const isAway = () => !!S.focus;
export const dayStart = (d = S.day) => localMidnight(Date.now(), d);
/** The time shown on the map and in readings. */
export const viewT = () => S.t ?? (S.day === 0 ? Date.now() : dayStart() + 12 * HOUR);
// ---------- network bookkeeping ----------
function ok(src) { S.net[src] = 'ok'; S.net.lastOk = Date.now(); }
function fail(src) { S.net[src] = 'error'; }
addEventListener('offline', () => { S.net.offline = true; emit(); });
addEventListener('online', () => { S.net.offline = false; emit(); refreshAll(); });

// ---------- current stations ----------
const pending = new Set();
export async function loadStations() {
  try { S.cst = await noaa.currentStations(); S.currentIndexFailed = false; ok('noaa'); } catch (e) { S.currentIndexFailed = true; fail('noaa'); }
  try { S.tst = await noaa.tideStations(); S.tideIndexFailed = false; ok('noaa'); } catch (e) { S.tideIndexFailed = true; fail('noaa'); }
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
/** Load state of NOAA predictions for one station and day: 'loading', 'ok' or 'error' (owner rule: loading,
 *  unavailable and none look different). kind is 'c' for currents, 't' for tides. */
export const loadState = (kind, id, from) => S.dload[kind + id + '|' + from];
export async function ensureCurrent(s, from = dayStart(), full = true) {
  const k = s.id + '|' + from + '|' + full, lk = 'c' + s.id + '|' + from;
  if (pending.has(k)) return; pending.add(k);
  if (S.dload[lk] !== 'ok') S.dload[lk] = 'loading';
  try {
    let ev = S.cev[s.id];
    if (full && !S.cevFull[s.id]) { ev = noaa.mergeEvents(ev, await noaa.currentEvents(s)); }
    else if (!full && !S.cevFull[s.id]) ev = noaa.mergeEvents(ev, await noaa.currentEvents(s, from - DAY, 72));
    if (from - Date.now() > 13 * DAY) ev = noaa.mergeEvents(ev, await noaa.currentEvents(s, from - DAY, 72)); // a day past the 16-day list
    const ser = await noaa.currentSeries(s, from);
    S.cser[s.id] = noaa.mergeSeries(S.cser[s.id], ser); S.cev[s.id] = ev; if (full) S.cevFull[s.id] = true;
    delete S.cfail[s.id]; delete S.cgone[s.id]; S.dload[lk] = 'ok'; ok('noaa');
  } catch (e) {
    S.cfail[s.id] = String((e && e.message) || e).slice(0, 120); pending.delete(k);
    if (!retried.has(k)) { retried.add(k); setTimeout(() => ensureCurrent(s, from, full), 8000); }
    else { S.cgone[s.id] = true; if (S.dload[lk] !== 'ok') S.dload[lk] = 'error'; fail('noaa'); }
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
  if (S.dload[k] !== 'ok') S.dload[k] = 'loading';
  try {
    if (!S.thl[id]) S.thl[id] = await noaa.tideHilo(id);
    if (from - Date.now() > 13 * DAY) S.thl[id] = noaa.mergeHilo(S.thl[id], await noaa.tideHilo(id, from - DAY, 72)); // a day past the 16-day list
    S.tser[id] = noaa.mergeSeries(S.tser[id], await noaa.tideSeries(id, from));
    S.dload[k] = 'ok'; ok('noaa');
  } catch (e) { if (S.dload[k] !== 'ok') S.dload[k] = 'error'; fail('noaa'); pending.delete(k); }
  emit();
}
export const tidePred = (id) => (S.thl[id] ? { hilo: S.thl[id], series: S.tser[id] || [] } : null);

// ---------- weather, waves, notices ----------
export async function ensureWx(p) {
  const k = p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  if ((S.wx[k] && Date.now() - S.wx[k].at < FRESH) || pending.has('w' + k)) return S.wx[k]; pending.add('w' + k);
  try {
    const pt = await nws.point(p.lat, p.lon);
    const [g, h] = await Promise.allSettled([nws.grid(pt), nws.hourlyText(pt)]);
    if (g.status !== 'fulfilled') throw g.reason;
    let grid = g.value;
    // hourly rain from the NOAA blend for launches it covers (MWT-050); the NWS grid stays if the blend is missing or old
    if (p.id) { try { grid = withNbm(grid, await loadNbm(), p.id); } catch (e) { /* NWS grid only */ } }
    S.wx[k] = { pt, g: grid, text: h.status === 'fulfilled' ? h.value : [], at: Date.now() };
    ok('nws');
  } catch (e) {
    fail('nws');
    if (S.wx[k]) S.wx[k].at = Date.now() - FRESH + 5 * 60e3; // keep the last forecast shown; try again in 5 minutes
    else retryLater('w' + k, () => ensureWx(p)); // nothing to show yet: try again in 1 minute
  }
  pending.delete('w' + k);
  emit();
  return S.wx[k];
}
export const wxFor = (p) => S.wx[p.lat.toFixed(3) + ',' + p.lon.toFixed(3)] || null;

/** Waves for a place: the Open-Meteo wave model first (owner decision, Dec 19), the NWS grid when it has no values.
 *  The harbor entrance (Outside the harbor) stays on the NWS grid. */
export async function ensureWaves(p, model = true) {
  const k = p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  if ((k in S.waves && Date.now() - (S.wavesAt[k] || 0) < FRESH) || pending.has('v' + k)) return; pending.add('v' + k);
  let om = null;
  if (model) { try { om = await openMeteoWaves(p); } catch (e) { om = null; } }
  try { S.waves[k] = om || (await waveGrid(p)); S.wavesAt[k] = Date.now(); }
  catch (e) { if (S.waves[k]) S.wavesAt[k] = Date.now() - FRESH + 5 * 60e3; else { S.waves[k] = null; S.wavesAt[k] = Date.now(); } } // keep what is shown; retry in 5 minutes
  pending.delete('v' + k);
  emit();
}
export const wavesFor = (p) => S.waves[p.lat.toFixed(3) + ',' + p.lon.toFixed(3)];

/** The NWS marine forecast for the zone that covers a place: {zone:{id,name}, fc:{updated, periods}}, or {zone:null}
 *  where no marine zone covers the water, or null if NWS could not be reached. */
export async function ensureMarine(p) {
  const k = p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  if ((k in S.mz && Date.now() - (S.mzAt[k] || 0) < FRESH) || pending.has('m' + k)) return; pending.add('m' + k);
  try {
    const zone = await nws.coastalZoneAt(p.lat, p.lon);
    S.mz[k] = zone ? { zone, fc: await nws.marineZone(zone.id) } : { zone: null }; S.mzAt[k] = Date.now();
  } catch (e) { if (S.mz[k]) S.mzAt[k] = Date.now() - FRESH + 5 * 60e3; else { S.mz[k] = null; S.mzAt[k] = Date.now(); } }
  pending.delete('m' + k);
  emit();
}
export const marineFor = (p) => S.mz[p.lat.toFixed(3) + ',' + p.lon.toFixed(3)];
/** Where the Outside the harbor view reads the NWS wave forecast: the water at NDBC buoy 44065 (New York Harbor Entrance). */
export const HARBOR_ENTRANCE = { name: 'Harbor entrance', lat: 40.369, lon: -73.703 };

let alertRequest = 0;
const refKey = (r) => (r ? r.id || `${r.lat},${r.lon}` : null);
/** Alerts for the reference launch. A new launch shows Loading; a refresh for the same launch keeps the list shown
 *  until the new one arrives, and keeps it if that request fails (owner: what was shown stays until new data arrives). */
export async function loadAlerts() {
  const request = ++alertRequest, r = S.ref, same = S.alertsFor === refKey(r) && Array.isArray(S.alerts);
  if (!same) { S.alerts = null; emit(); }
  try {
    const alerts = await nws.alerts(r.lat, r.lon, r.kind === 'place' ? [placeById[r.id]?.nwsZone, placeById[r.id]?.nwsMarineZone].filter(Boolean) : []);
    if (request !== alertRequest || r !== S.ref) return;
    S.alerts = alerts; S.alertsFor = refKey(r);
    ok('nws');
  } catch {
    if (request !== alertRequest || r !== S.ref) return;
    if (!same) { S.alerts = false; retryLater('alerts', loadAlerts); } // nothing to show yet: try again in 1 minute
  }
  emit();
}
/** One pending retry per source, 1 minute after a first load fails (the 10-minute refresh is too slow in a storm). */
const retryTimers = {};
function retryLater(key, fn, ms = 60e3) {
  if (retryTimers[key]) return;
  retryTimers[key] = setTimeout(() => { delete retryTimers[key]; fn(); }, ms);
}
/** Try again now: the NWS forecast for the place in view and the alerts. Shown with the could-not-be-loaded messages. */
export function retryNws() {
  const p = loc(), k = p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  for (const key of ['w' + k, 'alerts']) { clearTimeout(retryTimers[key]); delete retryTimers[key]; }
  if (S.net.nws === 'error') S.net.nws = null; // show Loading while it tries
  if (S.alerts === false) S.alerts = null;
  if (S.wx[k]) S.wx[k].at = 0;
  emit(); ensureWx(p); loadAlerts();
}

export async function loadOnce() {
  const tasks = [
    loadModel().then((m) => { S.model = m; S.modelErr = null; }).catch((e) => { S.modelErr = String(e.message || e); }),
    buoy44065().then((b) => { S.buoy = b; }).catch(() => { S.buoy = false; }),
    loadWindObs(),
    noaa.waterTemp(['8518750', '8516945', '8530973']).then((w) => { S.water = w; }).catch(() => { S.water = false; }),
    loadAlerts(),
    nws.marineZone('ANZ338').then((z) => { S.zone = z; }).catch(() => { S.zone = false; }),
  ];
  await Promise.allSettled(tasks); emit();
}
// ---------- observed wind (owner decisions, Dec 19) ----------
// Past hours of today show measured wind. First choice: the nearest NOAA station on the water that is reporting
// (wind and gust every 6 minutes). If none within 15 nmi is reporting: NWS LaGuardia, then JFK. Testing: ?obs=airport
// skips the NOAA stations, to show the fallback.
const WIND_NOAA = [{ id: '8518750', name: 'The Battery', lat: 40.7006, lon: -74.0142 }, { id: '8530973', name: 'Robbins Reef', lat: 40.6584, lon: -74.0647 },
  { id: '8531680', name: 'Sandy Hook', lat: 40.4669, lon: -74.0094 }, { id: '8516945', name: 'Kings Point', lat: 40.8103, lon: -73.7649 }];
const WIND_NWS = [{ id: 'KLGA', name: 'LaGuardia Airport', lat: 40.7792, lon: -73.88 }, { id: 'KJFK', name: 'JFK Airport', lat: 40.6386, lon: -73.7622 }];
export async function loadWindObs(p = S.ref) {
  const force = new URLSearchParams(location.search).get('obs') === 'airport', near = (a, b) => nm(p, a) - nm(p, b);
  const water = force ? [] : WIND_NOAA.filter((st) => nm(p, st) <= 15).sort(near);
  let r = null, tried = force ? [] : [];
  try { if (water.length) { const w = await noaa.windToday(water.map((x) => x.id)); tried = (w && w.tried) || []; if (w && w.rows) { const st = water.find((x) => x.id === w.id); r = { ...w, name: st.name, station: st }; } } } catch (e) { /* fall through */ }
  if (!r) for (const st of [...WIND_NWS].sort(near)) { try { const w = await nws.stationWind(st.id, dayStart(0) - HOUR); if (w) { r = { ...w, name: st.name, station: st }; break; } } catch (e) { /* next */ } }
  // measured temperature for today's early hours, nearest NWS station (LaGuardia or JFK)
  for (const st of [...WIND_NWS].sort(near)) { try { const tt = await nws.stationTemps(st.id, dayStart(0)); if (tt) { S.tempObs = { ...tt, name: st.name, dist: nm(p, st) }; break; } } catch (e) { /* next */ } }
  S.windObs = r ? { ...r, dist: nm(p, r.station), notReporting: tried.map((id) => (WIND_NOAA.find((x) => x.id === id) || {}).name).filter(Boolean), forced: force } : false;
  emit();
}
export function refreshAll() {
  // Keep in-flight forecast requests deduplicated across reconnects.
  for (const key of pending) if (!key.startsWith('w')) pending.delete(key);
  loadedAt = Date.now();
  loadStations(); loadOnce();
  refreshPlace();
  emit();
}
/** Forecasts for the place in view that age: weather, waves (here and at the harbor entrance) and the NWS harbor
 *  forecast. Each loader fetches again only when its data is older than FRESH and keeps what is shown meanwhile. */
function refreshPlace() { const p = loc(); ensureWx(p); ensureWaves(p); ensureWaves(HARBOR_ENTRANCE, false); ensureMarine(p); }
// Stale data (owner feedback, Dec 19: a page left open showed an old forecast): weather and observations older than
// FRESH are reloaded when the app comes back to the front, and every 10 minutes while it is open. What was shown stays
// on screen until the new data arrives; each source keeps its own "updated" time.
const FRESH = 30 * 60e3; let loadedAt = Date.now();
export function refreshIfStale() {
  if (Date.now() - loadedAt >= FRESH) return refreshAll();
  // The selected location may have an older forecast than the global refresh.
  refreshPlace();
  emit();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshIfStale(); });
addEventListener('pageshow', (e) => { if (e.persisted) refreshIfStale(); });
setInterval(() => { if (document.visibilityState === 'visible') refreshIfStale(); }, 10 * 60e3);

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
export const DAYS_WEATHER = 7, DAYS_TIDE = 365; // tides and currents 12 months ahead (owner decision, Dec 18)
export const tidalOnly = () => S.day >= DAYS_WEATHER;
