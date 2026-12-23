// MapLibre map: OpenFreeMap basemap restyled to the MWT marine palette, current arrows (Option C), Slack markers,
// event-only station squares, tide stations, places by type, the reference, a tapped water point, spatial currents
// (harbor model vectors, a symbol layer) and the straight-line measurement.
import { S, placeCat, placeTypeName, set, PLACES, pred, ensureCurrent, viewT, primaryStation, dayStart } from '../store.js';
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

/** Spatial arrow image (owner decisions, Dec 18): thin open arrow, soft 0.9 px blur, drawn once at 2x.
 *  The blur is drawn as a shadow of an off-canvas copy, which every browser supports. */
function supArrowImage() {
  const c = document.createElement('canvas'), n = 40, k = 2; c.width = c.height = n; const x = c.getContext('2d');
  const OFF = 1000; x.shadowColor = '#F3F7F8'; x.shadowBlur = 0.9 * 2 * k; x.shadowOffsetX = OFF;
  x.strokeStyle = '#F3F7F8'; x.lineWidth = 1.4 * k; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(20 - OFF, 33); x.lineTo(20 - OFF, 7); x.moveTo(13 - OFF, 15); x.lineTo(20 - OFF, 7); x.lineTo(27 - OFF, 15); x.stroke();
  return x.getImageData(0, 0, n, n);
}


/* Map selection (owner approved, Dec 21). One base map at a time; the Standard vector map stays loaded underneath,
 *  so water checks and arrow placement keep using its water geometry. Overlays sit above the imagery. */
const ENC = 'https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/ENCOnline/MapServer/exts/MaritimeChartService/MapServer/export';
// Each map type is one or more raster layers, drawn in order. Satellite: USGS imagery everywhere (to source zoom 16), with
// New York State's latest orthoimagery (about 12 inch pixels) on top where the state covers, from zoom 13.
// Chart: NOAA ENC Online (ECDIS Display Service), rendered on request.
export const BASES = {
  satellite: [
    { id: 'usgs', tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 },
    { id: 'nys', tiles: ['https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&f=image'], tileSize: 512, minzoom: 13, maxzoom: 20 },
  ],
  chart: [
    { id: 'enc', tiles: [ENC + '?bbox={bbox-epsg-3857}&bboxSR=102100&imageSR=102100&size=512,512&format=png&transparent=false&f=image'], tileSize: 512, maxzoom: 20 },
  ],
};
function addBases() {
  for (const [k, list] of Object.entries(BASES)) for (const b of list) {
    const id = `base-${k}-${b.id}`;
    map.addSource(id, { type: 'raster', tiles: b.tiles, tileSize: b.tileSize, maxzoom: b.maxzoom, ...(b.minzoom ? { minzoom: b.minzoom } : {}) });
    map.addLayer({ id, type: 'raster', source: id, ...(b.minzoom ? { minzoom: b.minzoom } : {}), layout: { visibility: 'none' } }, 'sup');
  }
  applyBase();
}
export function applyBase() {
  if (!map || !ready) return;
  for (const [k, list] of Object.entries(BASES)) for (const b of list) { const id = `base-${k}-${b.id}`; if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', S.base === k ? 'visible' : 'none'); }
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
    map.addLayer({ id: 'sup', type: 'symbol', source: 'sup', layout: { 'icon-image': 'mwt-sup', 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-size': ['coalesce', ['get', 's'], 0.8] }, paint: { 'icon-opacity': ['coalesce', ['get', 'op'], 0.6] } });
    map.addSource('measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'measure', type: 'line', source: 'measure', paint: { 'line-color': '#B8F35D', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
    addBases();
    renderMap(); loadVisible();
  });
  map.on('rotate', () => { orient(); handlers.rotate && handlers.rotate(map.getBearing()); });
  map.on('move', declutter);
  let recheck = 0;
  map.on('idle', () => {
    placeOnWater(); declutter(); supSoon();
    // a second look once the last tiles can be queried: arrows placed against coarser tiles are judged again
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
      html = `<span class="arw" data-dir="${c.dir}" data-shape="arrow">${arrowG}</span><span class="lbl">${sp}</span>`;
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
    if (!isRef && !L[placeCat(p)]) continue;
    keepP.add(p.id);
    const typeName = placeTypeName(p);
    const m = upsert(markers.place, p.id, [p.lon, p.lat], () => mk('place ' + placeCat(p), `<i></i><span class="lbl">${esc(p.name)}</span>`, `${p.name}, ${typeName}`, () => handlers.place && handlers.place(p)));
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
 *  (NYOFS) fills the gap. Same style as station arrows; the tap card names the source.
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
  const html = `<span class="arw" data-dir="${v.dir}" data-shape="arrow">${arrowG}</span><span class="lbl">${v.kt.toFixed(1)} kt</span>`;
  el.style.setProperty('--s', size + 'px'); el.classList.toggle('sel', !!(S.focus && S.focus.model === id));
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.setAttribute('aria-label', `NOAA harbor model: about ${v.kt.toFixed(1)} knots toward ${card(v.dir)}, estimate`);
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
      const el = m.getElement(); el.dataset.mid = id; m._orig = [cell.lon, cell.lat];
      paintModel(m, i, T); // drawn first, so its placement measures the real arrow and badge
    });
  }
  drop(markers.model, keep);
  if (map && S.model) { orient(); placeArrows([...markers.model.values()], waterProbe(), map.areTilesLoaded(), true); }
  if (map) syncWaterRing();
  orient();
}

/** Spatial currents (owner decisions, Dec 18): direction-only arrows, textural and subtle, filling open water. Not tied
 *  to speed. Formula:
 *  1. Zoomed out (below 12.5): none; the primary arrows carry the picture.
 *  2. Organic spacing: one arrow per cell of a grid fixed to the map (not the screen), jittered inside its cell by a
 *     fixed hash, so the pattern is irregular but even, and does not move or shimmer when panning. Cells are 32 px at
 *     12.5 to 14 and 28 px from 14, measured at the start of each zoom step, so spacing grows up to 2x until the next step.
 *  3. Kept clear of primary arrows and their badges (60 px, 40 px from zoom 14), 26 px from pins and stations, and
 *     out from under the map buttons; at most 140.
 *  4. A point is used only if it and 4 points 8 px around it are water on the basemap (tested at the exact point).
 *  5. Direction is blended from the surrounding NOAA harbor model cells (bilinear); at least 2 of the 4 must have data,
 *     so nothing is drawn beyond the model's coverage. None under 0.1 kt (no real direction).
 *  6. Look: soft 0.9 px blur, thin open arrow; length varies slightly (fixed per point) for texture. Size is not tied
 *     to speed; opacity is: 5 to 7% near slack, rising on a gentle curve (power 1.5) to 36% from 1.5 kt (max flood or ebb), so
 *     almost-still water reads as almost still and the arrows never compete with the station arrows. */
const SPATIAL = { minZoom: 12.5, mid: { cell: 32, clear: 60 }, near: { cell: 28, clear: 40 }, op: 0.36, opSlack: 0.05, opFullKt: 1.5, opCurve: 1.5, ring: 8, minKt: 0.1, clearPin: 26, max: 140 };
const spatialOp = (kt) => SPATIAL.opSlack + (SPATIAL.op - SPATIAL.opSlack) * Math.min(1, Math.max(0, (kt - SPATIAL.minKt) / (SPATIAL.opFullKt - SPATIAL.minKt))) ** SPATIAL.opCurve;
const hash01 = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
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
  for (const p of spatialPts) { const v = modelBlend(S.model, p.lat, p.lng, T); if (v && v.kt >= SPATIAL.minKt) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { dir: v.dir, op: spatialOp(v.kt), s: p.s } }); }
  spatialCount = feats.length; spatialSig = ''; src.setData({ type: 'FeatureCollection', features: feats });
}
function drawSpatial() {
  const src = map && map.getSource('sup'); if (!src) return;
  const feats = [], pts = [];
  if (S.layers.spatial && S.model && map.getZoom() >= SPATIAL.minZoom) {
    const ids = waterIds(), T = viewT(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, z = map.getZoom();
    const tier = z >= 14 ? SPATIAL.near : SPATIAL.mid, L = Math.floor(z), wc = tier.cell; // cell size in world px at zoom L
    const wetAt = (x, y) => { try { return map.queryRenderedFeatures([x, y], { layers: ids }).length > 0; } catch (e) { return false; } };
    const arrows = [], pins = [];
    for (const m of [...markers.cur.values(), ...markers.model.values()]) { const e = m.getElement(); if (e.classList.contains('off') || e.classList.contains('still')) continue; const p = map.project(m.getLngLat()); const l = e.querySelector('.lbl'); arrows.push({ p, badge: l && !e.classList.contains('compact') ? l.getBoundingClientRect() : null }); }
    for (const st of [markers.tide, markers.data, markers.place]) for (const m of st.values()) { if (m.getElement().classList.contains('yield')) continue; pins.push(map.project(m.getLngLat())); }
    const box = map.getContainer().getBoundingClientRect();
    // world pixel space at zoom L (Web Mercator, 512 px tiles), so cells stay fixed to the map
    const WS = 512 * 2 ** L, toW = (ll) => { const s2 = Math.sin((ll.lat * Math.PI) / 180); return [((ll.lng + 180) / 360) * WS, (0.5 - Math.log((1 + s2) / (1 - s2)) / (4 * Math.PI)) * WS]; };
    const fromW = (wx, wy) => { const lng = (wx / WS) * 360 - 180, n = Math.PI - (2 * Math.PI * wy) / WS; return { lng, lat: (180 / Math.PI) * Math.atan(Math.sinh(n)) }; };
    const c0 = toW(map.unproject([0, 0])), c1 = toW(map.unproject([W, H]));
    const i0 = Math.floor(Math.min(c0[0], c1[0]) / wc), i1 = Math.ceil(Math.max(c0[0], c1[0]) / wc), j0 = Math.floor(Math.min(c0[1], c1[1]) / wc), j1 = Math.ceil(Math.max(c0[1], c1[1]) / wc);
    for (let j = j0; j <= j1 && feats.length < SPATIAL.max; j++) for (let i = i0; i <= i1 && feats.length < SPATIAL.max; i++) {
      const wx = (i + 0.15 + 0.7 * hash01(i, j, L)) * wc, wy = (j + 0.15 + 0.7 * hash01(j, i, L + 7)) * wc, ll = fromW(wx, wy), q = map.project([ll.lng, ll.lat]), x = q.x, y = q.y;
      if (x < 4 || y < 4 || x > W - 4 || y > H - 4) continue;
      if (x > W - 64 && y < 230) continue; // under the map buttons
      if (arrows.some((a) => Math.hypot(a.p.x - x, a.p.y - y) < tier.clear || (a.badge && x > a.badge.left - box.left - 10 && x < a.badge.right - box.left + 10 && y > a.badge.top - box.top - 10 && y < a.badge.bottom - box.top + 10))) continue;
      if (pins.some((p2) => Math.hypot(p2.x - x, p2.y - y) < SPATIAL.clearPin)) continue;
      const R = SPATIAL.ring; if (!wetAt(x, y) || !wetAt(x + R, y) || !wetAt(x - R, y) || !wetAt(x, y + R) || !wetAt(x, y - R)) continue;
      const v = modelBlend(S.model, ll.lat, ll.lng, T); if (!v) continue;
      const sz = 0.82 + 0.18 * hash01(i + 11, j + 5, L); // slight, fixed length variation for texture
      pts.push({ lng: ll.lng, lat: ll.lat, s: sz }); if (v.kt < SPATIAL.minKt) continue;
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] }, properties: { dir: v.dir, op: spatialOp(v.kt), s: sz } });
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
    const l = el.querySelector('.lbl'); if (!l) continue;
    const o = badgeOffset(el, size, r, l.offsetWidth || 44, l.offsetHeight || 22, el.dataset.bside || 'below');
    l.style.left = `${o.x}px`; l.style.top = `${o.y}px`; l.style.transform = 'none';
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
  const wet = (x, y) => { if (x < 3 || y < 3 || x > W - 3 || y > H - 3) return null; try { return map.queryRenderedFeatures([[x - 2, y - 2], [x + 2, y + 2]], { layers: ids }).length > 0; } catch (e) { return true; } };
  // the whole marker must sit on water: current arrows check the arrow and their speed badge (owner decision, Dec 18)
  const dryAt = (x, y, el) => { for (const [dx, dy] of footprint(el)) if (wet(x + dx, y + dy) === false) return true; return false; };
  let moved = 0, kept = 0, same = 0;
  const cur = placeArrows([...markers.cur.values()], waterProbe(), map.areTilesLoaded(), false);
  same += cur.same; moved += cur.moved; kept += cur.kept;
  for (const m of [...markers.tide.values(), ...markers.data.values()]) {
    const el = m.getElement(), orig = m._orig; if (!orig) continue;
    const shape = (el.style.getPropertyValue('--s') || '') + (el.querySelector('[data-shape]') || { dataset: {} }).dataset.shape;
    if (el.dataset.wz && Math.abs(z - +el.dataset.wz) < 0.75 && el.dataset.ws === shape) continue; // placed at this zoom, size and shape already
    const p = map.project(orig); if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) continue; // judged once it is on screen
    const mpp = (40075016.686 * Math.cos((orig[1] * Math.PI) / 180)) / (512 * 2 ** z); // metres per screen pixel
    let at = !dryAt(p.x, p.y, el) ? orig : null;
    if (at) same++;
    else outer: for (let r = 15; r <= 2000; r += r < 200 ? 15 : 50) {
      const px = r / mpp; if (px > Math.max(W, H)) break;
      for (let k = 0; k < 24; k++) { const a = (k / 24) * 2 * Math.PI, x = p.x + px * Math.cos(a), y = p.y + px * Math.sin(a); if (wet(x, y) && !dryAt(x, y, el)) { const ll = map.unproject([x, y]); at = [ll.lng, ll.lat]; moved++; break outer; } }
    }
    if (!at) { at = orig; kept++; } // no clear water found nearby: NOAA's own position, never hidden
    m.setLngLat(at); el.dataset.wz = z.toFixed(2); el.dataset.ws = shape;
  }
  waterState = `on screen this pass: ${same} already on water, ${moved} moved to the nearest water, ${kept} at NOAA position (no water found)`;
}
/* ---------- Current arrow and speed badge placement (section 04 prototype, Dec 23; pending review) ----------
 * Fixed rules: an indicator keeps its station's (or model cell's) waterway. It is never moved across land, a pier or an
 * island: every move must follow a straight line over open water from its own water point. Then, in order:
 * 1. Clear land and waterfront structures: piers, buildings, sand and wetland count as land, not only the shore.
 * 2. The speed badge is placed on its own: below, above, right or left of the arrow, wherever it sits on water.
 * 3. Density: arrows are never hidden. Speed badges hide only at wider zoom (below BADGE_MIN_Z).
 * 4. Where the water is narrower than the arrow, the arrow stays on its water point and may overlap the shore.
 * Tolerance: an arrow moves at most MOVE_SIZES of its own drawn size (so it stays visually beside its station at every
 * zoom), not a fixed ground distance. Proposed values, to be set through testing. */
const BADGE_MIN_Z = 12.5, MOVE_SIZES = 1.5, SHORE_PX = 6, BADGE_SIDES = ['below', 'above', 'right', 'left'];
/** Land drawn over the water: piers (transportation areas), buildings, sand, wetland and airport areas. */
const landIds = () => (map.getStyle().layers || []).filter((l) => l.type !== 'symbol' && (l['source-layer'] === 'building' || l['source-layer'] === 'aeroway' || l['source-layer'] === 'landcover' || (l['source-layer'] === 'transportation' && l.type === 'fill'))).map((l) => l.id);
/** One pass of water tests: true where the map shows water with nothing on top, false on land, null off screen. */
function waterProbe() {
  const wIds = waterIds(), ids = [...wIds, ...landIds()], W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, memo = new Map(), wet = new Set(wIds);
  if (!wIds.length) return () => true;
  return (x, y) => {
    if (x < 2 || y < 2 || x > W - 2 || y > H - 2) return null;
    const k = ((x / 2) | 0) * 100000 + ((y / 2) | 0); if (memo.has(k)) return memo.get(k);
    let r; try { const fs = map.queryRenderedFeatures([x, y], { layers: ids }); r = fs.some((f) => wet.has(f.layer.id)) && !fs.some((f) => !wet.has(f.layer.id)); } catch (e) { r = true; }
    memo.set(k, r); return r;
  };
}
const clearPts = (probe, pts, x, y) => pts.every(([dx, dy]) => probe(x + dx, y + dy) !== false);
/** The arrow as drawn, as a disc since it rotates, with a margin of clear water. */
function arrowPts(el, margin) {
  const s = parseFloat(el.style.getPropertyValue('--s')) || 32, rad = s * 0.42 + margin, out = [[0, 0]];
  for (const f of [0.5, 1]) for (let k = 0; k < 12; k++) { const a = (k / 12) * 2 * Math.PI; out.push([rad * f * Math.cos(a), rad * f * Math.sin(a)]); }
  return out;
}
/** Where the badge sits for a side, relative to the marker's top-left corner (the .lbl is positioned from there). */
function badgeOffset(el, size, rot, w, h, side) {
  const a = el.querySelector('.arw'), pts = a && a.dataset.shape === 'bar' ? BAR_PTS : ARROW_PTS, rad = (rot * Math.PI) / 180, k = size / 36;
  const xs = pts.map(([x, y]) => (x * Math.cos(rad) - y * Math.sin(rad)) * k), ys = pts.map(([x, y]) => (x * Math.sin(rad) + y * Math.cos(rad)) * k);
  const c = size / 2, g = 3;
  if (side === 'above') return { x: c - w / 2, y: c + Math.min(...ys) - g - h };
  if (side === 'right') return { x: c + Math.max(...xs) + g + 1, y: c - h / 2 };
  if (side === 'left') return { x: c + Math.min(...xs) - g - 1 - w, y: c - h / 2 };
  return { x: c - w / 2, y: c + Math.max(...ys) + g };
}
/** Screen points of the badge on a side, relative to the marker centre, with a margin. */
function badgePts(el, side, margin) {
  const l = el.querySelector('.lbl'); if (!l || el.classList.contains('nobadge')) return [];
  const size = parseFloat(el.style.getPropertyValue('--s')) || 32, a = el.querySelector('.arw'), rot = a ? +a.dataset.dir - map.getBearing() : 0;
  const w = l.offsetWidth || 44, h = l.offsetHeight || 22, o = badgeOffset(el, size, rot, w, h, side);
  const x0 = o.x - size / 2 - margin, y0 = o.y - size / 2 - margin, x1 = x0 + w + 2 * margin, y1 = y0 + h + 2 * margin, out = [];
  for (let i = 0; i <= 3; i++) for (let j = 0; j <= 6; j++) out.push([x0 + ((x1 - x0) * j) / 6, y0 + ((y1 - y0) * i) / 3]);
  return out;
}
/** True if a straight line from a to b stays on open water (the fixed rule: no move across a barrier). */
function overWater(probe, a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3);
  for (let i = 1; i <= n; i++) if (probe(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n) === false) return false;
  return true;
}
/** The water point an arrow belongs to: its own position, or the nearest water if NOAA's position falls on land. */
function waterPoint(probe, q, maxPx) {
  if (probe(q.x, q.y) !== false) return q;
  for (let r = 3; r <= maxPx; r += 3) {
    const n = Math.max(12, Math.round(r));
    for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI, x = q.x + r * Math.cos(a), y = q.y + r * Math.sin(a); if (probe(x, y) === true) return { x, y }; }
  }
  return null;
}
/** Place each arrow, then its badge. Placed once per zoom step and again once the tiles are in. */
function placeArrows(list, probe, loaded, isModel) {
  const z = map.getZoom(), taken = [], out = { same: 0, moved: 0, kept: 0 };
  const free = (x, y) => !isModel || !taken.some((o) => Math.abs(o.x - x) < 48 && Math.abs(o.y - y) < 48);
  for (const m of list) {
    const el = m.getElement(), orig = m._orig; if (!orig) continue;
    el.classList.toggle('nobadge', z < BADGE_MIN_Z);
    const shape = (el.style.getPropertyValue('--s') || '') + (el.querySelector('[data-shape]') || { dataset: {} }).dataset.shape;
    if (el.dataset.wz && Math.abs(z - +el.dataset.wz) < 0.75 && el.dataset.ws === shape) { taken.push(map.project(m.getLngLat())); continue; }
    const q = map.project(orig), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    if (q.x < 0 || q.y < 0 || q.x > W || q.y > H) continue; // judged once it is on screen
    const size = parseFloat(el.style.getPropertyValue('--s')) || 32, maxPx = size * MOVE_SIZES;
    const home = waterPoint(probe, q, maxPx);
    let at = null, tier = 3;
    if (home) {
      // nearest spot to its water point, reachable over open water, where the arrow fits: with margin, then without
      for (const margin of [SHORE_PX, 0]) {
        const pts = arrowPts(el, margin);
        if (clearPts(probe, pts, home.x, home.y) && free(home.x, home.y)) { at = home; tier = margin ? 0 : 1; break; }
        search: for (let r = 4; r <= maxPx; r += 4) {
          const n = Math.max(16, Math.round(r / 2));
          for (let k = 0; k < n; k++) {
            const a = (k / n) * 2 * Math.PI, c = { x: home.x + r * Math.cos(a), y: home.y + r * Math.sin(a) };
            if (probe(c.x, c.y) === true && clearPts(probe, pts, c.x, c.y) && free(c.x, c.y) && overWater(probe, home, c)) { at = c; tier = margin ? 0 : 1; break search; }
          }
        }
        if (at) break;
      }
      if (!at) { at = home; tier = 2; } // narrow water: stays on its water point and may overlap the shore (rule 4)
    }
    const pt = at || q;
    if (pt === q) out.same++; else if (at) out.moved++; else out.kept++;
    const ll = map.unproject([pt.x, pt.y]); m.setLngLat(pt === q ? orig : [ll.lng, ll.lat]); taken.push(pt);
    el.dataset.tier = at ? tier : 3;
    // badge: the first side where it sits fully on water (with margin, then without); otherwise below
    let side = 'below';
    if (!el.classList.contains('nobadge')) {
      pick: for (const margin of [3, 0]) for (const sd of BADGE_SIDES) if (clearPts(probe, badgePts(el, sd, margin), pt.x, pt.y)) { side = sd; break pick; }
    }
    el.dataset.bside = side;
    if (loaded) { el.dataset.wz = z.toFixed(2); el.dataset.ws = shape; }
  }
  orient();
  return out;
}
/** Test hook (section 04 audit): for every arrow on screen, how far it moved, whether the move crossed land, and how
 *  much of the arrow and its badge, as drawn, sits off water. */
export function arrowAudit() {
  if (!map) return [];
  const probe = waterProbe(), z = map.getZoom(), rows = [];
  for (const [kind, set] of [['station', markers.cur], ['model', markers.model]]) for (const [id, m] of set) {
    const el = m.getElement(); if (el.classList.contains('off') || el.classList.contains('still') || !m._orig) continue;
    const p = map.project(m.getLngLat()), o = map.project(m._orig), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) continue;
    const mpp = (40075016.686 * Math.cos((m._orig[1] * Math.PI) / 180)) / (512 * 2 ** z);
    const home = waterPoint(probe, o, 200) || o;
    const arrowDry = arrowPts(el, 0).filter(([dx, dy]) => probe(p.x + dx, p.y + dy) === false).length;
    const side = el.dataset.bside || 'below', bp = badgePts(el, side, 0), badgeDry = bp.filter(([dx, dy]) => probe(p.x + dx, p.y + dy) === false).length;
    rows.push({ kind, id, name: el.getAttribute('aria-label') || '', movedM: Math.round(Math.hypot(p.x - o.x, p.y - o.y) * mpp), movedPx: Math.round(Math.hypot(p.x - o.x, p.y - o.y)),
      crossed: !overWater(probe, home, p), arrowDry, arrowPts: 25, badgeDry, badgePts: bp.length, side, tier: +(el.dataset.tier || 0), badge: !el.classList.contains('nobadge') });
  }
  return rows;
}
/** Screen offsets that must be water for a marker: centre, arrow tips, and the speed badge for current arrows. */
function footprint(el) {
  if (!el.classList.contains('cur')) return [[0, 0]];
  const s = parseFloat(el.style.getPropertyValue('--s')) || 32, r = s * 0.42, by = s / 2 + 14;
  return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [0, by], [-26, by], [26, by]];
}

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
