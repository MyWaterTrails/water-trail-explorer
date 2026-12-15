// My Water Trails · Explore testing prototype (fresh build from the v13 study, on the Water Trail Explorer data layer).
import { S, set, on, emit, loc, isAway, placeById, PLACES, loadStations, loadOnce, ensureWx, ensureTide, ensureCurrent, ensureWaves, primaryStation, nearestTide, dayStart, DEFAULT_LAYER_STATE, DAYS_TIDE, DAYS_WEATHER, pred } from './store.js';
import { initMap, renderMap, onMap, flyTo, setPadding, resetNorth, getMap } from './ui/map.js';
import { initSheet, place, visible } from './ui/sheet.js';
import { initDock, renderDock } from './ui/dock.js';
import { initExpanded, renderExpanded, scrollToSection } from './ui/expanded.js';
import { I } from './icons.js';
import { $, $$, esc, timeLabel, dateLabel, dateLong, nm, fmtDist, lsSet, card, HOUR, localMidnight, parts, weekday } from './util.js';

window.__mwt = { S, set }; // test hook

// ---------- actions ----------
const actions = {
  returnToRef() { set({ focus: null, place: null, measure: null }); flyTo(S.ref, mapPad()); },
  inspectEvent(t) {
    // Exact published event: select its day, its exact time, and show the map (Partial) so the arrows are visible.
    let day = 0; for (let d = 0; d <= DAYS_TIDE; d++) if (t >= dayStart(d) && t < dayStart(d + 1)) { day = d; break; }
    const ev = Object.values(S.cev).some((a) => a.some((e) => e.t === t && e.ty === 'slack'));
    set({ day, t, exact: ev, sheet: S.sheet === 'expanded' && innerWidth < 900 ? 'partial' : S.sheet });
  },
  openDate, openPlace: (id) => openPlace(placeById[id]),
  expandTo(k) { if (k === 'wind' || k === 'weather') set({ atmoTab: k, weatherView: 'charts' }); else set({ tideView: 'charts' }); set({ sheet: 'expanded' }); setTimeout(() => { renderExpanded(true); scrollToSection(k); }, 60); },
  marineInfo, openNotices: () => go('notifications'),
};
const mapPad = () => (innerWidth >= 900 ? 0 : visible(S.sheet === 'expanded' ? 'partial' : S.sheet));

// ---------- navigation (MWT-024: Explore | Route | Trip | Settings) ----------
const TABS = [['explore', 'Explore', I.explore], ['route', 'Route', I.route], ['trip', 'Trip', I.trip], ['settings', 'Settings', I.settings]];
$('#nav .bar').innerHTML = TABS.map(([k, n, ic]) => `<a href="#${k}" data-tab="${k}" aria-label="${n}">${ic}<span>${n}</span></a>`).join('');
function go(screen) { if (location.hash.slice(1) !== screen) location.hash = screen; else route(); }
function route() {
  const h = location.hash.slice(1) || 'explore', scr = $('#screen');
  const tab = ['route', 'trip', 'settings'].includes(h) ? h : 'explore';
  $$('#nav a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (h === 'explore' || h === '') { scr.hidden = true; return; }
  scr.hidden = false; scr.scrollTop = 0;
  if (h === 'notifications') scr.innerHTML = notificationsHTML();
  else if (h === 'settings') scr.innerHTML = `<h1>Settings</h1><p class="sub">No Settings features are part of this test.</p><div class="card"><button class="linkrow" disabled><span><strong>Profile</strong><span class="sub">Profile lives in Settings. Not part of this test.</span></span></button><button class="linkrow" disabled><span><strong>Units</strong><span class="sub">This test uses knots, mph, feet, miles and °F.</span></span></button></div><a class="btn" href="#explore" style="display:inline-grid;place-items:center;text-decoration:none">Back to Explore</a>`;
  else scr.innerHTML = `<h1>${h === 'route' ? 'Route' : 'Trip'}</h1><p class="sub">${h === 'route' ? 'Routes' : 'Trip planning'} is outside this Explore test.</p><a class="btn" href="#explore" style="display:inline-grid;place-items:center;text-decoration:none">Back to Explore</a>`;
  scr.querySelector('#n-back')?.addEventListener('click', () => history.back());
}
addEventListener('hashchange', route);

function notificationsHTML() {
  const al = S.alerts || [];
  return `<button class="back" id="n-back">‹ Explore</button><h1>Notifications</h1>
    <p class="sub">Active NWS alerts for ${esc(S.ref.name)} and the harbor. Live from the National Weather Service.</p>
    ${S.alerts === false ? '<div class="notice"><p>NWS alerts could not be loaded.</p></div>' : al.length ? al.map((a) => `<article class="notice"><div class="tag">${esc(a.severity || '')} · ${esc(a.event)}</div><h3>${esc(a.headline || a.event)}</h3><p>${esc((a.desc || '').slice(0, 700))}</p><p>Until ${a.ends ? esc(new Date(a.ends).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' })) : 'further notice'}</p></article>`).join('') : '<div class="notice"><h3>No active alerts</h3><p>The National Weather Service has no active alerts for this area right now.</p></div>'}
    ${S.zone && S.zone.periods ? `<h2 style="font-size:17px;margin:18px 0 4px">Marine forecast · New York Harbor (ANZ338)</h2>${S.zone.periods.slice(0, 3).map((p) => `<div class="notice"><h3>${esc(p.name)}</h3><p>${esc(p.text)}</p></div>`).join('')}` : ''}`;
}

// ---------- map controls ----------
$('#c-compass').innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><g id="needle"><text x="16" y="8" text-anchor="middle" font-size="9" font-weight="650" fill="currentColor">N</text><path d="M16 10 22 22 16 19 10 22Z" fill="#153D38"/><path d="M10 22 16 19 22 22 16 29Z" fill="#A6BAB7"/></g></svg>';
$('#c-bell').innerHTML = I.bell; $('#c-layers').innerHTML = I.layers; $('#c-ret').innerHTML = I.ret;
$('#c-compass').onclick = resetNorth;
$('#c-bell').onclick = () => go('notifications');
$('#c-layers').onclick = () => toggleLayers();
$('#c-ret').onclick = () => { if (isAway()) actions.returnToRef(); };

// ---------- layers ----------
const LAYERS = [
  ['Environmental conditions', 'currents', 'Current arrows', 'NOAA current prediction stations. Arrows point where the water flows; labels say Flood or Ebb.'],
  ['Environmental conditions', 'tides', 'Tide stations', 'NOAA tide prediction stations. Tap for Tide Height.'],
  ['Environmental conditions', 'spatial', 'Spatial currents', 'NOAA harbor model vectors (an area forecast, not station predictions).'],
  ['Places & access', 'launch', 'Launches', 'Known public put-ins.'],
  ['Places & access', 'landing', 'Landings', 'Known places to land; no condition stated in the source.'],
  ['Places & access', 'pullin', 'Pull-ins', 'Possible places to get out under a stated condition (tide, mud, steps).'],
];
function toggleLayers(open) {
  const ov = $('#ov-layers'), show = open ?? ov.hidden;
  ov.hidden = !show; $('#c-layers').setAttribute('aria-expanded', String(show));
  if (show) { closePlace(); renderLayers(); ov.querySelector('.x').focus(); }
}
function renderLayers() {
  const cats = [...new Set(LAYERS.map((l) => l[0]))];
  $('#ov-layers').innerHTML = `<div class="ovh"><h2>Layers</h2><button class="x" aria-label="Close layers">${I.close}</button></div>
    <div class="key" aria-label="Current marker key"><span><svg viewBox="0 0 26 26"><path d="M13 22V5M6 11l7-7 7 7" stroke="#79D1FF" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Flood</span><span><svg viewBox="0 0 26 26"><path d="M13 22V5M6 11l7-7 7 7" stroke="#75F2BD" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Ebb</span><span><svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="5" stroke="#D2D5D7" stroke-width="2.4" fill="none"/><path d="M2 13h4M20 13h4" stroke="#D2D5D7" stroke-width="2.4"/></svg>Slack (published)</span><span><svg viewBox="0 0 26 26"><rect x="6" y="6" width="14" height="14" rx="2" fill="#fff"/><path d="M10 13h6" stroke="#183E50" stroke-width="2"/></svg>Event times only</span></div>
    ${cats.map((c) => `<div class="lcat">${c}</div>` + LAYERS.filter((l) => l[0] === c).map(([, k, n, d]) => `<button class="lrow" role="switch" aria-checked="${!!S.layers[k]}" data-layer="${k}"><span class="t"><b>${n}</b><small>${d}</small></span><span class="sw" aria-hidden="true"></span></button>`).join('')).join('')}
    <button class="btn" id="l-reset" style="margin-top:12px">Reset to defaults</button>
    <p class="note">Launches, landings and pull-ins are off by default. They are still used when you choose a point of departure or landing, and your reference launch always shows.</p>`;
  const ov = $('#ov-layers');
  ov.querySelector('.x').onclick = () => toggleLayers(false);
  ov.querySelectorAll('[data-layer]').forEach((b) => (b.onclick = () => set({ layers: { ...S.layers, [b.dataset.layer]: !S.layers[b.dataset.layer] } })));
  ov.querySelector('#l-reset').onclick = () => set({ layers: { ...DEFAULT_LAYER_STATE } });
}

// ---------- place overlay ----------
function openPlace(p) {
  if (!p) return; toggleLayers(false); S.place = p; const ov = $('#ov-place');
  const tn = p.type === 'launch' ? 'Launch' : p.type === 'pullin' ? 'Pull-in' : 'Landing', isRef = S.ref.id === p.id, d = nm(S.ref, p);
  ov.innerHTML = `<div class="ovh"><h2 id="ov-place-t">${esc(p.name)}</h2><button class="x" aria-label="Close ${esc(p.name)}">${I.close}</button></div>
    <p class="meta">${tn} · ${esc(p.waterway)} · ${esc(p.borough)}${isRef ? ' · Your reference launch' : ` · ${fmtDist(d)} straight line from ${esc(S.ref.name)}`}</p>
    ${p.condition ? `<div class="cond"><b>Condition stated in source:</b> “${esc(p.condition)}”</div>` : ''}
    <p class="desc">${esc(p.desc)}</p><p class="sub" style="margin:-4px 0 10px">${esc(p.manager ? 'Managed by ' + p.manager + '. ' : '')}Source: ${esc(p.source)}. Confirm access and conditions before you go.</p>
    <div class="acts">${isRef ? '' : '<button class="btn pri" data-a="ref">Set as launch</button>'}<button class="btn" data-a="cond">View conditions here</button>${isRef ? '' : '<button class="btn" data-a="measure">Distance from launch</button>'}</div>`;
  ov.hidden = false; set({ place: p });
  ov.querySelector('.x').onclick = closePlace;
  ov.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
    const a = b.dataset.a;
    if (a === 'ref') { lsSet('mwt14-ref', p.id); closePlace(); set({ ref: { kind: 'place', id: p.id, name: p.name, sub: `${p.waterway} · ${p.borough}`, lat: p.lat, lon: p.lon }, focus: null, measure: null }); loadForLoc(); }
    if (a === 'cond') { closePlace(); set({ focus: { kind: 'place', id: p.id, name: p.name, sub: `${p.waterway} · ${p.borough}`, lat: p.lat, lon: p.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet }); }
    if (a === 'measure') { closePlace(); set({ measure: { to: p } }); showMeasure(p); }
  }));
  ov.querySelector('.x').focus();
}
function closePlace() { $('#ov-place').hidden = true; if (S.place) set({ place: null }); }
function showMeasure(p) {
  const ov = $('#ov-measure'), d = nm(S.ref, p);
  ov.innerHTML = `<div class="ovh"><h2>${d.toFixed(2)} nmi · ${(d * 1.15078).toFixed(2)} mi</h2><button class="x" aria-label="Clear measurement">${I.close}</button></div><p class="sub">Straight-line distance from ${esc(S.ref.name)} to ${esc(p.name)}. Not a paddling route; it may cross land.</p>`;
  ov.hidden = false; ov.querySelector('.x').onclick = () => { ov.hidden = true; set({ measure: null }); };
}

// ---------- date dialog: 7 quick days (weather) + 14-day calendar (tidal predictions) ----------
function openDate() {
  const dlg = $('#dlg'), first = dayStart(0) + 12 * HOUR, wd = parts(first);
  const cells = []; for (let i = 0; i <= DAYS_TIDE; i++) cells.push(i);
  const lead = new Date(first).getUTCDay(); // weekday of today (NY noon ≈ same weekday in UTC)
  dlg.innerHTML = `<div class="ovh"><h2>Choose a date</h2><button class="x" aria-label="Close">${I.close}</button></div>
    <p class="sub">Weather, wind and waves are forecast 7 days ahead. Tidal predictions are shown 14 days ahead (marked with a dot).</p>
    <div class="calgrid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<span class="w">${x}</span>`).join('')}${'<span></span>'.repeat(lead)}${cells.map((i) => { const t = dayStart(i) + 12 * HOUR; return `<button data-d="${i}" class="${i >= DAYS_WEATHER ? 'tidal' : ''}" aria-pressed="${S.day === i}" aria-label="${dateLong(t)}${i >= DAYS_WEATHER ? ', tidal predictions only' : ''}">${parts(t).day}</button>`; }).join('')}</div>`;
  dlg.querySelector('.x').onclick = () => dlg.close();
  dlg.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { dlg.close(); set({ day: +b.dataset.d, t: null, exact: false }); }));
  dlg.showModal();
}
function marineInfo() {
  const dlg = $('#dlg');
  dlg.innerHTML = `<div class="ovh"><h2>About Marine Activity</h2><button class="x" aria-label="Close">${I.close}</button></div>
    <p class="sub">Vessels reported: unique vessels reporting in the named waterway over the last 15 minutes. Ferries are a subset of that total, and the vessel types add up to it. In this testing prototype these numbers are placeholders that show how the card works; they are not real reports.</p>
    <p class="sub">Live sources planned: AIS vessel reports, ferry schedules and real-time feeds (NYC Ferry, Staten Island Ferry, NY Waterway, Governors Island), and Coast Guard Broadcast and Local Notices to Mariners.</p>
    <p class="sub">Not all vessels carry AIS or transmit continuously. No reports does not mean no vessels. Counts are never a safety rating.</p>
    <p class="sub">Active notices are live NWS alerts for this area and link to Notifications.</p>`;
  dlg.querySelector('.x').onclick = () => dlg.close(); dlg.showModal();
}

// ---------- map handlers ----------
onMap('station', (s) => { closePlace(); set({ focus: { kind: 'station', id: s.id, name: s.name, sub: `NOAA current station ${s.id}${s.type === 'S' ? ' · event times only' : ''}`, lat: s.lat, lon: s.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet }); });
onMap('tide', (t) => { closePlace(); set({ focus: { kind: 'tide', id: t.id, name: t.name, sub: `NOAA tide station ${t.id}`, lat: t.lat, lon: t.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet }); });
onMap('place', (p) => openPlace(p));
onMap('water', (pt) => {
  if (!$('#ov-place').hidden || !$('#ov-layers').hidden) { closePlace(); toggleLayers(false); return; }
  const near = PLACES.map((x) => ({ x, d: nm(pt, x) })).sort((a, b) => a.d - b.d)[0];
  set({ focus: { kind: 'water', id: 'w' + pt.lat.toFixed(4) + pt.lon.toFixed(4), name: near && near.d < 1.5 ? `${near.x.waterway} near ${near.x.name}` : 'Selected point', sub: `Area reading · ${pt.lat.toFixed(4)}, ${(-pt.lon).toFixed(4)} W`, lat: pt.lat, lon: pt.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet });
});
onMap('rotate', (b) => { const n = $('#needle'); if (n) n.setAttribute('transform', `rotate(${-b} 16 16)`); });

// ---------- data for the inspected location and day ----------
let lastKey = '';
function loadForLoc() {
  const p = loc(), key = `${p.lat},${p.lon},${S.day},${!!S.cst},${!!S.tst}`;
  if (key === lastKey) return; lastKey = key;
  ensureWx(p); ensureWaves(p);
  const st = primaryStation(p); if (st) ensureCurrent(st, dayStart());
  const nt = nearestTide(p); if (nt) ensureTide(nt.s.id, dayStart());
}

// ---------- connection status ----------
function renderNet() {
  const n = S.net, el = $('#net'), t = n.lastOk ? timeLabel(n.lastOk) : null;
  let m = '';
  if (n.offline) m = t ? `No connection. Showing data loaded at ${t}.` : 'No connection. Conditions load when you reconnect.';
  else if (n.noaa === 'error' && n.nws === 'error') m = 'NOAA and NWS could not be reached. Readings without data show a dash.';
  else if (n.noaa === 'error') m = 'NOAA predictions could not be reached. Current and Tide Height may be missing.';
  else if (n.nws === 'error') m = 'NWS forecast could not be reached. Wind and Weather may be missing.';
  el.hidden = !m; if (m) el.innerHTML = `<i aria-hidden="true"></i><span>${m}</span>`;
}

// ---------- render loop ----------
let lastSheet = null;
on(() => {
  document.body.dataset.sheet = S.sheet;
  if (S.sheet !== lastSheet) { place(S.sheet); lastSheet = S.sheet; }
  loadForLoc();
  const st = primaryStation(); if (st && S.cev[st.id] === undefined) ensureCurrent(st, dayStart());
  renderDock(); renderExpanded(); renderMap(); renderNet();
  const ret = $('#c-ret'), away = isAway();
  ret.dataset.state = away ? 'away' : 'at'; ret.setAttribute('aria-disabled', String(!away));
  ret.setAttribute('aria-label', away ? `Return to ${S.ref.name}` : `At reference: ${S.ref.name}`); ret.title = ret.getAttribute('aria-label');
  const al = (S.alerts || []).length; $('#c-bell').innerHTML = I.bell + (al ? `<span class="badge">${al}</span>` : ''); $('#c-bell').setAttribute('aria-label', `Notifications${al ? ', ' + al + ' active' : ''}`);
  const lc = Object.values(S.layers).filter(Boolean).length; $('#c-layers').innerHTML = I.layers + `<span class="count">${lc}</span>`; $('#c-layers').setAttribute('aria-label', `Layers, ${lc} on`);
  if (!$('#ov-layers').hidden) renderLayers();
  if (location.hash === '#notifications') $('#screen').innerHTML = notificationsHTML(), $('#n-back')?.addEventListener('click', () => history.back());
});

// ---------- boot ----------
initDock(actions); initExpanded(actions);
initSheet((state, vis) => { setPadding(vis); setTimeout(() => getMap() && getMap().resize(), 340); if (state === 'expanded') renderExpanded(true); });
initMap((msg) => { const s = $('#map-status'); s.hidden = !msg; if (msg) s.innerHTML = `<strong>Map unavailable</strong>${esc(msg)}`; });
route();
place(S.sheet, false);
loadStations(); loadOnce();
setInterval(() => { if (S.t == null) emit(); }, 60e3); // keep "Now" current
emit();
