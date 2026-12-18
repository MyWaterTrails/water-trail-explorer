// MapLibre map: OpenFreeMap basemap restyled to the MWT marine palette, current arrows (Option C), Slack markers,
// event-only station squares, tide stations, places by type, the reference, a tapped water point, spatial currents
// (harbor model vectors, a symbol layer) and the straight-line measurement.
import { S, set, PLACES, loc, pred, ensureCurrent, viewT, primaryStation, dayStart } from '../store.js';
import { currentAt, slackName } from '../data/noaa.js';
import { modelAt } from '../data/model.js';
import { eventsSquare, arrowG, slackBar, tideSquare, ARROW_PTS, BAR_PTS } from '../icons.js';
import { esc, card, nm, shortName } from '../util.js';

let map = null, ready = false, userMoved = false;
const markers = { model: new Map(), cur: new Map(), tide: new Map(), data: new Map(), place: new Map(), water: null };
const handlers = {};
export const getMap = () => map;
export const onMap = (name, fn) => { handlers[name] = fn; };
const COL = { flood: '#79D1FF', ebb: '#75F2BD' };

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

function supGreenImage() {
  const c = document.createElement('canvas'), n = 40; c.width = c.height = n; const x = c.getContext('2d');
  x.beginPath(); x.moveTo(16, 34); x.lineTo(16, 18); x.lineTo(10, 18); x.lineTo(20, 5); x.lineTo(30, 18); x.lineTo(24, 18); x.lineTo(24, 34); x.closePath();
  x.fillStyle = '#B8F35D'; x.strokeStyle = '#0B2230'; x.lineWidth = 2; x.lineJoin = 'round'; x.fill(); x.stroke();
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
    map.addLayer({ id: 'sup', type: 'symbol', source: 'sup', layout: { 'icon-image': 'mwt-sup', 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-size': 0.9 }, paint: { 'icon-opacity': 0.9 } });
    map.addImage('mwt-sup2', supGreenImage(), { pixelRatio: 2 });
    map.addSource('sup2', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'sup2', type: 'symbol', source: 'sup2', layout: { 'icon-image': 'mwt-sup2', 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-size': 1.1 }, paint: { 'icon-opacity': 0.85 } });
    map.addSource('measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'measure', type: 'line', source: 'measure', paint: { 'line-color': '#B8F35D', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
    renderMap(); loadVisible();
  });
  map.on('rotate', () => { orient(); handlers.rotate && handlers.rotate(map.getBearing()); });
  map.on('move', declutter);
  map.on('idle', () => { placeOnWater(); declutter(); supSoon(); }); // tiles drawn: put stations on the water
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
const inView = (s) => { if (!map) return false; try { return map.getBounds().contains([s.lon, s.lat]); } catch (e) { return false; } };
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
    let html, label, kind, size = 32;
    if (c.type === 'slack') {
      kind = 'slack'; size = 32;
      html = `<span class="arw" data-dir="${c.dir ?? 0}" data-shape="bar">${slackBar}</span><span class="lbl">Slack</span>`;
      label = `${nmS}: ${slackName(p.events, c.event)}${c.event ? ', NOAA published time' : ', estimated'}`;
    } else {
      kind = c.type; size = Math.round(32 + 14 * Math.min(1, c.kt / 3.5)); // 32 px at slack-ish speeds up to 46 px at 3.5 kt and over (owner decision, Dec 17)
      const sp = (c.kt < 0.05 ? '<0.1' : c.kt.toFixed(1)) + ' kt';
      html = `<span class="arw" data-dir="${c.dir}" data-shape="arrow">${arrowG}</span><span class="lbl">${c.estimated ? '≈' : ''}${sp}</span>`;
      label = `${nmS}: ${c.type} ${c.estimated ? 'about ' : ''}${c.kt.toFixed(1)} knots toward ${card(c.dir)}, ${c.source === 'table3' ? 'estimated between NOAA published times' : 'NOAA prediction'}`;
    }
    el.style.setProperty('--s', size + 'px');
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    // classList, never className: MapLibre's own marker classes position the element (replacing them stacked every
    // arrow after the first off screen, the cause of "only one arrow")
    el.classList.toggle('ev', kind === 'ev'); el.classList.toggle('sel', !!(sel && sel.kind === 'station' && sel.id === s.id));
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
  if (sel && sel.kind === 'water') {
    if (!markers.water) markers.water = new maplibregl.Marker({ element: mk('water', '<i></i>', 'Selected water point', null), anchor: 'center' }).setLngLat([sel.lon, sel.lat]).addTo(map);
    else markers.water.setLngLat([sel.lon, sel.lat]);
  } else if (markers.water) { markers.water.remove(); markers.water = null; }
  // spatial currents (harbor model)
  const src = map.getSource('sup');
  if (src) {
    const feats = [];
    if (L.spatial && S.model) {
      const b = map.getBounds(), z = map.getZoom(), stride = z < 13 ? 3 : z < 14 ? 2 : 1;
      S.model.cells.forEach((c, i) => {
        if ((c.r % stride) || (c.c % stride) || !b.contains([c.lon, c.lat])) return;
        const v = modelAt(S.model, i, T); if (!v || v.kt < 0.1) return;
        feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] }, properties: { dir: v.dir } });
      });
    }
    src.setData({ type: 'FeatureCollection', features: feats });
  }
  // measurement
  const ms = map.getSource('measure');
  if (ms) ms.setData({ type: 'FeatureCollection', features: S.measure && S.measure.to ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[S.ref.lon, S.ref.lat], [S.measure.to.lon, S.measure.to.lat]] } }] : [] });
  orient(); declutter(); supSoon();
}
let supT = null;
const supSoon = () => { clearTimeout(supT); supT = setTimeout(() => { drawModelArrows(); drawSupports(); }, 250); };

/** Harbor model arrows (owner decision, Dec 17): where NOAA has no current station within 0.75 nmi (Buttermilk
 *  Channel, the Brooklyn piers), or a station failed to load after a retry, an arrow from NOAA's harbor model
 *  (NYOFS) fills the gap. Same style as station arrows; the badge shows ≈ and the tap card names the source.
 *  Spaced about 110 px apart on screen, none at under 0.1 kt, none outside the model run's time range. */
function drawModelArrows() {
  const keep = new Set();
  if (map && S.layers.currents && S.model && S.cst) {
    const T = viewT(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, b = map.getBounds(), z = map.getZoom();
    const live = S.cst.filter((st) => !S.cgone[st.id]);
    const taken = [...markers.cur.values()].filter((m) => !m.getElement().classList.contains('off')).map((m) => map.project(m.getLngLat()));
    const gap = z >= 14 ? 120 : 105, buckets = new Map();
    S.model.cells.forEach((cell, i) => {
      if (!b.contains([cell.lon, cell.lat])) return;
      const q = map.project([cell.lon, cell.lat]); if (q.x < 20 || q.y < 20 || q.x > W - 20 || q.y > H - 20) return;
      if (live.some((st) => Math.abs(st.lat - cell.lat) < 0.02 && nm(st, cell) < 0.75)) return;
      if (taken.some((t) => Math.hypot(t.x - q.x, t.y - q.y) < 80)) return;
      const key = Math.floor(q.x / gap) + ':' + Math.floor(q.y / gap), cx = (Math.floor(q.x / gap) + 0.5) * gap, cy = (Math.floor(q.y / gap) + 0.5) * gap;
      const d = Math.hypot(q.x - cx, q.y - cy), o = buckets.get(key);
      if (!o || d < o.d) buckets.set(key, { i, cell, q, d });
    });
    const picked = [];
    for (const o of [...buckets.values()].sort((a, b) => a.d - b.d)) {
      if (picked.some((p) => Math.hypot(p.q.x - o.q.x, p.q.y - o.q.y) < gap * 0.8)) continue;
      const v = modelAt(S.model, o.i, T); if (!v || v.kt < 0.1) continue;
      picked.push(o);
      const id = 'm' + o.i; keep.add(id);
      const m = upsert(markers.model, id, [o.cell.lon, o.cell.lat], () => mk('cur model', '', 'Harbor model', () => handlers.water && handlers.water({ lat: o.cell.lat, lon: o.cell.lon })));
      const el = m.getElement(), size = Math.round(32 + 14 * Math.min(1, v.kt / 3.5));
      const html = `<span class="arw" data-dir="${v.dir}" data-shape="arrow">${arrowG}</span><span class="lbl">≈${v.kt.toFixed(1)} kt</span>`;
      el.style.setProperty('--s', size + 'px');
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.setAttribute('aria-label', `NOAA harbor model: about ${v.kt.toFixed(1)} knots toward ${card(v.dir)}, estimate`);
    }
  }
  drop(markers.model, keep);
  orient();
}

/** Supporting arrows (as in the earlier Explorer): up to 3 small arrows from NOAA's harbor model near each visible
 *  station arrow, only where the model agrees with the station's direction (within 35°), 40 to 120 px from it and
 *  within 0.7 nmi. None at Slack, none zoomed far out, none where the model run does not cover the time. */
function drawSupports() {
  const src = map && map.getSource('sup2'); if (!src) return;
  const feats = [];
  if (S.layers.currents && S.model && map.getZoom() >= 12) {
    const T = viewT(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    const shown = [...markers.cur.entries()].filter(([, m]) => { const e = m.getElement(); return !e.classList.contains('off'); });
    const taken = shown.map(([, m]) => map.project(m.getLngLat())).concat([...markers.model.values()].map((m) => map.project(m.getLngLat())));
    for (const [id, m] of shown) {
      const st = (S.cst || []).find((x) => x.id === id), p = st && pred(st), c = st && currentAt(st, p, T);
      if (!c || c.type === 'slack' || c.dir == null) continue;
      const sp = map.project(m.getLngLat()); if (sp.x < -60 || sp.y < -60 || sp.x > W + 60 || sp.y > H + 60) continue;
      const cand = [];
      S.model.cells.forEach((cell, i) => {
        if (Math.abs(cell.lat - st.lat) > 0.015 || Math.abs(cell.lon - st.lon) > 0.02) return;
        const q = map.project([cell.lon, cell.lat]), d = Math.hypot(q.x - sp.x, q.y - sp.y);
        if (d < 40 || d > 120 || nm(st, cell) > 0.7) return;
        const v = modelAt(S.model, i, T); if (!v || v.kt < 0.25) return;
        const diff = Math.abs(((v.dir - c.dir + 540) % 360) - 180); if (diff > 35) return;
        cand.push({ q, d, cell, dir: v.dir });
      });
      cand.sort((a, b) => a.d - b.d);
      let n = 0;
      for (const k of cand) {
        if (n >= 3) break;
        if (taken.some((t) => Math.hypot(t.x - k.q.x, t.y - k.q.y) < 34)) continue;
        taken.push(k.q); n++;
        feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [k.cell.lon, k.cell.lat] }, properties: { dir: k.dir } });
      }
    }
  }
  const sig = feats.map((f) => f.geometry.coordinates.join(',') + ':' + Math.round(f.properties.dir)).join('|');
  if (sig !== supSig) { supSig = sig; src.setData({ type: 'FeatureCollection', features: feats }); } // no redraw loop on idle
  supCount = feats.length;
}
let supSig = '', supCount = 0, waterState = 'not run yet';
export const markerCount = (k) => [...(markers[k] || new Map()).values()].filter((m) => !m.getElement().classList.contains('off')).length;
export const markerShown = (id) => { const m = markers.cur.get(id); return !!m && !m.getElement().classList.contains('off'); };
export const waterCheck = () => `${waterState} · supporting arrows ${supCount}`;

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
  list.sort((a, z) => (z.el.classList.contains('sel') - a.el.classList.contains('sel')) || (+z.el.dataset.focus - +a.el.dataset.focus) || (+z.el.dataset.h - +a.el.dataset.h) || (a.el.classList.contains('ev') - z.el.classList.contains('ev')));
  const W = map.getContainer().clientWidth;
  // Full marker (arrow + label) where it fits; otherwise the arrow alone; hidden only when even the arrow would overlap.
  for (const o of list) {
    const sel = o.el.classList.contains('sel'), underCtrls = o.p.x > W - 64 && o.p.y < 230;
    const full = sel || (!underCtrls && !placed.some((q) => Math.abs(q.x - o.p.x) < (q.w + 64) / 2 && Math.abs(q.y - o.p.y) < (q.h + 76) / 2));
    const compact = !full && !underCtrls && !placed.some((q) => Math.abs(q.x - o.p.x) < (q.w + 44) / 2 && Math.abs(q.y - o.p.y) < (q.h + 44) / 2);
    o.el.classList.toggle('off', !full && !compact); o.el.classList.toggle('compact', !full && compact);
    if (full) placed.push({ ...o.p, w: 64, h: 76 }); else if (compact) placed.push({ ...o.p, w: 44, h: 44 });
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
  let moved = 0, kept = 0, same = 0;
  for (const m of [...markers.tide.values(), ...markers.data.values()]) {
    const el = m.getElement(), orig = m._orig; if (!orig) continue;
    if (el.dataset.wz && z <= +el.dataset.wz + 1.5) continue; // placed at this level of detail already
    const p = map.project(orig); if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) continue; // judged once it is on screen
    const mpp = (40075016.686 * Math.cos((orig[1] * Math.PI) / 180)) / (512 * 2 ** z); // metres per screen pixel
    let at = wet(p.x, p.y) ? orig : null;
    if (at) same++;
    else outer: for (let r = 25; r <= 2000; r += r < 200 ? 25 : 50) {
      const px = r / mpp; if (px > Math.max(W, H)) break;
      for (let k = 0; k < 24; k++) { const a = (k / 24) * 2 * Math.PI, x = p.x + px * Math.cos(a), y = p.y + px * Math.sin(a); if (wet(x, y)) { const ll = map.unproject([x, y]); at = [ll.lng, ll.lat]; moved++; break outer; } }
    }
    if (!at) { at = orig; kept++; } // no water found nearby: NOAA's own position, never hidden
    m.setLngLat(at); el.dataset.wz = z.toFixed(2);
  }
  waterState = `on screen this pass: ${same} already on water, ${moved} moved to the nearest water, ${kept} at NOAA position (no water found)`;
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
export const resetNorth = () => map && map.easeTo({ bearing: 0, duration: 250 });
export const bearing = () => (map ? map.getBearing() : 0);
export const resize = () => map && map.resize();
