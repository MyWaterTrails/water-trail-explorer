// My Water Trails · Explore testing prototype (fresh build from the v13 study, on the Water Trail Explorer data layer).
import { S, placeCat, placeTypeName, set, on, emit, loc, isAway, placeById, PLACES, loadStations, loadOnce, loadAlerts, retryNws, refreshAll, ensureObs, ensureWx, ensureTide, ensureCurrent, ensureWaves, primaryStation, nearestTide, dayStart, DEFAULT_LAYER_STATE, DAYS_TIDE, DAYS_WEATHER, loadWindObs } from './store.js';
import { initMap, renderMap, applyBase, onMap, flyTo, setPadding, resetNorth, getMap, markerCount, markerShown, waterCheck, arrowAudit, waterNames } from './ui/map.js';
import { stationTypes } from './data/noaa.js';
import { isMarineAlert, nwsLevel, NWS_LEVELS } from './data/nws.js';
import VERIFY from './data/verify.json';
import { initSheet, place, visible } from './ui/sheet.js';
import { initDock, renderDock } from './ui/dock.js';
import { initExpanded, renderExpanded, scrollToSection } from './ui/expanded.js';
import { I, arrowG, slackBar, SPATIAL_ICON, DATA_ICON, tideSquare } from './icons.js';
import { $, $$, esc, timeLabel, dateLong, nm, fmtDist, lsSet, card, HOUR, parts, weekday, UNITS, setUnits, windU, shortName, coordLabel } from './util.js';

window.__mwt = { S, set, dayStart, getMap, waterCheck, arrowAudit, refresh: refreshAll, placeZones: (id) => [placeById[id]?.nwsZone, placeById[id]?.nwsMarineZone].filter(Boolean) }; // test hook

// ---------- actions ----------
const actions = {
  returnToRef() { set({ focus: null, place: null, measure: null }); flyTo(S.ref, mapPad()); },
  inspectEvent(t) {
    // Exact published event: select its day, its exact time, and show the map (Partial) so the arrows are visible.
    let day = 0; for (let d = 0; d <= DAYS_TIDE; d++) if (t >= dayStart(d) && t < dayStart(d + 1)) { day = d; break; }
    let ev = false; for (const a of Object.values(S.cev)) { const e = a.find((x) => x.t === t); if (e) { ev = e.ty; break; } }
    set({ day, t, exact: ev, sheet: S.sheet === 'expanded' && innerWidth < 900 ? 'partial' : S.sheet });
  },
  openDate, openPlace: (id) => openPlace(placeById[id]),
  expandTo(k) { if (k === 'wind' || k === 'weather') set({ atmoTab: k, weatherView: 'charts' }); else set({ tideView: 'charts' }); set({ sheet: 'expanded' }); setTimeout(() => { renderExpanded(true); scrollToSection(k); }, 60); },
  marineInfo, openNotices: () => go('notifications-marine'), sectionInfo: (k) => sectionInfo(k), openGlossary: () => openGlossary(),
};
const mapPad = () => (innerWidth >= 900 ? 0 : visible(S.sheet === 'expanded' ? 'partial' : S.sheet));

// ---------- navigation (MWT-024: Explore | Route | Trip | Settings) ----------
const TABS = [['explore', 'Explore', I.explore], ['route', 'Route', I.route], ['trip', 'Trip', I.trip], ['settings', 'Settings', I.settings]];
$('#nav .bar').innerHTML = TABS.map(([k, n, ic]) => `<a href="#${k}" data-tab="${k}" aria-label="${n}">${ic}<span>${n}</span></a>`).join('');
function go(screen) { if (location.hash.slice(1) !== screen) location.hash = screen; else route(); }
/** What the phone actually renders, to compare with the design (11 px badge, 38 to 56 px arrows). */
function displayCheck() {
  const vv = window.visualViewport, l = document.querySelector('.mk.cur .lbl'), a = document.querySelector('.mk.cur .arw');
  const row = (k, v) => `<li>${k}: ${esc(String(v))}</li>`;
  let out = row('Screen', `${innerWidth} × ${innerHeight} px · pixel ratio ${devicePixelRatio} · zoom ${vv ? vv.scale.toFixed(2) : 'n/a'}`);
  if (l) { const c = getComputedStyle(l), r = l.getBoundingClientRect(); out += row('Speed badge text', `${c.fontSize} ${c.fontWeight} ${c.fontFamily.split(',')[0]} · badge ${Math.round(r.width)} × ${Math.round(r.height)} px · text adjust ${c.webkitTextSizeAdjust || c.textSizeAdjust || 'n/a'}`); }
  else out += row('Speed badge text', 'no current arrow on screen');
  if (a) out += row('Arrow size', `${a.offsetWidth} × ${a.offsetHeight} px (unrotated)`);
  const t = document.querySelector('#t-label'); if (t) out += row('Sheet time text', getComputedStyle(t).fontSize);
  return out;
}
/** The alerts screen. Drawn when opened, and again whenever the alerts change (loading, failed, retried, refreshed),
 *  keeping the scroll position; before, it kept whatever it showed when it was opened. */
let noticesShown;
function renderNotices() {
  const h = location.hash.slice(1), scr = $('#screen'), y = scr.scrollTop;
  scr.innerHTML = notificationsHTML(h === 'notifications-marine'); noticesShown = S.alerts; scr.scrollTop = y;
  $('#n-all')?.addEventListener('click', () => go('notifications'));
  scr.querySelector('#n-back')?.addEventListener('click', () => history.back());
}
function route() {
  const h = location.hash.slice(1) || 'explore', scr = $('#screen');
  const tab = ['route', 'trip', 'settings'].includes(h) ? h : 'explore';
  $$('#nav a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.body.dataset.screen = h === 'explore' || h === '' ? '' : tab === 'explore' ? 'sub' : 'tab';
  if (h === 'explore' || h === '') { scr.hidden = true; return; }
  scr.hidden = false; scr.scrollTop = 0;
  if (h === 'notifications' || h === 'notifications-marine') { renderNotices(); return; } // renderNotices binds Back
  else if (h === 'diag') {
    // Hidden diagnostics (open the app link with #diag): what NOAA and NWS returned on this device. Not linked from the UI.
    const vis = (S.cst || []).length, loaded = (S.cst || []).filter((x) => S.cev[x.id]).length;
    const fails = Object.entries(S.cfail || {}).slice(0, 12).map(([id, m]) => `<li>${esc(id)}: ${esc(String(m))}</li>`).join('');
    const near = (S.cst || []).map((x) => ({ x, d: nm(S.ref, x) })).sort((a, b) => a.d - b.d).slice(0, 12)
      .map(({ x, d }) => `<li>${esc(x.id)} ${esc(shortName(x.name))} · ${x.type} · bin ${x.bin ?? '-'} · ${d.toFixed(1)} nmi · ${S.cev[x.id] ? S.cev[x.id].length + ' events' : S.cfail[x.id] ? 'failed' : 'not loaded'}</li>`).join('');
    scr.innerHTML = `<h1>Diagnostics</h1><p class="sub">Build ${esc(typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev')} · ${esc(new Date().toLocaleString())}</p>
      <div class="card"><h2>NOAA current stations</h2><p>${vis} listed in the harbor · ${loaded} with predictions loaded · ${Object.keys(S.cfail || {}).length} failed · ${(S.cst || []).filter((x) => markerShown(x.id)).length} drawn on the map now</p><p class="sub">NOAA type codes received: ${esc(JSON.stringify(stationTypes))}</p><ol class="sub">${near}</ol>${fails ? `<p><strong>Errors</strong></p><ul class="sub">${fails}</ul>` : ''}</div>
      <div class="card"><h2>Display check</h2><ul class="sub">${displayCheck()}</ul></div>
      <div class="card"><h2>Other sources</h2><ul class="sub"><li>Tide stations: ${(S.tst || []).length} · drawn ${markerCount('tide')}</li><li>Data station markers drawn: ${markerCount('data')}</li><li>Water check: ${esc(waterCheck())}</li><li>Data stations: ${S.obs === false ? 'failed' : (S.obs || []).length}</li><li>Reference: ${esc(JSON.stringify({ id: S.ref.id, kind: S.ref.kind, name: S.ref.name }))}</li><li>Layers on: ${esc(Object.keys(S.layers).filter((k) => S.layers[k]).join(', '))}</li><li>Network: ${esc(JSON.stringify(S.net || {}))}</li></ul></div>
      <a class="btn" href="#explore" style="display:inline-grid;place-items:center;text-decoration:none">Back to Explore</a>`;
  }
  else if (h === 'settings') {
    const seg = (k, opts) => `<div class="seg wide" role="group" aria-label="${k === 'wind' ? 'Wind speed' : 'Distance'} units">${opts.map(([v, l]) => `<button data-unit="${k}" data-v="${v}" aria-pressed="${UNITS[k] === v}">${l}</button>`).join('')}</div>`;
    scr.innerHTML = `<h1>Settings</h1><p class="sub">Units are saved on this device.</p>
      <div class="card units"><h2>Units</h2>
        <div class="urow"><span><strong>Wind speed</strong><span class="sub">Knots is the marine standard used in NWS marine forecasts.</span></span>${seg('wind', [['kt', 'Knots'], ['mph', 'mph']])}</div>
        <div class="urow"><span><strong>Distance</strong><span class="sub">Distances to places, visibility and measurements.</span></span>${seg('dist', [['mi', 'Miles'], ['nmi', 'Nautical miles'], ['km', 'Kilometers']])}</div>
        <p class="sub">Current speed is always in knots, as NOAA publishes it. Tide Height and waves are in feet.</p></div>
      <div class="card"><button class="linkrow" disabled><span><strong>Profile</strong><span class="sub">Profile lives in Settings. Not part of this test.</span></span></button></div>
      <a class="btn" href="#explore" style="display:inline-grid;place-items:center;text-decoration:none">Back to Explore</a>`;
    scr.querySelectorAll('[data-unit]').forEach((btn) => (btn.onclick = () => { setUnits(btn.dataset.unit, btn.dataset.v); route(); emit(); renderExpanded(true); }));
  }
  else scr.innerHTML = `<h1>${h === 'route' ? 'Route' : 'Trip'}</h1><p class="sub">${h === 'route' ? 'Routes' : 'Trip planning'} is outside this Explore test.</p><a class="btn" href="#explore" style="display:inline-grid;place-items:center;text-decoration:none">Back to Explore</a>`;
  scr.querySelector('#n-back')?.addEventListener('click', () => history.back());
}
addEventListener('hashchange', route);

// Notice card (owner decision, Dec 19): Figma component "Notice card" (Level Warning / Advisory / Information).
// The level comes from the NWS alert name paddlers already know; the no-alerts state and the forecast stay neutral.
// Colour by NWS type: Warning red; Watch and Advisory amber (Figma has no Watch variant yet; the label keeps the NWS term);
// Statement and other information blue.
const noticeLevel = (ev = '') => { const t = nwsLevel(ev); return [t === 'Warning' ? 'warn' : t === 'Watch' || t === 'Advisory' ? 'adv' : 'inf', t]; };
const nwsPart = (desc, key) => { const m = (desc || '').match(new RegExp('\\*\\s*' + key + '\\.\\.\\.([\\s\\S]*?)(?=\\n\\s*\\n\\s*\\*|$)')); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; };
function noticeCard(a) {
  const [cls, label] = noticeLevel(a.event);
  const what = nwsPart(a.desc, 'WHAT') || (a.desc || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  const where = nwsPart(a.desc, 'WHERE');
  const until = a.ends ? new Date(a.ends).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'further notice';
  return `<article class="notice lv-${cls}"><div class="lvl"><span class="lic" aria-hidden="true">${cls === 'inf' ? 'i' : '!'}</span>${label} · ${esc(a.event)}</div>
    <h3>${esc(a.event)}</h3>${what ? `<p class="sum">${esc(what)}</p>` : ''}
    <p class="meta">Until ${esc(until)}${where ? `<br>${esc(where)}` : ''}</p><p class="src">${esc(a.sender || 'National Weather Service')}</p>
    ${a.desc && a.desc.replace(/\s+/g, ' ').trim().length > what.length + 20 ? `<details class="full"><summary>Full alert</summary><p>${esc(a.desc)}</p></details>` : ''}</article>`;
}
// Example notices for testing (owner request, Dec 19): one real recent notice per level, from the Figma "Notice card"
// examples, so testers see every level even when NWS has no active alert. Always under their own heading, after the live
// content, and stated as examples, never as current alerts. Remove after testing (EXAMPLES_ON).
const EXAMPLES_ON = true;
const NOTICE_EXAMPLES = [
  { cls: 'warn', label: 'Warning', type: 'Safety zone', title: 'No entry near Pier 66, Hudson River', sum: 'Coast Guard safety zone for Hudson Tunnel Project construction. Vessels and people may not enter unless the Captain of the Port, New York, authorizes it.', when: 'Through Sat, Jan 20, 2029', where: 'Hudson River, Manhattan · near Pier 66', src: 'US Coast Guard · Federal Register 2026-09145' },
  { cls: 'adv', label: 'Advisory', type: 'Small Craft Advisory', title: 'Small Craft Advisory', sum: 'West winds 10 to 15 kt and seas 3 to 5 ft. Conditions will be hazardous to small craft.', when: 'Fri, Dec 18, 5 PM to Sat, Dec 19, 6 AM (ended)', where: 'Sandy Hook, NJ to Montauk Point, NY, out 20 nm', src: 'National Weather Service, Upton, NY' },
  { cls: 'adv', label: 'Advisory', type: 'Aid to navigation', title: 'Erie Basin Entrance Light 2 extinguished', sum: 'Reported to the Coast Guard, not yet verified. Mariners are urged to use caution in the area.', when: 'Since Mon, Nov 23 · until further notice', where: 'Erie Basin, Red Hook, Brooklyn', src: 'US Coast Guard Sector New York · BNM 0573-26' },
  { cls: 'inf', label: 'Information', type: 'Bridge', title: 'Pulaski Bridge out of service', sum: 'The drawbridge is out of service after a truck hit one of its warning gates. No estimated return to service.', when: 'Since Tue, Nov 17 · until further notice', where: 'Newtown Creek, between Brooklyn and Queens', src: 'US Coast Guard Sector New York · BNM 0566-26' },
];
const exampleCard = (e) => `<article class="notice lv-${e.cls} example" aria-label="Sample data: ${esc(e.title)}"><div class="lvl"><span class="lic" aria-hidden="true">${e.cls === 'inf' ? 'i' : '!'}</span>${e.label} · ${esc(e.type)}<span class="badge smpl">Sample data</span></div>
    <h3>${esc(e.title)}</h3><p class="sum">${esc(e.sum)}</p><p class="meta">${esc(e.when)}<br>${esc(e.where)}</p><p class="src">${esc(e.src)}</p></article>`;
function examplesHTML() {
  if (!EXAMPLES_ON) return '';
  // directly under the Notifications title, each card badged Sample data (owner decision, Dec 19)
  return `<div class="exhead"><h2 style="font-size:17px;margin:14px 0 4px">Example notices</h2><span class="badge smpl">Sample data</span></div>
    <p class="sub">Recent real notices, one for each level, so you can see how they look. Shown as of Dec 18 and not checked since: for what is in effect now, see the live alerts below and the Coast Guard.</p>${NOTICE_EXAMPLES.map(exampleCard).join('')}
    <h2 style="font-size:17px;margin:22px 0 4px">${'Live from NWS'}</h2>`;
}
function notificationsHTML(marineOnly = false) {
  const all = S.alerts || [], al = marineOnly ? all.filter(isMarineAlert) : all, others = all.length - al.length;
  const none = marineOnly ? '<div class="notice"><h3>No active marine notices</h3><p>The National Weather Service has no active marine alerts for this area right now.</p></div>' : '<div class="notice"><h3>No active alerts</h3><p>The National Weather Service has no active alerts for this area right now.</p></div>';
  return `<button class="back" id="n-back">‹ Explore</button><h1>${marineOnly ? 'Marine notices' : 'Notifications'}</h1>
    <p class="sub">${marineOnly ? 'Active NWS marine alerts' : 'Active NWS alerts'} for ${esc(S.ref.name)} and the harbor. Live from the National Weather Service.</p>
    ${marineOnly && others > 0 ? `<button class="linkrow" id="n-all"><span>Show all NWS alerts (${all.length})</span></button>` : ''}
    ${examplesHTML()}
    ${S.alerts === false ? '<div class="notice"><p>NWS alerts could not be loaded.</p><button class="retry" data-retry="nws">Try again</button></div>' : S.alerts == null ? '<div class="notice"><p>Loading NWS alerts…</p></div>' : al.length ? [...al].sort((x, y) => NWS_LEVELS.indexOf(nwsLevel(x.event)) - NWS_LEVELS.indexOf(nwsLevel(y.event))).map(noticeCard).join('') : none}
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
  ['Environmental conditions', 'currents', 'Current arrows', 'NOAA current stations and the NOAA harbor model. Arrows grow with speed.'],
  ['Environmental conditions', 'data', 'Data stations', 'NOAA stations that measure conditions now: water level, wind, temperature and real-time current meters. Tap for the latest readings.'],
  ['Environmental conditions', 'tides', 'Tide height', 'NOAA tide prediction stations. Tap for Tide Height.'],
  ['Environmental conditions', 'spatial', 'Spatial currents', 'Small arrows showing the direction of the water between stations, from the NOAA harbor model.'],
  ['Places & access', 'launch', 'Launch & Landing', 'Places to start or finish a paddle.'],
  ['Places & access', 'landing', 'Shore Stops', 'Places to pause along the way. Street access varies.'],
];
// Map type thumbnails (owner approved, Dec 21, adapted from the v2.5 review design). Satellite and Nautical Chart show a
// real tile of the harbor; if it can't load, the label still works.
const TILE_SAT = 'https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer/export?bbox=-8240523.15,4967795.34,-8238077.16,4970241.33&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image';
const TILE_CHART = 'https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/ENCOnline/MapServer/exts/MaritimeChartService/MapServer/export?bbox=-8240523.15,4967795.34,-8238077.16,4970241.33&bboxSR=102100&imageSR=102100&size=256,256&format=png&transparent=false&f=image';
const BASE_OPTS = [
  ['standard', 'Standard', '<svg viewBox="0 0 96 64" aria-hidden="true"><rect width="96" height="64" fill="#2A6C8C"/><path d="M0 0h58l-10 22 14 8-6 34H0z" fill="#E7ECE6"/><path d="M48 22h22v5H47zM46 34h24v5H45zM44 46h26v5H43z" fill="#E7ECE6"/><path d="M8 0v64M0 20h52M30 0l-6 64" stroke="#fff" stroke-width="2"/><path d="M62 0h34v20H70z" fill="#CFE3C4"/></svg>'],
  ['satellite', 'Satellite', `<img src="${TILE_SAT}" alt="" loading="lazy" onerror="this.remove()">`],
  ['chart', 'Nautical Chart', `<img src="${TILE_CHART}" alt="" loading="lazy" onerror="this.remove()">`],
];
// Layer rows carry the same mark the map draws for that layer (owner request, Dec 19)
function layerIcon(k) {
  if (k === 'currents') return arrowG;
  if (k === 'data') return `<span class="pmk data">${DATA_ICON}</span>`;
  if (k === 'tides') return tideSquare;
  if (k === 'spatial') return SPATIAL_ICON;
  return `<span class="pmk place ${k}"><i></i></span>`;
}
/** Open the expanded sheet at Data, Sources & Glossary, with the accordion open. */
function openGlossary() {
  set({ sheet: 'expanded' });
  setTimeout(() => { const d = document.getElementById('srcacc'); if (d) { d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); d.querySelector('summary')?.focus({ preventScroll: true }); } }, 350);
}
function toggleLayers(open) {
  const ov = $('#ov-layers'), show = open ?? ov.hidden;
  ov.hidden = !show; $('#c-layers').setAttribute('aria-expanded', String(show));
  if (show) { closePlace(); renderLayers(); ov.querySelector('.x').focus(); }
}
function renderLayers() {
  const cats = [...new Set(LAYERS.map((l) => l[0]))];
  $('#ov-layers').innerHTML = `<div class="ovh"><h2>Layers</h2><button class="x" aria-label="Close layers">${I.close}</button></div>
    <div class="lcat">Map type</div><div class="bases" role="group" aria-label="Map type">${BASE_OPTS.map(([k, n, th]) => `<button data-base="${k}" aria-pressed="${S.base === k}"><span class="th">${th}</span><span class="bn">${n}</span></button>`).join('')}</div>
    ${cats.map((c) => `<div class="lcat">${c}</div>` + LAYERS.filter((l) => l[0] === c).map(([, k, n, d]) => `<button class="lrow" role="switch" aria-checked="${!!S.layers[k]}" data-layer="${k}"><span class="lic2" aria-hidden="true">${layerIcon(k)}</span><span class="t"><b>${n}</b><small>${d}</small></span><span class="sw" aria-hidden="true"></span></button>`).join('')).join('')}
    <button class="linkrow" id="l-key"><span>Map key and glossary</span>${I.chev}</button>
    <button class="btn" id="l-reset" style="margin-top:12px">Reset to defaults</button>
    <p class="note">Your reference launch always shows.</p>`;
  const ov = $('#ov-layers');
  ov.querySelector('.x').onclick = () => toggleLayers(false);
  ov.querySelectorAll('[data-layer]').forEach((b) => (b.onclick = () => set({ layers: { ...S.layers, [b.dataset.layer]: !S.layers[b.dataset.layer] } })));
  ov.querySelectorAll('[data-base]').forEach((b) => (b.onclick = () => { set({ base: b.dataset.base }); toggleLayers(false); $('#c-layers').focus(); }));
  ov.querySelector('#l-reset').onclick = () => set({ layers: { ...DEFAULT_LAYER_STATE }, base: 'standard' });
  ov.querySelector('#l-key').onclick = () => { toggleLayers(false); openGlossary(); };
}

// ---------- data station overlay: latest Actual readings ----------
function openStation(o) {
  if (!o) return; toggleLayers(false); S.place = null; S.station = o; ensureObs(o); renderStation();
}
function renderStation() {
  const o = S.station, ov = $('#ov-place'); if (!o) return;
  const r = S.obsLatest[o.id], at = (t) => timeLabel(t);
  const rows = [];
  if (r && !r.error) {
    if (r.cur) rows.push(['Current (measured)', `${r.cur.kt.toFixed(1)} kt toward ${card(r.cur.dir)} ${Math.round(r.cur.dir)}°`, at(r.cur.t)]);
    if (r.wl) rows.push(['Water level', `${r.wl.ft.toFixed(1)} ft above MLLW`, at(r.wl.t)]);
    if (r.wind) { const u = windU(), k = (v) => Math.round(UNITS.wind === 'mph' ? v * 1.150779 : v); rows.push(['Wind', `${k(r.wind.kt)} ${u} from ${card(r.wind.dir)}${r.wind.gust != null ? ` · G${k(r.wind.gust)}` : ''}`, at(r.wind.t)]); }
    if (r.air) rows.push(['Air temp', `${Math.round(r.air.f)}°F`, at(r.air.t)]);
    if (r.water) rows.push(['Water temp', `${Math.round(r.water.f)}°F`, at(r.water.t)]);
  }
  const isTide = (S.tst || []).some((t) => t.id === o.id);
  const kinds = [o.wl && 'Water level', (o.wl || o.met) && 'Weather', o.cur && 'Real-time current meter'].filter(Boolean).join(' · ');
  ov.innerHTML = `<div class="ovh"><h2>${esc(shortName(o.name))}</h2><button class="x" aria-label="Close ${esc(shortName(o.name))}">${I.close}</button></div>
    <p class="meta">NOAA data station ${esc(o.id)} · ${kinds} · ${fmtDist(nm(S.ref, o))} from ${esc(S.ref.name)}</p>
    ${!r ? '<p class="sub">Loading the latest readings…</p>' : r.error ? '<p class="sub">The latest readings could not be loaded.</p>' : rows.length ? `<table class="obs"><tbody>${rows.map(([a, b, c]) => `<tr><th scope="row">${a}</th><td>${b}</td><td class="t">${c}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">No reading in the last 3 hours.</p>'}
    <p class="sub" style="margin:8px 0 10px">Actual · Point · NOAA CO-OPS measurements, preliminary and not quality controlled. A missing value is not zero.</p>
    <div class="acts">${isTide ? '<button class="btn" data-a="tide">Tide Height here</button>' : ''}<button class="btn" data-a="cond">View conditions here</button></div>`;
  ov.hidden = false;
  ov.querySelector('.x').onclick = closePlace;
  ov.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
    const sub = `NOAA data station ${o.id}`;
    closePlace(); set({ focus: { kind: b.dataset.a === 'tide' ? 'tide' : 'water', id: o.id, name: shortName(o.name), sub, lat: o.lat, lon: o.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet });
  }));
}

// ---------- place overlay ----------
// Verification status from the MWT Locations Register (public fields only: status, date checked, source and its link).
const fmtDay = (iso) => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
function verifyLine(p) {
  const v = VERIFY[p.id]; if (!v || !v.status) return '';
  const src = v.url ? ` · <a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.by || 'Source')}</a>` : v.by ? ` · ${esc(v.by)}` : '';
  if (v.status === 'Verified current') return `<p class="vstat"><b>Verified</b> ${esc(fmtDay(v.asOf))}${src}</p>`;
  if (v.status === 'Partially verified') return `<p class="vstat"><b>Partly verified</b> ${esc(fmtDay(v.asOf))}${src}. Some details not yet confirmed.</p>`;
  if (/changed|unavailable/i.test(v.status)) return `<div class="cond"><b>Changed or unavailable:</b> access may no longer be as described.</div>`;
  return `<p class="vstat"><b>Not yet verified</b> against a current source.</p>`;
}
function openPlace(p) {
  if (!p) return; toggleLayers(false); S.place = p; const ov = $('#ov-place');
  const tn = placeTypeName(p), isRef = S.ref.id === p.id, d = nm(S.ref, p);
  ov.innerHTML = `<div class="ovh"><h2 id="ov-place-t">${esc(p.officialName || p.name)}</h2><button class="x" aria-label="Close ${esc(p.name)}">${I.close}</button></div>
    <p class="meta">${tn} · ${esc(p.waterway)} · ${esc(p.borough)}${isRef ? ' · Your reference launch' : ` · ${fmtDist(d)} straight line from ${esc(S.ref.name)}`}</p>
    ${verifyLine(p)}
    ${p.condition ? `<div class="cond"><b>Condition:</b> ${esc(p.condition)}</div>` : ''}
    ${p.access ? `<div class="cond"><b>Access:</b> ${esc(p.access)}</div>` : ''}
    <p class="desc">${esc(p.desc)}</p><p class="sub" style="margin:-4px 0 10px">${esc(p.manager ? 'Managed by ' + p.manager + '. ' : '')}Confirm access and conditions before you go.</p>
    <div class="acts">${isRef ? '' : '<button class="btn pri" data-a="ref">Set as launch</button>'}<button class="btn" data-a="cond">View conditions here</button>${isRef ? '' : '<button class="btn" data-a="measure">Distance from launch</button>'}</div>`;
  ov.hidden = false; set({ place: p });
  ov.querySelector('.x').onclick = closePlace;
  ov.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
    const a = b.dataset.a;
    if (a === 'ref') { lsSet('mwt14-ref', p.id); closePlace(); set({ ref: { kind: 'place', id: p.id, name: p.name, sub: `${p.waterway} · ${p.borough}`, lat: p.lat, lon: p.lon }, focus: null, measure: null }); loadAlerts(); loadForLoc(); loadWindObs(); }
    if (a === 'cond') { closePlace(); set({ focus: { kind: 'place', id: p.id, name: p.name, sub: `${p.waterway} · ${p.borough}`, lat: p.lat, lon: p.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet }); }
    if (a === 'measure') { closePlace(); set({ measure: { to: p } }); showMeasure(p); }
  }));
  ov.querySelector('.x').focus();
}
function closePlace() { $('#ov-place').hidden = true; S.station = null; if (S.place) set({ place: null }); }
function showMeasure(p) {
  const ov = $('#ov-measure'), d = nm(S.ref, p);
  ov.innerHTML = `<div class="ovh"><h2>${fmtDist(d)}</h2><button class="x" aria-label="Clear measurement">${I.close}</button></div><p class="sub">Straight-line distance from ${esc(S.ref.name)} to ${esc(p.name)}. Not a paddling route; it may cross land.</p>`;
  ov.hidden = false; ov.querySelector('.x').onclick = () => { ov.hidden = true; set({ measure: null }); };
}

// ---------- date dialog: month by month, 12 months ahead (owner decision, Dec 18). NOAA publishes tide and current
// predictions a year out; NWS weather covers the next 7 days. ----------
const fMonth = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long', year: 'numeric' });
function openDate(page) {
  const dlg = $('#dlg'), noon = (i) => dayStart(i) + 12 * HOUR;
  const mk = (i) => { const q = parts(noon(i)); return q.year * 12 + q.month - 1; };
  const first = mk(0), last = mk(DAYS_TIDE);
  if (page == null) page = mk(S.day);
  page = Math.max(first, Math.min(last, page));
  const days = []; for (let i = 0; i <= DAYS_TIDE; i++) if (mk(i) === page) days.push(i);
  const lead = (() => { const q = parts(noon(days[0])); return new Date(Date.UTC(q.year, q.month - 1, q.day)).getUTCDay(); })(); // weekday of the first shown day
  dlg.innerHTML = `<div class="ovh"><h2 id="dialog-title">Choose a date</h2><button class="x" aria-label="Close">${I.close}</button></div>
    <div class="calnav"><button class="mprev" aria-label="Previous month" ${page <= first ? 'disabled' : ''}>${I.down}</button><b>${fMonth.format(noon(days[0]))}</b><button class="mnext" aria-label="Next month" ${page >= last ? 'disabled' : ''}>${I.down}</button></div>
    <div class="calgrid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<span class="w">${x}</span>`).join('')}${'<span></span>'.repeat(lead)}${days.map((i) => { const t = noon(i); return `<button data-d="${i}" aria-pressed="${S.day === i}" aria-label="${dateLong(t)}${i >= DAYS_WEATHER ? ', tides and currents only' : ''}">${parts(t).day}</button>`; }).join('')}</div>
    <p class="sub calnote">Tides and currents: 12 months ahead. Weather: next 7 days.</p>
    <button class="btn" id="cal-today" style="width:100%">Today</button>`;
  dlg.querySelector('.x').onclick = () => dlg.close();
  dlg.querySelector('.mprev').onclick = () => openDate(page - 1);
  dlg.querySelector('.mnext').onclick = () => openDate(page + 1);
  dlg.querySelector('#cal-today').onclick = () => { dlg.close(); set({ day: 0, t: null, exact: false }); };
  dlg.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { dlg.close(); set({ day: +b.dataset.d, t: null, exact: false }); }));
  if (!dlg.open) dlg.showModal();
  (dlg.querySelector('[aria-pressed=true]') || dlg.querySelector('.calnav b'))?.focus?.({ focusVisible: false });
}
// ⓘ on each Explore section (owner request, Dec 19): what the numbers are and where they come from; terms in the Glossary.
const SECTION_INFO = {
  tidal: ['About Tidal Conditions', [
    'Current: NOAA predictions for the current station named under the chart. Flood flows in from the sea, Ebb flows out, and Slack is the turn between them. Max Flood and Max Ebb are the strongest predicted flows of the day.',
    'Predictions come from the tide cycle alone. Wind, river flow and rain can shift the timing and speed on the day.',
    'Between stations, arrows show the NOAA harbor model. Near a station the two can differ in timing.',
    'Tide Height: NOAA predicted water level above MLLW, the average of the lower low tides.']],
  weather: ['About Weather Conditions', [
    'Wind: earlier hours of today are measured on the water at the nearest NOAA station that reports; later hours are the NWS forecast. Hours or gusts a station did not measure use the forecast.',
    'Wind is named by the direction it comes from. G13 kt is the strongest gust expected, a short burst above the steady wind.',
    'Feels like is the NWS apparent temperature: how cold or warm it feels with wind chill or humidity.',
    'Weather and Precipitation: the NWS forecast for this 2.5 km grid square. Day and night icons follow this place\'s sunrise and sunset.',
    'Rain (in) in the List is the expected rain in each hour. NWS forecasts rain for periods of several hours, so each hour is an even share of that total. A dash means no value, not zero.',
    'Today\'s high and low cover the whole day: hours before the forecast begins use temperatures measured at the nearest NWS station.']],
  swell: ['About Swell & Wave Energy', [
    'Here is the NWS marine forecast for the zone that covers this water, written by NWS forecasters in New York. It gives one range for the whole zone, so sheltered water near the shore is often calmer.',
    'Height is the significant wave height: the average of the highest third of waves. Some waves are taller.',
    'Outside the harbor is the NWS wave forecast at the harbor entrance (buoy 44065) and the buoy\'s latest measurement. Ocean swell loses most of its height before it reaches sheltered water, so it is context, not conditions at your launch.',
    'Wave Energy (kJ) is the energy in one wavelength per metre of wave crest, from height and period, the same convention Surf-Forecast uses. It is a deep-water figure, so in shallow harbor water it reads high. In the marine forecast it shows only where NWS gives a wave detail with a period; when it lists more than one wave train, their energy is added.']],
};
function sectionInfo(k) {
  const [t, ps] = SECTION_INFO[k] || []; if (!t) return;
  const dlg = $('#dlg');
  dlg.innerHTML = `<div class="ovh"><h2 id="dialog-title">${t}</h2><button class="x" aria-label="Close">${I.close}</button></div>${ps.map((x) => `<p class="sub">${esc(x)}</p>`).join('')}
    <button class="linkrow" id="i-gl"><span>Map key and glossary</span>${I.chev}</button>`;
  dlg.querySelector('.x').onclick = () => dlg.close();
  dlg.querySelector('#i-gl').onclick = () => { dlg.close(); openGlossary(); };
  dlg.showModal();
}
function marineInfo() {
  // What the ⓘ must explain (Marine Activity spec, Dec 19): sources, method, coverage, reporting delays, limitations.
  const dlg = $('#dlg');
  dlg.innerHTML = `<div class="ovh"><h2 id="dialog-title">About Marine Activity</h2><button class="x" aria-label="Close">${I.close}</button></div>
    <p class="sub"><b>In this test:</b> vessel numbers are sample values that show how the card works. They are not real reports. Active notices are live NWS alerts.</p>
    <p class="sub"><b>Vessels reported:</b> unique vessels reporting by AIS in the named waterway over the last 15 minutes. Ferries are a subset of that total, and the vessel types add up to it.</p>
    <p class="sub"><b>Coverage and delays:</b> AIS reaches the app with a delay of a few minutes, and coverage varies by waterway. Many small craft, including kayaks, do not carry AIS, and some vessels transmit only now and then.</p>
    <p class="sub"><b>Ferries:</b> counted from AIS reports. Published ferry schedules are planned service, not observed vessels, and are never counted as traffic.</p>
    <p class="sub"><b>Active notices:</b> live NWS marine alerts for this area, counted the same way as the Marine notices list they open. Coast Guard Broadcast and Local Notices to Mariners will be added.</p>
    <p class="sub">No reports does not mean no vessels. Counts are not a safety rating, and the app never predicts where vessels will be.</p>`;
  dlg.querySelector('.x').onclick = () => dlg.close(); dlg.showModal();
}


// ---------- map handlers ----------
onMap('station', (s) => { closePlace(); set({ focus: { kind: 'station', id: s.id, name: shortName(s.name), sub: `NOAA current station ${s.id}`, lat: s.lat, lon: s.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet }); });
onMap('tide', (t) => { closePlace(); set({ focus: { kind: 'tide', id: t.id, name: shortName(t.name), sub: `NOAA tide station ${t.id}`, lat: t.lat, lon: t.lon }, sheet: S.sheet === 'map' ? 'partial' : S.sheet }); });
onMap('place', (p) => openPlace(p));
onMap('data', (o) => openStation(o));
onMap('water', (pt) => {
  if (!$('#ov-place').hidden || !$('#ov-layers').hidden) { closePlace(); toggleLayers(false); return; }
  // Named by place, not by station (owner decision, Dec 18), in this order: a launch or landing within 0.3 nmi ("Off
  // Valentino Pier"); a small named cove or inlet within 0.2 nmi; the waterway of a launch or landing within 0.6 nmi;
  // a larger bay on the map within 2.5 nmi; a cove or inlet within 1.5 nmi; else "Open water". Coordinates always
  // sit on the second line.
  const near = PLACES.filter((x) => x.type === 'launch' || x.type === 'landing').map((x) => ({ x, d: nm(pt, x) })).sort((a, b) => a.d - b.d)[0];
  const wn = waterNames(pt);
  const name = near && near.d <= 0.3 ? 'Off ' + near.x.name
    : wn.small && wn.small.d <= 0.2 ? wn.small.name
    : near && near.d <= 0.6 ? near.x.waterway.split(',')[0]
    : wn.large ? wn.large.name
    : wn.small && wn.small.d <= 1.5 ? wn.small.name
    : 'Open water';
  set({ focus: { kind: 'water', id: 'w' + pt.lat.toFixed(4) + pt.lon.toFixed(4), name, sub: `Area reading · ${coordLabel(pt.lat, pt.lon)}`, lat: pt.lat, lon: pt.lon, model: pt.model || null }, sheet: S.sheet === 'map' ? 'partial' : S.sheet });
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
  else if (Object.keys(S.cgone || {}).length) m = 'Some NOAA current stations could not be loaded. The harbor model fills in where it covers.';
  el.hidden = !m; if (m) el.innerHTML = `<i aria-hidden="true"></i><span>${m}</span>`;
}

// ---------- render loop ----------
let lastSheet = null;
on(() => {
  document.body.dataset.sheet = S.sheet;
  if (S.sheet !== lastSheet) { place(S.sheet); lastSheet = S.sheet; }
  loadForLoc();
  const st = primaryStation(); if (st && S.cev[st.id] === undefined) ensureCurrent(st, dayStart());
  renderDock(); renderExpanded(); renderMap(); applyBase(); renderNet();
  if (/^#notifications(-marine)?$/.test(location.hash) && S.alerts !== noticesShown) renderNotices();
  { const bd = $('#map-badge'), net = $('#net'); bd.hidden = S.base !== 'chart'; bd.style.top = net && !net.hidden && net.offsetHeight ? `${net.offsetTop + net.offsetHeight + 6}px` : ''; } // below the status banner when it shows
  const ret = $('#c-ret'), away = isAway();
  ret.dataset.state = away ? 'away' : 'at'; ret.setAttribute('aria-disabled', String(!away));
  ret.setAttribute('aria-label', away ? `Return to ${S.ref.name}` : `At reference: ${S.ref.name}`); ret.title = ret.getAttribute('aria-label');
  const al = (S.alerts || []).length; $('#c-bell').innerHTML = I.bell + (al ? `<span class="badge">${al}</span>` : ''); $('#c-bell').setAttribute('aria-label', `Notifications${al ? ', ' + al + ' active' : ''}`);
  const lc = Object.values(S.layers).filter(Boolean).length; $('#c-layers').innerHTML = I.layers + `<span class="count">${lc}</span>`; $('#c-layers').setAttribute('aria-label', `Layers, ${lc} on`);
  if (!$('#ov-layers').hidden) renderLayers();
  if (S.station && !$('#ov-place').hidden) renderStation();
  if (location.hash === '#diag') route();
  if (location.hash === '#notifications' || location.hash === '#notifications-marine') renderNotices();
});

// ---------- boot ----------
initDock(actions); initExpanded(actions);
initSheet((state, vis) => { setPadding(vis); setTimeout(() => getMap() && getMap().resize(), 340); if (state === 'expanded') renderExpanded(true); });
initMap((msg) => { const s = $('#map-status'); s.hidden = !msg; if (msg) s.innerHTML = `<strong>Map unavailable</strong>${esc(msg)}`; });
route();
place(S.sheet, false);
loadStations(); loadOnce();
document.addEventListener('click', (e) => { if (e.target.closest('[data-retry="nws"]')) retryNws(); }); // Try again on NWS could-not-be-loaded messages
setInterval(() => { if (S.t == null) emit(); }, 60e3); // keep "Now" current
emit();

// Escape closes the open panel: Layers, or a place or station card (audit, Dec 18)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (!$('#ov-layers').hidden) { toggleLayers(false); $('#c-layers').focus(); return; }
  if (!$('#ov-place').hidden) closePlace();
});
