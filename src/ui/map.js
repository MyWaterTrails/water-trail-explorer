// MapLibre map: OpenFreeMap basemap restyled to the MWT marine palette, current arrows (Option C), Slack markers,
// event-only station squares, tide stations, places by type, the reference, a tapped water point, spatial currents
// (harbor model vectors, a symbol layer) and the straight-line measurement.
import { S, set, PLACES, pred, ensureCurrent, viewT, primaryStation, dayStart } from '../store.js';
import { currentAt, slackName } from '../data/noaa.js';
import { modelAt } from '../data/model.js';
import { arrowG, slackBar, tideSquare, ARROW_PTS, BAR_PTS } from '../icons.js';
import { esc, card, nm, shortName } from '../util.js';

let map = null, ready = false, userMoved = false;
const markers = { model: new Map(), cur: new Map(), tide: new Map(), data: new Map(), place: new Map(), water: null };
const handlers = {};
export const getMap = () => map;
export const onMap = (name, fn) => { handlers[name] = fn; };

function restyle() {
  for (const l of map.getStyle().layers || []) {
    const src = l['source-layer'] || '', id = l.id.toLowerCase(), paint = {}, layout = {};
    if (l.type === 'background') paint['background-color'] = '#E5EAE5';
    if (l.type === 'fill' && src === 'water') paint['fill-color'] = '#306686';
    if (l.type === 'line' && src === 'waterway') paint['line-color'] = '#306686';
    if (l.type === 'fill' && src === 'building') { paint['fill-color'] = '#D0D9D7'; paint['fill-outline-color'] = '#C3CFCC'; }
    if (l.type === 'fill-extrusion') layout.visibility = 'none';
    if (l.type === 'fill' && (src === 'park' || (src === 'landcover' && /grass|wood|forest|park/.test(id)))) paint['fill-color'] = '#C4D9C0';
    if (l.type === 'line' && src === 'transportation' && /road|bridge|street|highway/.test(id)) paint['line-color'] = /casing|outline/.test(id) ? '#C3CECA' : '#FFFFFF';
    if (l.type === 'symbol') {
      if (src === 'poi' || src === 'housenumber') layout.visibility = 'none';
      // water names sit on the water colour itself, so a light halo reads as a stroke; keep the halo the water colour
      if (src === 'water_name' || src === 'waterway') { paint['text-color'] = '#E4F1F5'; paint['text-halo-color'] = '#306686'; paint['text-halo-width'] = 1; paint['text-halo-blur'] = 0; }
      else if (src === 'place' || src === 'transportation_name') { paint['text-color'] = '#4F636B'; paint['text-halo-color'] = '#F7F7F2'; paint['text-halo-width'] = 1.1; }
    }
    for (const [k, v] of Object.entries(paint)) try { map.setPaintProperty(l.id, k, v); } catch (e) {}
    for (const [k, v] of Object.entries(layout)) try { map.setLayoutProperty(l.id, k, v); } catch (e) {}
  }
}

function supArrowImage() {
  const c = document.createElement('canvas'), n = 40; c.width = c.height = n; const x = c.getContext('2d');
  x.strokeStyle = '#DCE6E6'; x.fillStyle = '#DCE6E6'; x.lineWidth = 3.5; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(20, 34); x.lineTo(20, 12); x.stroke();
  x.beginPath(); x.moveTo(12, 16); x.lineTo(20, 6); x.lineTo(28, 16); x.closePath(); x.fill();
  return x.getImageData(0, 0, n, n);
}

export function initMap(status) {
  if (!window.maplibregl) { status('The map library could not load. Conditions below still work.'); return; }
  const r = S.ref;
  map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty', center: [r.lon, r.lat], zoom: 13.6, minZoom: 10, maxZoom: 18, attributionControl: { compact: true }, pitchWithRotate: false, touchPitch: false });
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 72, unit: 'nautical' }), 'bottom-left');
  const timer = setTimeout(() => { if (!ready) status('Map tiles did not load. Check the connection; conditions below still work.'); }, 15000);
  map.on('error', (e) => { if (!ready) status('Map tiles could not be retrieved. Check the connection; conditions below still work.'); });
  map.on('load', () => {
    clearTimeout(timer); ready = true; status(null); restyle();
    map.addImage('mwt-sup', supArrowImage(), { pixelRatio: 2 });
    map.addSource('sup', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'sup', type: 'symbol', source: 'sup', layout: { 'icon-image': 'mwt-sup', 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-size': 0.9 }, paint: { 'icon-opacity': ['coalesce', ['get', 'op'], 0.9] } });
    map.addSource('measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'measure', type: 'line', source: 'measure', paint: { 'line-color': '#B8F35D', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
    renderMap(); loadVisible();
  });
  map.on('rotate', () => { orient(); handlers.rotate && handlers.rotate(map.getBearing()); });
  map.on('move', declutter);
  let recheck = 0;
  map.on('idle', () => {
    placeOnWater(); declutter(); supSoon();
    // a second look once the last tiles can be queried: arrows placed against coarser tiles are moved if now on land
    clearTimeout(recheck); recheck = setTimeout(() => { placeOnWater(); declutter(); }, 900);
  }); // tiles drawn: put stations on the water
  map.on('dragstart', () => { userMoved = true; }); map.on('zoomstart', (e) => { if (e.originalEvent) userMoved = true; });
  map.on('moveend', () => { loadVisible(); handlers.moved && handlers.moved(); });
  map.on('click', (e) => { if (e.originalEvent.__mk) return; handlers.water && handlers.water({ lat: e.lngLat.lat, lon: e.lngLat.lng }); });
}

/** Load predictions for current stations in view, nearest the center first. */
function loadVisible() {
  if (!map || !S.cst || !S.layers.currents) return;
  const b = map.getBounds(), c = map.getCenter();
  const vis = S.cst.filter((s) => b.contains([s.lon, s.lat]) && !pred(s)).sort((a, z) => nm({ lat: c.lat, lon: c.lng }, a) - nm({ lat: c.lat, lon: c.lng }, z)).slice(0, 30);
  queue = vis.concat(queue.filter((s) => !vis.includes(s))); pump();
}
// As in the earlier Explorer: at most 4 NOAA requests in flight, nearest the centre first.
// Firing them all at once let NOAA / the browser drop most of them, so only one station appeared.
let queue = [], active = 0;
function pump() {
  while (active < 4 && queue.length) {
    const s = queue.shift(); if (pred(s)) continue;
    active++; ensureCurrent(s, dayStart(), false).finally(() => { active--; pump(); });
  }
}
let loadedFor = '';

function mk(cls, html, label, onClick) {
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'mk ' + cls; el.innerHTML = html; el.setAttribute('aria-label', label);
  el.addEventListener('click', (e) => { e.stopPropagation(); onClick && onClick(); });
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
  return el;
}
function upsert(store, key, lngLat, build) {
  let m = store.get(key);
  if (!m) { m = new maplibregl.Marker({ element: build(), anchor: 'center', rotationAlignment: 'viewport', pitchAlignment: 'viewport' }).setLngLat(lngLat).addTo(map); m._orig = lngLat; store.set(key, m); }
  return m;
}
function drop(store, keep) { for (const [k, m] of store) if (!keep.has(k)) { m.remove(); store.delete(k); } }

export function renderMap() {
  const lk = (S.cst ? S.cst.length : 0) + '|' + S.day; if (ready && S.cst && lk !== loadedFor) { loadedFor = lk; loadVisible(); }
  if (!map || !ready) return;
  const T = viewT(), L = S.layers, focusSt = primaryStation(), sel = S.focus;
  // current stations
  const keepC = new Set();
  if (L.currents && S.cst) for (const s of S.cst) {
    const p = pred(s), nmS = shortName(s.name);
    if (!p) continue; // shown once NOAA's prediction has loaded (a loading/unavailable marker is a proposal awaiting review)
    const c = currentAt(s, p, T);
    if (!c) continue; // no speed for this time: nothing shown, never a placeholder (owner decision, Dec 17)
    keepC.add(s.id);
    const m = upsert(markers.cur, s.id, [s.lon, s.lat], () => mk('cur', '', nmS, () => handlers.station && handlers.station(s)));
    const el = m.getElement();
    let html, label, size = 32;
    if (c.type === 'slack') {
      size = 32;
      html = `<span class="arw" data-dir="${c.dir ?? 0}" data-shape="bar">${slackBar}</span><span class="lbl">Slack</span>`;
      label = `${nmS}: ${slackName(p.events, c.event)}${c.event ? ', NOAA published time' : ', estimated'}`;
    } else {
      size = Math.round(32 + 14 * Math.min(1, c.kt / 3.5)); // 32 px at slack-ish speeds up to 46 px at 3.5 kt and over (owner decision, Dec 17)
      const sp = (c.kt < 0.05 ? '<0.1' : c.kt.toFixed(1)) + ' kt';
      html = `<span class="arw" data-dir="${c.dir}" data-shape="arrow">${arrowG}</span><span class="lbl">${c.estimated ? '≈' : ''}${sp}</span>`;
      label = `${nmS}: ${c.type} ${c.estimated ? 'about ' : ''}${c.kt.toFixed(1)} knots toward ${card(c.dir)}, ${c.source === 'table3' ? 'estimated between NOAA published times' : 'NOAA prediction'}`;
    }
    el.style.setProperty('--s', size + 'px');
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    // classList, never className: MapLibre's own marker classes position the element (replacing them stacked every
    // arrow after the first off screen, the cause of "only one arrow")
    el.classList.toggle('sel', !!(sel && sel.kind === 'station' && sel.id === s.id));
    el.dataset.h = s.type === 'H' ? 1 : 0; el.dataset.focus = focusSt && focusSt.id === s.id ? 1 : 0;
    el.setAttribute('aria-label', label);
  }
  drop(markers.cur, keepC);
  // tide stations
  const keepT = new Set(), obsIds = new Set(L.data && S.obs ? S.obs.map((o) => o.id) : []);
  if (L.tides && S.tst) for (const t of S.tst) {
    if (obsIds.has(t.id)) continue; // the data station marker covers this location; its details link to Tide Height
    keepT.add(t.id);
    upsert(markers.tide, t.id, [t.lon, t.lat], () => mk('tide', tideSquare, `NOAA tide station ${t.name}. Tide Height`, () => handlers.tide && handlers.tide(t)));
  }
  drop(markers.tide, keepT);
  // NOAA observation (data) stations: Actual readings
  const keepD = new Set();
  if (L.data && S.obs) for (const o of S.obs) {
    keepD.add(o.id);
    const kinds = [o.wl && 'water level', (o.wl || o.met) && 'weather', o.cur && 'measured current'].filter(Boolean).join(', ');
    upsert(markers.data, o.id, [o.lon, o.lat], () => mk('data', '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M6.5 6.5a7.8 7.8 0 0 0 0 11M17.5 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>', `NOAA data station ${o.name}: ${kinds}. Latest readings`, () => handlers.data && handlers.data(o)));
  }
  drop(markers.data, keepD);
  // places: by layer, plus the reference always
  const keepP = new Set();
  for (const p of PLACES) {
    const isRef = S.ref.id === p.id; // reference saved by older builds may lack 'kind'
    if (!isRef && !L[p.type]) continue;
    keepP.add(p.id);
    const typeName = p.type === 'launch' ? 'Launch' : p.type === 'pullin' ? 'Pull-in' : 'Landing';
    const m = upsert(markers.place, p.id, [p.lon, p.lat], () => mk('place ' + p.type, `<i></i><span class="lbl">${esc(p.name)}</span>`, `${p.name}, ${typeName}`, () => handlers.place && handlers.place(p)));
    const el = m.getElement();
    el.classList.toggle('ref', isRef);
    el.querySelector('.lbl').hidden = !isRef && !(S.place && S.place.id === p.id) && map.getZoom() < 14.5;
    el.setAttribute('aria-label', `${p.name}, ${typeName}${isRef ? ', your reference launch' : ''}`);
  }
  drop(markers.place, keepP);
  // tapped water point
  syncWaterRing();
  // measurement
  const ms = map.getSource('measure');
  if (ms) ms.setData({ type: 'FeatureCollection', features: S.measure && S.measure.to ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[S.ref.lon, S.ref.lat], [S.measure.to.lon, S.measure.to.lat]] } }] : [] });
  refreshModelValues(); orient(); declutter(); supSoon();
}
let supT = null;
const supSoon = () => { clearTimeout(supT); supT = setTimeout(() => { placeOnWater(); declutter(); drawModelArrows(); drawSpatial(); }, 250); };

/** Harbor model arrows (owner decision, Dec 17): where NOAA has no current station within 0.75 nmi (Buttermilk
 *  Channel, the Brooklyn piers), or a station failed to load after a retry, an arrow from NOAA's harbor model
 *  (NYOFS) fills the gap. Same style as station arrows; the badge shows ≈ and the tap card names the source.
 *  Spaced about 110 px apart on screen, none at under 0.1 kt, none outside the model run's time range. */
/** A tapped model arrow carries the ring itself; open water, or a model arrow no longer drawn after a pan, gets a ring
 *  of its own (owner decision, Dec 18: one ring for all). */
function syncWaterRing() {
  const sel = S.focus;
  if (sel && sel.kind === 'water' && !(sel.model && markers.model.has(sel.model))) {
    if (!markers.water) markers.water = new maplibregl.Marker({ element: mk('water', '<i></i>', 'Selected water point', null), anchor: 'center' }).setLngLat([sel.lon, sel.lat]).addTo(map);
    else markers.water.setLngLat([sel.lon, sel.lat]);
  } else if (markers.water) { markers.water.remove(); markers.water = null; }
}
/** Model arrows sit on a fixed, nested grid of NOAA harbor model cells (owner feedback, Dec 18: arrows jumped or
 *  vanished on zoom). Level 0 = squares of about 1.5 km (about 105 px at zoom 12); each level halves the square. A cell
 *  picked at a level stays picked at every closer zoom, so an arrow never moves when zooming in, it only gains
 *  neighbours. Cells within 0.75 nmi of a live NOAA current station are left to the station. */
const MODEL_LEVEL0_M = 1520, MODEL_LEVELS = 6;
let modelRank = null, modelRankKey = '';
function rankModel(M, live) {
  const key = M.cells.length + '|' + live.map((s) => s.id).join(',');
  if (modelRank && modelRankKey === key) return modelRank;
  const kx = 111320 * Math.cos((40.7 * Math.PI) / 180), ky = 111320, rank = new Uint8Array(M.cells.length).fill(255);
  const ok = M.cells.map((c) => !live.some((st) => Math.abs(st.lat - c.lat) < 0.02 && nm(st, c) < 0.75));
  const picked = []; // [x, y] in metres of cells already chosen at this or a coarser level
  for (let L = 0; L < MODEL_LEVELS; L++) {
    const size = MODEL_LEVEL0_M / 2 ** L, minGap = size * 0.75, sq = new Map();
    M.cells.forEach((c, i) => {
      if (!ok[i]) return;
      const x = c.lon * kx, y = c.lat * ky, k = Math.floor(x / size) + ':' + Math.floor(y / size);
      const d = Math.hypot(x - (Math.floor(x / size) + 0.5) * size, y - (Math.floor(y / size) + 0.5) * size);
      const o = sq.get(k) || { has: false, cand: [] }; sq.set(k, o);
      if (rank[i] <= L) o.has = true; else o.cand.push({ i, x, y, d });
    });
    // one cell per square, nearest its centre, but never closer than 3/4 of a square to an arrow already placed
    for (const o of sq.values()) {
      if (o.has) continue;
      for (const c of o.cand.sort((a, b) => a.d - b.d)) {
        if (picked.some(([px, py]) => Math.hypot(px - c.x, py - c.y) < minGap)) continue;
        rank[c.i] = L; picked.push([c.x, c.y]); break;
      }
    }
  }
  modelRank = rank; modelRankKey = key; return rank;
}
/** Arrow, badge and label for one model arrow at the slider time; under 0.1 kt it rests hidden until the flow returns. */
function paintModel(m, i, T) {
  const el = m.getElement(), v = modelAt(S.model, i, T), id = 'm' + i;
  el.classList.toggle('still', !v || v.kt < 0.1); if (!v || v.kt < 0.1) return;
  const size = Math.round(32 + 14 * Math.min(1, v.kt / 3.5));
  const html = `<span class="arw" data-dir="${v.dir}" data-shape="arrow">${arrowG}</span><span class="lbl">≈${v.kt.toFixed(1)} kt</span>`;
  el.style.setProperty('--s', size + 'px'); el.classList.toggle('sel', !!(S.focus && S.focus.model === id));
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.setAttribute('aria-label', `NOAA harbor model: about ${v.kt.toFixed(1)} knots toward ${card(v.dir)}, estimate`);
}
/** Model arrows sit on their model cell, nudged up to 90 px so the arrow and badge keep SHORE_PX of clear water from
 *  shore and piers; with no clear spot they stay on the cell (never dropped). Judged again at each zoom step, and
 *  until the map's tiles have loaded. */
function placeModelOnWater(probe, loaded) {
  const z = map.getZoom(), placed = [];
  const free = (x, y) => !placed.some((o) => Math.abs(o.x - x) < 60 && Math.abs(o.y - y) < 56);
  for (const m of markers.model.values()) {
    const el = m.getElement(); if (!el._cell) continue; el._mk = m;
    const now = map.project(m.getLngLat()), tier = +(el.dataset.tier || 0);
    // placed at this zoom step and still clear as drawn now: leave it (no jitter)
    if (el.dataset.wz && Math.abs(z - +el.dataset.wz) < 0.75 && (el.classList.contains('tight') || (tier === 0 && clearAt(probe, footprint(el, now, 0), now.x, now.y)))) { placed.push(now); continue; } // a tighter fit is looked at again
    const q = map.project(el._cell), at = findSpot(probe, el, q, el._cell[1], SEARCH_M, free);
    const pt = at || q, ll = map.unproject([pt.x, pt.y]); m.setLngLat([ll.lng, ll.lat]); placed.push(pt);
    el.dataset.tier = at ? at.tier : 2; el.classList.toggle('tight', !at);
    if (loaded) el.dataset.wz = z.toFixed(2);
  }
}
/** Live while scrubbing: model arrows and spatial arrows follow the slider without waiting for the map to settle. */
function refreshModelValues() {
  if (!map || !S.model) return;
  const T = viewT();
  for (const [id, m] of markers.model) paintModel(m, +id.slice(1), T);
  refreshSpatial(T);
  orient();
}
function drawModelArrows() {
  const keep = new Set();
  if (map && S.layers.currents && S.model && S.cst) {
    const T = viewT(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, z = map.getZoom();
    const rank = rankModel(S.model, S.cst.filter((st) => !S.cgone[st.id]));
    const level = Math.max(0, Math.min(MODEL_LEVELS - 1, Math.round(z - 12)));
    S.model.cells.forEach((cell, i) => {
      if (rank[i] > level) return;
      const q = map.project([cell.lon, cell.lat]); if (q.x < -40 || q.y < -40 || q.x > W + 40 || q.y > H + 40) return;
      const id = 'm' + i; keep.add(id);
      const m = upsert(markers.model, id, [cell.lon, cell.lat], () => mk('cur model', '', 'Harbor model', () => handlers.water && handlers.water({ lat: cell.lat, lon: cell.lon, model: id })));
      const el = m.getElement(); el.dataset.mid = id; el._cell = [cell.lon, cell.lat];
      paintModel(m, i, T); // drawn first, so its placement measures the real arrow and badge
    });
  }
  drop(markers.model, keep);
  if (map && S.model) placeModelOnWater(waterProbe(), map.areTilesLoaded());
  if (map) syncWaterRing();
  orient();
}

/** Spatial currents (owner decisions, Dec 18): fixed-size direction arrows, like particles, filling open water. Not tied
 *  to speed; they replace the small green supporting arrows. Formula:
 *  1. Zoomed out (below 12.5): none; the primary arrows carry the picture.
 *  2. Default (12.5 to 14): a staggered grid every 72 px, kept 90 px clear of primary arrows, so they fill the gaps
 *     between stations; slightly faded.
 *  3. Zoomed in (14 and closer): every 48 px, kept 48 px clear, fully visible, wrapping around a single station arrow.
 *  4. A point is used only if it and 4 points 9 px around it are water on the basemap, with no pier or building on top.
 *  5. Direction is blended from the surrounding NOAA harbor model cells (east and north parts, bilinear); at least 2 of
 *     the 4 must have data, so nothing is drawn beyond the model's coverage. None under 0.1 kt (no real direction).
 *  6. Off speed badges, 26 px clear of pins and station markers, out from under the map buttons, at most 90. */
const SPATIAL = { minZoom: 12.5, mid: { gap: 72, clear: 90, op: 0.7 }, near: { gap: 48, clear: 48, op: 0.95 }, ring: 9, minKt: 0.1, clearPin: 26, max: 90 };
function modelBlend(M, lat, lon, T) {
  const g = M.g, fr = (lat - g.oy) / g.dy, fc = (lon - g.ox) / g.dx, r0 = Math.floor(fr), c0 = Math.floor(fc);
  let u = 0, v = 0, w = 0, n = 0;
  for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const i = M.idx.get((r0 + dr) * g.nx + (c0 + dc)); if (i == null) continue;
    const m = modelAt(M, i, T); if (!m) continue;
    const wt = (dr ? fr - r0 : 1 - (fr - r0)) * (dc ? fc - c0 : 1 - (fc - c0)) + 1e-6, a = (m.dir * Math.PI) / 180;
    u += wt * m.kt * Math.sin(a); v += wt * m.kt * Math.cos(a); w += wt; n++;
  }
  if (n < 2) return null;
  u /= w; v /= w; return { kt: Math.hypot(u, v), dir: ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360 };
}
let spatialCount = 0, spatialSig = '', spatialPts = [];
function refreshSpatial(T) {
  const src = map && map.getSource('sup'); if (!src || !spatialPts.length || !S.layers.spatial) return;
  const feats = [];
  for (const p of spatialPts) { const v = modelBlend(S.model, p.lat, p.lng, T); if (v && v.kt >= SPATIAL.minKt) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { dir: v.dir, op: p.op } }); }
  spatialCount = feats.length; spatialSig = ''; src.setData({ type: 'FeatureCollection', features: feats });
}
function drawSpatial() {
  const src = map && map.getSource('sup'); if (!src) return;
  const feats = [], pts = [];
  if (S.layers.spatial && S.model && map.getZoom() >= SPATIAL.minZoom) {
    const ids = waterIds(), T = viewT(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, z = map.getZoom();
    const tier = z >= 14 ? SPATIAL.near : SPATIAL.mid, gap = tier.gap, rowH = gap * 0.866;
    const probe = waterProbe(), wetAt = (x, y) => probe(x, y) === true;
    const arrows = [], pins = [];
    for (const m of [...markers.cur.values(), ...markers.model.values()]) { const e = m.getElement(); if (e.classList.contains('off') || e.classList.contains('still')) continue; const p = map.project(m.getLngLat()); const l = e.querySelector('.lbl'); arrows.push({ p, badge: l && !e.classList.contains('compact') ? l.getBoundingClientRect() : null }); }
    for (const st of [markers.tide, markers.data, markers.place]) for (const m of st.values()) { if (m.getElement().classList.contains('yield')) continue; pins.push(map.project(m.getLngLat())); }
    const box = map.getContainer().getBoundingClientRect();
    let row = 0;
    for (let y = gap / 2; y < H && feats.length < SPATIAL.max; y += rowH, row++) {
      for (let x = (row % 2 ? gap : gap / 2); x < W && feats.length < SPATIAL.max; x += gap) {
        if (x > W - 64 && y < 230) continue; // under the map buttons
        if (arrows.some((a) => Math.hypot(a.p.x - x, a.p.y - y) < tier.clear || (a.badge && x > a.badge.left - box.left - 10 && x < a.badge.right - box.left + 10 && y > a.badge.top - box.top - 10 && y < a.badge.bottom - box.top + 10))) continue;
        if (pins.some((q) => Math.hypot(q.x - x, q.y - y) < SPATIAL.clearPin)) continue;
        const R = SPATIAL.ring; if (!wetAt(x, y) || !wetAt(x + R, y) || !wetAt(x - R, y) || !wetAt(x, y + R) || !wetAt(x, y - R)) continue;
        const ll = map.unproject([x, y]), v = modelBlend(S.model, ll.lat, ll.lng, T); if (!v) continue;
        pts.push({ lng: ll.lng, lat: ll.lat, op: tier.op }); if (v.kt < SPATIAL.minKt) continue;
        feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] }, properties: { dir: v.dir, op: tier.op } });
      }
    }
  }
  spatialPts = pts;
  spatialCount = feats.length;
  const sig = feats.map((f) => f.geometry.coordinates.map((n) => n.toFixed(5)).join(',') + ':' + Math.round(f.properties.dir)).join('|');
  if (sig !== spatialSig) { spatialSig = sig; src.setData({ type: 'FeatureCollection', features: feats }); } // no redraw loop on idle
}

let waterState = 'not run yet';
export const markerCount = (k) => [...(markers[k] || new Map()).values()].filter((m) => !m.getElement().classList.contains('off')).length;
export const markerShown = (id) => { const m = markers.cur.get(id); return !!m && !m.getElement().classList.contains('off'); };
export const waterCheck = () => `${waterState} · spatial arrows ${spatialCount}`;

/** Arrows point TO the flow direction relative to geographic north while the map rotates. */
function orient() {
  const b = map ? map.getBearing() : 0;
  for (const [, m] of [...markers.cur, ...markers.model]) {
    const el = m.getElement(), a = el.querySelector('.arw'); if (!a) continue;
    const r = +a.dataset.dir - b, size = parseFloat(el.style.getPropertyValue('--s')) || 32;
    a.style.transform = `rotate(${r}deg)`;
    // badge 3 px below the lowest point of the rotated shape
    const rad = (r * Math.PI) / 180, pts = a.dataset.shape === 'bar' ? BAR_PTS : ARROW_PTS;
    const low = Math.max(...pts.map(([x, y]) => x * Math.sin(rad) + y * Math.cos(rad)));
    const l = el.querySelector('.lbl'); if (l) l.style.top = `${size / 2 + (low * size) / 36 + 3}px`;
  }
}

/** Screen-space declutter for current markers: selected, then the dock's station, then harmonic stations win. */
function declutter() {
  if (!map) return;
  const placed = [], list = [...markers.cur.values()].map((m) => ({ m, el: m.getElement(), p: map.project(m.getLngLat()) }));
  list.sort((a, z) => (z.el.classList.contains('sel') - a.el.classList.contains('sel')) || (+z.el.dataset.focus - +a.el.dataset.focus) || (+z.el.dataset.h - +a.el.dataset.h));
  const W = map.getContainer().clientWidth;
  // Station arrows are never hidden, badge included; when crowded they may touch or overlap, as in DeepZoom (owner
  // decision, Dec 18). Higher-priority arrows draw on top. Model arrows (fill-ins) give way instead.
  list.forEach((o, i) => { o.el.classList.remove('off'); o.el.style.zIndex = String(100 - Math.min(i, 99)); placed.push({ ...o.p, w: 64, h: 76 }); });
  for (const [, m] of markers.model) {
    const el = m.getElement(); if (el.classList.contains('sel')) { el.classList.remove('off'); continue; }
    const p = map.project(m.getLngLat());
    el.classList.toggle('off', placed.some((q) => Math.abs(q.x - p.x) < 48 && Math.abs(q.y - p.y) < 56));
  }
  // tide and data markers give way where they would cover a current arrow or its speed badge
  for (const set of [markers.tide, markers.data]) for (const [, m] of set) {
    const el = m.getElement(); if (el.classList.contains('sel')) continue;
    const off = m.getOffset ? m.getOffset() : { x: 0, y: 0 }, p = map.project(m.getLngLat()), x = p.x + (off.x || 0), y = p.y + (off.y || 0);
    const hit = placed.some((q) => Math.abs(q.x - x) < (q.w + 24) / 2 && y > q.y - q.h / 2 - 12 && y < q.y + q.h / 2 + 12);
    el.classList.toggle('yield', hit);
  }
}

/** Tide and data stations measure water, but NOAA lists many with rounded coordinates or on a pier or seawall, which
 *  falls on land at this map's detail. Each one is drawn on the nearest water the map shows; it is never hidden
 *  (owner decision, Dec 17). The search is in metres on the ground, so a station stays put across zoom levels, and
 *  only stations on screen are judged (the map can only test water it has drawn). Data always uses NOAA's position. */
const waterIds = () => (map.getStyle().layers || []).filter((l) => (l['source-layer'] === 'water' || l['source-layer'] === 'waterway') && l.type !== 'symbol').map((l) => l.id);
function placeOnWater() {
  if (!map) return;
  const ids = waterIds(); if (!ids.length) { waterState = 'no water layer in the basemap: stations at NOAA positions'; return; }
  const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, z = map.getZoom();
  const wet = waterProbe(), loaded = map.areTilesLoaded();
  // the whole marker must sit on water: current arrows check the arrow and their speed badge (owner decision, Dec 18)
  let moved = 0, kept = 0, same = 0;
  for (const m of [...markers.cur.values(), ...markers.tide.values(), ...markers.data.values()]) {
    const el = m.getElement(), orig = m._orig; if (!orig) continue;
    const shape = (el.style.getPropertyValue('--s') || '') + (el.querySelector('[data-shape]') || { dataset: {} }).dataset.shape;
    const p = map.project(orig); if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) continue; // judged once it is on screen
    el._mk = m;
    const nowAt = map.project(m.getLngLat()), tier = +(el.dataset.tier || 0);
    // placed at this zoom, size and shape, and still clear as drawn now: leave it
    if (el.dataset.wz && Math.abs(z - +el.dataset.wz) < 0.75 && el.dataset.ws === shape && (el.dataset.kept || (tier === 0 && clearAt(wet, footprint(el, nowAt, 0), nowAt.x, nowAt.y)))) continue; // a tighter fit is looked at again
    const spot = findSpot(wet, el, p, orig[1], el.classList.contains('cur') ? SEARCH_M : 2000);
    let at;
    if (spot && spot.x === p.x && spot.y === p.y) { at = orig; same++; }
    else if (spot) { const ll = map.unproject([spot.x, spot.y]); at = [ll.lng, ll.lat]; moved++; }
    if (spot) { el.dataset.tier = spot.tier; delete el.dataset.kept; } else { at = orig; kept++; el.dataset.kept = '1'; } // none nearby: NOAA's own position, never hidden
    m.setLngLat(at); if (loaded) { el.dataset.wz = z.toFixed(2); el.dataset.ws = shape; } // judged again once tiles are in
  }
  placeModelOnWater(wet, loaded);
  waterState = `on screen this pass: ${same} already on water, ${moved} moved to the nearest water, ${kept} at NOAA position (no water found)`;
}
/** Land drawn over the water: piers (hatched transportation areas), buildings, sand and airport areas. The water polygon
 *  runs under piers, so water alone is not enough (owner feedback, Dec 18: arrows on the Brooklyn piers). */
const landIds = () => (map.getStyle().layers || []).filter((l) => l.type !== 'symbol' && (l['source-layer'] === 'building' || l['source-layer'] === 'aeroway' || l['source-layer'] === 'landcover' || (l['source-layer'] === 'transportation' && l.type === 'fill'))).map((l) => l.id);
const isLand = (f) => f.sourceLayer !== 'water' && f.sourceLayer !== 'waterway';
/** One pass of water tests: true where the map shows water and no pier or building on top, null off screen.
 *  Results are cached on a 2 px grid for the pass. */
function waterProbe() {
  const ids = [...waterIds(), ...landIds()], W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, memo = new Map();
  if (!ids.length) return () => true;
  return (x, y) => {
    if (x < 3 || y < 3 || x > W - 3 || y > H - 3) return null;
    const k = ((x / 2) | 0) * 100000 + ((y / 2) | 0); if (memo.has(k)) return memo.get(k);
    // the point itself: plain land is the map's background, not a feature, so a box at the shore would still find water
    let r; try { const fs = map.queryRenderedFeatures([x, y], { layers: ids }); r = fs.some((f) => !isLand(f)) && !fs.some(isLand); } catch (e) { r = true; }
    memo.set(k, r); return r;
  };
}
const SHORE_PX = 8; // clear water kept around every arrow and its speed badge
/** Offsets from the marker's map point that must be water: for current arrows, the drawn arrow (as a disc, since it
 *  rotates) and the speed badge as drawn, each with SHORE_PX of water around it. Other markers: their centre.
 *  tier 0: arrow and badge with the margin; 1: arrow and badge, no margin; 2: the arrow alone (narrow water). */
function footprint(el, at, tier = 0) {
  if (!el.classList.contains('cur')) return [[0, 0]];
  const cr = map.getContainer().getBoundingClientRect(), out = [[0, 0]];
  const rel = (r) => ({ x: r.left - cr.left - at.x, y: r.top - cr.top - at.y, w: r.width, h: r.height });
  const arw = el.querySelector('.arw'), lbl = el.querySelector('.lbl');
  if (arw) {
    const r = rel(arw.getBoundingClientRect()), cx = r.x + r.w / 2, cy = r.y + r.h / 2, rad = (Math.max(r.w, r.h) / 2) * 0.85;
    const mg = tier === 0 ? SHORE_PX : 0;
    for (const f of [0.5, 1]) for (let k = 0; k < 12; k++) { const a = (k / 12) * 2 * Math.PI; out.push([cx + (rad * f + (f === 1 ? mg : 0)) * Math.cos(a), cy + (rad * f + (f === 1 ? mg : 0)) * Math.sin(a)]); }
  }
  if (tier < 2 && lbl && lbl.getBoundingClientRect().width) {
    const mg = tier === 0 ? SHORE_PX : 0, r = rel(lbl.getBoundingClientRect()), x0 = r.x - mg, y0 = r.y - mg, x1 = r.x + r.w + mg, y1 = r.y + r.h + mg;
    for (let y = y0; y <= y1 + 0.1; y += (y1 - y0) / 3) for (let x = x0; x <= x1 + 0.1; x += (x1 - x0) / 8) out.push([x, y]);
  }
  return out;
}
const clearAt = (probe, pts, x, y) => pts.every(([dx, dy]) => probe(x + dx, y + dy) !== false);
/** Nearest spot to q (screen px) where the marker fits, trying the tiers in order, out to maxM metres on the ground.
 *  ok(x, y) can veto a spot (e.g. on another arrow). Returns { x, y, tier } or null. */
function findSpot(probe, el, q, lat, maxM, ok = () => true) {
  const now = map.project(el._mk.getLngLat()), mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
  const maxPx = Math.min(Math.max(maxM / mpp, 100), 400); // at least 100 px, so wide views still find room
  for (let tier = 0; tier <= 2; tier++) {
    const pts = footprint(el, now, tier);
    if (clearAt(probe, pts, q.x, q.y) && ok(q.x, q.y)) return { x: q.x, y: q.y, tier };
    for (let r = 8; r <= maxPx; r += r < 60 ? 8 : 16) {
      const n = Math.max(16, Math.round(r / 4));
      for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI, x = q.x + r * Math.cos(a), y = q.y + r * Math.sin(a); if (probe(x, y) && clearAt(probe, pts, x, y) && ok(x, y)) return { x, y, tier }; }
    }
  }
  return null;
}
const SEARCH_M = 500; // furthest an arrow is moved to find water (ground metres)

export function flyTo(p, padBottom) {
  if (!map) return;
  map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 13.6), padding: { bottom: padBottom || 0, top: 0, left: 0, right: 0 }, duration: 500 });
}
/** Keep the map's centre in the visible area above the sheet; until the user moves the map, keep the reference centred there. */
export function setPadding(bottom) {
  if (!map) return;
  const padding = { top: 0, left: innerWidth >= 900 ? 450 : 0, right: 0, bottom };
  if (!userMoved && !S.focus) map.easeTo({ center: [S.ref.lon, S.ref.lat], padding, duration: 300 }); else map.setPadding(padding);
}

/** Nearest water names from the basemap's own labels (OpenMapTiles water_name): the nearest small cove or inlet
 *  (point label) and the nearest larger bay (line label), each with its distance in nmi, within 2.5 nmi. */
export function waterNames(pt) {
  const out = { small: null, large: null };
  if (!map) return out;
  const st = map.getStyle(), src = Object.keys(st.sources || {}).find((k) => st.sources[k].type === 'vector');
  if (!src) return out;
  let feats = [];
  try { feats = map.querySourceFeatures(src, { sourceLayer: 'water_name' }); } catch (e) { return out; }
  for (const f of feats) {
    const name = (f.properties && (f.properties['name:en'] || f.properties['name:latin'] || f.properties.name)) || ''; if (!name) continue;
    const g = f.geometry, small = g.type === 'Point' || g.type === 'MultiPoint';
    const pts = g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' || g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates.flat() : [];
    for (const [lon, lat] of pts) { const d = nm(pt, { lat, lon }); const k = small ? 'small' : 'large'; if (d <= 2.5 && (!out[k] || d < out[k].d)) out[k] = { name, d }; }
  }
  return out;
}

export const resetNorth = () => map && map.easeTo({ bearing: 0, duration: 250 });
export const bearing = () => (map ? map.getBearing() : 0);
export const resize = () => map && map.resize();
/** Test hook: the placement's own view of one marker (footprint points that are not clear water). */
export function arrowCheck(el) {
  const m = [...markers.model.values(), ...markers.cur.values()].find((x) => x.getElement() === el); if (!m) return null;
  const probe = waterProbe(), at = map.project(m.getLngLat()), pts = footprint(el, at);
  return { n: pts.length, dry: pts.filter(([dx, dy]) => probe(at.x + dx, at.y + dy) === false).map(([dx, dy]) => [Math.round(dx), Math.round(dy)]), wz: el.dataset.wz, cell: el._cell ? map.project(el._cell) : null, at };
}
/** Test hook: run the water placement now and report any error. */
export function placeNow() { try { placeOnWater(); return 'ok'; } catch (e) { return String(e && e.stack || e).slice(0, 400); } }
