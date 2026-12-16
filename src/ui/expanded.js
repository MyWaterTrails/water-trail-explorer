// Expanded sheet (Explore spec v1.2 architecture): day selector, Tidal Conditions (stacked Current and Tide Height
// charts or one event list), Weather Conditions (Wind / Weather / Precipitation tabs or the Across list),
// Visibility / Sunset / Water temp, Swell & Wave Energy, Marine activity, nearby places, and sources.
import { S, set, loc, isAway, dayStart, primaryStation, pred, tidePred, nearestTide, wxFor, wavesFor, ensureWaves, PLACES, tidalOnly, DAYS_TIDE } from '../store.js';
import { currentReading } from '../reading.js';
import { timeChart } from './charts.js';
import { I, wxIcon } from '../icons.js';
import { currentAt, tideAt, slackName } from '../data/noaa.js';
import { valueAt } from '../data/nws.js';
import { wavePowerKW } from '../data/waves.js';
import { sunTimes } from '../data/sun.js';
import { $, $$, esc, timeLabel, hourLabel, dateLabel, weekday, card, deg3, nm, fmtDist, HOUR, clamp, localMidnight, parts, wv as windV, windU, visV, distU, shortName } from '../util.js';

let sig = '', A = null;
const svgSm = (icon, px = 18) => icon.replace('class="i"', `class="i" style="width:${px}px;height:${px}px"`);

export function initExpanded(actions) {
  A = actions;
  const e = $('#exp');
  e.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.day != null) set({ day: +d.day, t: null, exact: false });
    else if (d.group === 'tidal') set({ tideView: d.mode });
    else if (d.group === 'weather') set({ weatherView: d.mode });
    else if (d.tab) set({ atmoTab: d.tab });
    else if (d.event) actions.inspectEvent(+d.event);
    else if (d.place) actions.openPlace(d.place);
    else if (b.id === 'x-cal') actions.openDate();
    else if (b.id === 'x-ret') { if (isAway()) actions.returnToRef(); }
    else if (b.id === 'x-back') set({ sheet: 'partial' });
    else if (b.id === 'm-info') actions.marineInfo();
    else if (b.id === 'm-notices') actions.openNotices();
    else if (b.id === 'm-toggle') { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); $('#m-types').hidden = !o; b.querySelector('span').textContent = o ? 'Hide details' : 'View details'; }
  });
}

export function renderExpanded(force) {
  if (S.sheet !== 'expanded' && innerWidth < 900) return;
  const p = loc(), st = primaryStation(p), nt = nearestTide(p), w = wxFor(p), wv = wavesFor(p);
  if (wv === undefined) ensureWaves(p);
  const s2 = [p.kind, p.id || p.lat, S.day, S.tideView, S.weatherView, S.atmoTab, isAway(), st && (S.cev[st.id] || []).length, st && (S.cser[st.id] || []).length, nt && (S.thl[nt.s.id] || []).length, nt && (S.tser[nt.s.id] || []).length, !!w, wv ? 1 : wv === null ? 0 : -1, !!S.model, S.buoy ? 1 : 0, S.water ? 1 : 0, (S.alerts || []).length, !!S.zone, S.net.offline].join('|');
  if (!force && s2 === sig) return; sig = s2;
  const scroll = $('#exp').scrollTop;
  const d0 = dayStart(), d1 = dayStart(S.day + 1), today = S.day === 0;
  $('#exp').innerHTML = `
    <div class="exp-head">
      <button class="back" id="x-back" aria-label="Show the map with partial conditions">${svgSm(I.down, 16)} Map</button>
      <div class="locrow"><div class="nm"><h1>${esc(p.name)}</h1><p>${esc(p.sub || '')}</p></div><button class="retbtn" id="x-ret" data-state="${isAway() ? 'away' : 'at'}" aria-disabled="${!isAway()}" aria-label="${isAway() ? 'Return to ' + esc(S.ref.name) : 'At reference: ' + esc(S.ref.name)}">${I.ret}</button></div>
      ${daysHTML()}
    </div>
    <div class="datectx"><strong>${today ? 'Today' : dateLabel(d0)}</strong> · ${tidalOnly() ? 'Tidal predictions only. Weather forecasts reach 7 days.' : 'Local time'}</div>
    <article class="card" id="g-tidal">${safe('Tidal Conditions', () => tidalHTML(p, st, nt))}</article>
    <article class="card" id="g-weather">${safe('Weather Conditions', () => weatherHTML(p, w))}</article>
    ${safe('', () => secondaryHTML(p, w))}
    <article class="card" id="g-swell">${safe('Swell & Wave Energy', () => swellHTML(p, wv))}</article>
    <article class="card" id="g-marine">${safe('Marine Activity', () => marineHTML(p))}</article>
    <article class="card">${safe('Nearby launches & landings', () => nearbyHTML(p))}</article>
    <article class="card" id="g-sources">${safe('Data & sources', () => sourcesHTML(p, st, nt, w, wv))}</article>`;
  $('#exp').scrollTop = scroll;
  try { mountCharts(p, st, nt, w, wv, d0, d1); } catch (e) { console.error('[MWT] charts', e); }
}

/** One section failing (unexpected live data) must not take the rest of the sheet with it. */
function safe(title, fn) {
  try { return fn(); } catch (e) { console.error('[MWT] section', title, e); return title ? `<div class="ghead"><h2>${esc(title)}</h2></div><p class="note">This section could not be drawn from the data received.</p>` : ''; }
}

function daysHTML() {
  const q = [0, 1, 2, 3, 4].map((i) => { const t = dayStart(i) + 12 * HOUR; return `<button data-day="${i}" aria-pressed="${S.day === i}" aria-label="${i === 0 ? 'Today' : dateLabel(t)}">${i === 0 ? 'Today' : weekday(t)}<br>${parts(t).day}</button>`; }).join('');
  return `<div class="days"><div class="q" role="group" aria-label="Forecast date">${q}</div><button class="cal" id="x-cal" aria-label="Choose another date, up to 14 days ahead" aria-pressed="${S.day > 4}">${svgSm(I.cal, 19)}</button></div>`;
}

// ---------------- Tidal Conditions ----------------
function tidalHTML(p, st, nt) {
  const seg = `<div class="seg" role="group" aria-label="Tidal conditions display"><button data-group="tidal" data-mode="charts" aria-pressed="${S.tideView === 'charts'}">Chart</button><button data-group="tidal" data-mode="list" aria-pressed="${S.tideView === 'list'}">List</button></div>`;
  const cr = currentReading(Date.now(), p);
  const curSrc = st ? `NOAA ${esc(shortName(st.name))} (${st.id})${nm(p, st) > 0.05 ? ' · ' + fmtDist(nm(p, st)) : ''} · Predicted · Point${st.type === 'S' ? ' · event times only' : ''}` : 'No NOAA current station nearby';
  const tideSrc = nt ? `NOAA ${esc(shortName(nt.s.name))} (${nt.s.id})${nt.d > 0.05 ? ' · ' + fmtDist(nt.d) : ''} · Predicted · Point · MLLW` : 'No NOAA tide station nearby';
  const modelLine = cr.model ? `<p class="note">Harbor model here now: ${cr.model.kt.toFixed(1)} kt toward ${card(cr.model.dir)} (Forecast · Area, ${cr.model.cells} model cells within 0.4 nmi). The model and the station are different methods; both are shown.</p>` : S.model ? `<p class="note">The NOAA harbor model has no water cell within 0.4 nmi here (narrow channels are not resolved).</p>` : '';
  if (S.tideView === 'list') return `<div class="ghead"><h2>Tidal Conditions</h2>${seg}</div>${eventList(st, nt)}<p class="note">Slack, maximum Flood and maximum Ebb from ${st ? 'NOAA ' + esc(st.name) : 'the nearest NOAA current station'}; High and Low from ${nt ? 'NOAA ' + esc(nt.s.name) : 'the nearest tide station'}, MLLW. Slack is never inferred from High or Low. Tap an event to see the map at that exact time.</p>`;
  return `<div class="ghead"><h2>Tidal Conditions</h2>${seg}</div>
    <section class="part" id="p-current"><div class="phead">${svgSm(I.current)}<h3>Current</h3></div><div class="sub">${curSrc}</div><div class="readout"></div><div class="ch"></div>
      <div class="readout2 sub" id="slack-ctx"></div>${modelLine}</section>
    <section class="part" id="p-tide"><div class="phead">${svgSm(I.tide)}<h3>Tide Height</h3></div><div class="sub">${tideSrc}</div><div class="readout"></div><div class="ch"></div></section>`;
}

function eventList(st, nt) {
  const d0 = dayStart(), d1 = dayStart(S.day + 1), now = Date.now();
  const cur = st && S.cev[st.id] ? S.cev[st.id].filter((e) => e.t >= d0 && e.t < d1).map((e) => ({ t: e.t, kind: e.ty, label: e.ty === 'slack' ? slackName(S.cev[st.id], e) : e.ty === 'flood' ? 'Max Flood' : 'Max Ebb', v: e.ty === 'slack' ? '0.0 kt' : Math.abs(e.v).toFixed(1) + ' kt', go: true })) : [];
  const tid = nt && S.thl[nt.s.id] ? S.thl[nt.s.id].filter((e) => e.t >= d0 && e.t < d1).map((e) => ({ t: e.t, kind: 'tide', label: e.type === 'H' ? 'High' : 'Low', v: e.v.toFixed(1) + ' ft', go: true, hl: e.type })) : [];
  const rows = [...cur, ...tid].sort((a, b) => a.t - b.t);
  if (!rows.length) return `<p class="note">${S.net.noaa === 'error' ? 'NOAA predictions could not be loaded.' : 'Loading NOAA events…'}</p>`;
  const ic = (r) => r.kind === 'slack' ? '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4.5"/><path d="M2 12h3M19 12h3"/></svg>'
    : r.kind === 'tide' ? (r.hl === 'H' ? '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 19q4.5-4 9 0t9 0M12 15V4m-4 4 4-4 4 4"/></svg>' : '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 19q4.5-4 9 0t9 0M12 3v11m-4-4 4 4 4-4"/></svg>')
    : r.kind === 'ebb' ? `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15M6 13l6 6 6-6"/></svg>`
    : `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M6 11l6-6 6 6"/></svg>`;
  let html = '', placedNow = false;
  for (const r of rows) {
    if (S.day === 0 && !placedNow && r.t > now) { html += `<tr class="nowrow"><td colspan="3">Now · ${timeLabel(now)}</td></tr>`; placedNow = true; }
    const cls = (r.kind === 'slack' ? 'slackr' : r.kind) + (S.day === 0 && r.t < now ? ' past' : '');
    html += `<tr class="${cls}"><td>${timeLabel(r.t)}</td><td><button class="go lab" data-event="${r.t}" aria-label="Show map at ${r.label}, ${timeLabel(r.t)}">${ic(r)}<span>${r.label}</span></button></td><td>${r.v}</td></tr>`;
  }
  return `<table class="evlist"><thead><tr><th>Time</th><th>Event</th><th>Value</th></tr></thead><tbody>${html}</tbody></table>`;
}

// ---------------- Weather Conditions ----------------
function weatherHTML(p, w) {
  const seg = `<div class="seg" role="group" aria-label="Weather conditions display"><button data-group="weather" data-mode="charts" aria-pressed="${S.weatherView === 'charts'}">Chart</button><button data-group="weather" data-mode="list" aria-pressed="${S.weatherView === 'list'}">List</button></div>`;
  const head = `<div class="ghead"><h2>Weather Conditions</h2>${tidalOnly() ? '' : seg}</div>`;
  if (tidalOnly()) return head + `<p class="note">NWS forecasts reach 7 days. Wind, weather and precipitation for ${dateLabel(dayStart())} are not published yet.</p>`;
  if (!w) return head + `<p class="note">${S.net.nws === 'error' ? 'The NWS forecast could not be loaded.' : 'Loading the NWS forecast…'}</p>`;
  const src = `<p class="note">NWS forecast grid ${esc(w.g.cell)} · Forecast · Area · updated ${timeLabel(Date.parse(w.g.updated))} · Wind is named by the direction it comes from.</p>`;
  if (S.weatherView === 'list') return head + acrossHTML(w) + src;
  const tabs = ['wind', 'weather', 'precip'].map((k) => `<button role="tab" data-tab="${k}" aria-selected="${S.atmoTab === k}">${k === 'wind' ? 'Wind' : k === 'weather' ? 'Weather' : 'Precipitation'}</button>`).join('');
  let panel = '';
  const hrs = dayHrs(), g = w.g;
  if (S.atmoTab === 'wind') {
    const ws = hrs.map((t) => windV(valueAt(g.wind, t))).filter((v) => v != null), gs = hrs.map((t) => windV(valueAt(g.gust, t))).filter((v) => v != null);
    const sum = ws.length ? `${Math.round(Math.min(...ws))}–${Math.round(Math.max(...ws))} ${windU()}` : 'No wind forecast for this day';
    const gsum = gs.length ? `Gusts up to ${Math.round(Math.max(...gs))} ${windU()}` : '';
    panel = `<div class="readout wsum" data-sum="${esc(sum)}" data-gust="${esc(gsum)}"></div><div class="ch" id="ch-wind"></div><div class="legend"><span><i class="ln"></i>Wind</span><span><i class="ln dash"></i>Gusts</span><span class="grow"></span><span class="sub">Arrows: where the wind blows</span></div>`;
  } else if (S.atmoTab === 'weather') {
    const t = S.day === 0 ? Math.floor(Date.now() / HOUR) * HOUR : dayStart() + 12 * HOUR;
    const temps = hrs.map((h) => valueAt(g.temp, h)).filter((v) => v != null), tx = textAt(w, t);
    panel = `<div style="display:flex;justify-content:space-between;align-items:flex-end;margin:6px 0 4px"><div><div class="big">${valueAt(g.temp, t) != null ? Math.round(valueAt(g.temp, t)) + '<small>°F</small>' : '—'}</div><div style="font-weight:600;margin-top:4px">${esc(tx?.text || '')}</div></div><div class="sub" style="text-align:right">${temps.length ? `H ${Math.round(Math.max(...temps))}° · L ${Math.round(Math.min(...temps))}°` : ''}<br>${S.day === 0 ? 'Now' : 'Midday'}</div></div>
      <div class="hstrip" tabindex="0" aria-label="Hourly temperature and chance of rain, scroll sideways">${hrs.map((h) => { const x = textAt(w, h); return `<div class="${S.day === 0 && h === Math.floor(Date.now() / HOUR) * HOUR ? 'now' : ''}"><span class="t">${hourLabel(h)}</span>${svgSm(wxIcon(x?.text, x?.day), 24)}<span class="m">${valueAt(g.temp, h) != null ? Math.round(valueAt(g.temp, h)) + '°' : '—'}</span><span class="p">${valueAt(g.pop, h) != null ? Math.round(valueAt(g.pop, h)) + '%' : ''}</span></div>`; }).join('')}</div>`;
  } else {
    const pops = hrs.map((h) => valueAt(g.pop, h) ?? 0), q = hrs.map((h) => valueAt(g.qpf, h) ?? 0), total = q.reduce((a, b) => a + b, 0);
    const wet = hrs.filter((h, i) => q[i] > 0.004);
    panel = `<div class="metrics" style="grid-template-columns:repeat(3,1fr)"><div><span class="sub">Rain window</span><strong>${wet.length ? hourLabel(wet[0]) + '–' + hourLabel(wet[wet.length - 1] + HOUR) : 'None'}</strong></div><div><span class="sub">Peak chance</span><strong>${Math.round(Math.max(0, ...pops))}%</strong></div><div><span class="sub">Day total</span><strong>${total.toFixed(2)} <small>in</small></strong></div></div>
      <div class="readout"></div><div class="ch" id="ch-rain"></div><p class="note">Bars: expected rain each hour (NWS amount per forecast period, spread evenly by hour). Line: chance of rain. Missing hours are not zero.</p>`;
  }
  return head + `<div class="tabs-in" role="tablist" aria-label="Weather">${tabs}</div><section role="tabpanel">${panel}</section>` + src;
}
const dayHrs = () => { const a = dayStart(), b = dayStart(S.day + 1), out = []; for (let t = a; t < b; t += HOUR) out.push(t); return out; };
const textAt = (w, t) => (w.text || []).filter((x) => x.t <= t).pop() || null;
function acrossHTML(w) {
  const g = w.g, hrs = dayHrs().filter((h) => S.day > 0 || h >= Math.floor(Date.now() / HOUR) * HOUR), nowH = Math.floor(Date.now() / HOUR) * HOUR;
  const c = (h) => (h === nowH ? ' class="nowc"' : '');
  const f = (m, h, fn) => { const v = valueAt(m, h); return v == null ? '<span aria-label="no value">–</span>' : fn(v); };
  const row = (label, fn, aria) => `<tr><th scope="row"${aria ? ` aria-label="${aria}"` : ''}>${label}</th>${hrs.map((h) => `<td${c(h)}>${fn(h)}</td>`).join('')}</tr>`;
  return `<div class="across" tabindex="0" aria-label="Hourly forecast table, scroll sideways"><table><thead><tr><th>Time</th>${hrs.map((h) => `<th${c(h)}>${h === nowH ? 'Now<br>' : ''}${hourLabel(h)}</th>`).join('')}</tr></thead><tbody>
    ${row('Weather', (h) => { const x = textAt(w, h); return svgSm(wxIcon(x?.text, x?.day), 20); })}
    ${row('Air temp (°F)', (h) => f(g.temp, h, (v) => Math.round(v) + '°'))}
    ${row('Wind', (h) => f(g.dir, h, (v) => `<svg viewBox="0 0 24 24" style="transform:rotate(${(v + 180) % 360}deg)" aria-label="blowing toward ${card((v + 180) % 360)}"><path d="M12 20V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`))}
    ${row('From', (h) => f(g.dir, h, (v) => card(v)), 'Wind from, compass point')}
    ${row('Bearing (°)', (h) => f(g.dir, h, (v) => Math.round(v) + '°'), 'Wind from, degrees')}
    ${row(`Speed (${windU()})`, (h) => f(g.wind, h, (v) => Math.round(windV(v))))}
    ${row(`Gust (${windU()})`, (h) => f(g.gust, h, (v) => Math.round(windV(v))))}
    ${row('Rain (%)', (h) => f(g.pop, h, (v) => Math.round(v) + '%'), 'Chance of rain, percent')}
    ${row('Rain (in)', (h) => f(g.qpf, h, (v) => v.toFixed(2)), 'Expected rain in the hour, inches')}
  </tbody></table></div><p class="note">Rain (%) is the chance of rain. Rain (in) is the expected amount in the hour starting at the time shown. A dash means no forecast value, not zero.</p>`;
}

// ---------------- Secondary row ----------------
function secondaryHTML(p, w) {
  const t = S.t ?? (S.day === 0 ? Date.now() : dayStart() + 12 * HOUR), h = Math.floor(t / HOUR) * HOUR;
  const vis = w && !tidalOnly() ? valueAt(w.g.vis, h) : null;
  const sun = sunTimes(dayStart() + 12 * HOUR, p.lat, p.lon);
  const wt = S.water;
  return `<div class="sec">
    <div><span class="lb">${svgSm(I.eye, 15)}Visibility</span><strong>${vis != null ? (vis >= 10 ? Math.round(visV(10)) + '+' : visV(vis) < 1 ? visV(vis).toFixed(1) : Math.round(visV(vis))) + ` <small>${distU()}</small>` : '—'}</strong><span class="s">${vis != null ? 'NWS forecast' : tidalOnly() ? 'Forecast to 7 days' : w ? 'No forecast value' : 'Loading'}</span></div>
    <div><span class="lb">${svgSm(I.sunset, 15)}Sunset</span><strong>${timeLabel(sun.set).replace(/ ?([AP]M)/, ' <small>$1</small>')}</strong><span class="s">Calculated</span></div>
    <div><span class="lb">${svgSm(I.therm, 15)}Water temp</span><strong>${wt ? Math.round(wt.f) + '<small>°F</small>' : '—'}</strong><span class="s">${wt ? `NOAA ${esc(wt.name)}, ${timeLabel(wt.t)}` : wt === false ? 'No recent reading' : 'Loading'}</span></div></div>`;
}

// ---------------- Swell & Wave Energy ----------------
function swellHTML(p, wv) {
  const head = `<div class="ghead"><h2>Swell & Wave Energy</h2></div>`;
  const b = S.buoy, z = S.zone;
  const zoneTxt = z && z.periods && z.periods[0] ? (z.periods[0].text.match(/(Waves[^.]*\.|Seas[^.]*\.)/) || [])[0] : null;
  const buoyLine = b ? `<p class="note"><b>Observed offshore:</b> ${b.hFt.toFixed(1)} ft, dominant period ${b.dpd ?? '–'} s${b.from != null ? `, from ${card(b.from)} ${deg3(b.from)}` : ''} at ${timeLabel(b.t)} · NDBC buoy 44065, New York Harbor Entrance (Actual · Point, about 15 nmi outside the Narrows).</p>` : '';
  const zoneLine = zoneTxt ? `<p class="note"><b>NWS marine forecast, New York Harbor (ANZ338), ${esc(z.periods[0].name)}:</b> ${esc(zoneTxt)}</p>` : '';
  if (wv === undefined) return head + `<p class="note">Loading the NWS wave forecast…</p>` + buoyLine + zoneLine;
  if (!wv) return head + `<p class="note">No NWS wave forecast grid covers this location or the nearby harbor water.</p>` + buoyLine + zoneLine;
  if (tidalOnly()) return head + `<p class="note">NWS wave forecasts reach about 7 days; ${dateLabel(dayStart())} is not published yet.</p>` + buoyLine;
  const g = wv.g, at = wv.at, hrs = dayHrs().filter((h, i) => i % 3 === 0 && (S.day > 0 || h >= Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR));
  const rows = hrs.map((h) => { const H = valueAt(g.waveH, h), T = valueAt(g.waveP, h) ?? valueAt(g.waveP2, h), D = valueAt(g.swellD, h) ?? valueAt(g.waveD, h); return { h, H, T, D, kw: wavePowerKW(H, T) }; });
  const sel = rows.find((r) => r.H != null) || rows[0];
  const where = at.here ? 'this location' : `${esc(at.name)}, ${fmtDist(nm(p, at))} away (the nearest forecast cell over water)`;
  const fmtH = (v) => (v == null ? '–' : v < 1 ? '<1' : v.toFixed(1));
  return head + `<div class="sub">NWS wave forecast for ${where} · Forecast · Area · 3-hour steps</div>
    <div class="metrics"><div><span class="sub">Height</span><strong>${fmtH(sel?.H)} <small>ft</small></strong></div><div><span class="sub">Period</span><strong>${sel?.T != null ? Math.round(sel.T) : '–'} <small>s</small></strong></div><div><span class="sub">From</span><strong>${sel?.D != null ? card(sel.D) : '–'}</strong><span class="sub">${sel?.D != null ? deg3(sel.D) : ''}</span></div><div><span class="sub">Energy</span><strong>${sel?.kw != null ? sel.kw.toFixed(1) : '–'} <small>kW/m</small></strong></div></div>
    <div class="readout"></div><div class="ch" id="ch-swell"></div>
    <table class="wtable" aria-label="Wave forecast every 3 hours"><tr><th scope="row">Time</th>${rows.map((r) => `<td>${hourLabel(r.h)}</td>`).join('')}</tr>
      <tr><th scope="row">Height</th>${rows.map((r) => `<td>${fmtH(r.H)} ft</td>`).join('')}</tr>
      <tr><th scope="row">From</th>${rows.map((r) => `<td>${r.D != null ? card(r.D) : '–'}</td>`).join('')}</tr>
      <tr><th scope="row">Period</th>${rows.map((r) => `<td>${r.T != null ? Math.round(r.T) + ' s' : '–'}</td>`).join('')}</tr>
      <tr><th scope="row">Energy</th>${rows.map((r) => `<td>${r.kw != null ? r.kw.toFixed(1) : '–'}<span class="energy" style="opacity:${r.kw != null ? clamp(0.25 + r.kw / 6, 0.25, 1) : 0.15}"></span></td>`).join('')}</tr></table>
    <p class="note">Energy is wave power per metre of wave crest, calculated from height and period with the standard deep-water formula (about 0.49 × H² × T, H in metres). It is an estimate: harbor water is shallow, so real wave power is lower. Method to be validated.</p>` + buoyLine + zoneLine;
}

// ---------------- Marine activity ----------------
// Owner decision (Dec 15): placeholder numbers demonstrate the card where no live source is connected yet.
// Not labeled on screen (owner decision: closed testing, not distributed). Active notices stay live (NWS).
// Explained in the info popover and in docs/explore-v14.md.
const MARINE_SAMPLE = { total: 18, ferries: 6, types: [['Ferries', 6], ['Tugs & towing', 4], ['Cargo', 2], ['Other known types', 3], ['Unclassified', 3]] };
function marineHTML(p) {
  const al = S.alerts || [], marine = al.filter((a) => /marine|small craft|gale|storm|coastal|flood|fog|surf|freezing spray|special/i.test(a.event));
  return `<div class="ghead"><h2>Marine Activity</h2><button class="iconbtn" id="m-info" aria-label="About Marine Activity">${I.info}</button></div>
    <div class="mctx"><b>${esc(p.sub ? p.sub.split(' · ')[0] : 'New York Harbor')}</b><span>Last 15 minutes</span></div>
    <div class="counts"><div><strong>${MARINE_SAMPLE.total}</strong><span>Vessels reported</span></div><div><strong>${MARINE_SAMPLE.ferries}</strong><span>Ferries</span></div>
      <button id="m-notices" aria-label="${marine.length} active marine notices, live from NWS. Open Notifications"><strong>${S.alerts === false ? '—' : marine.length}</strong><span>Active notices ›</span></button></div>
    <button class="linkrow" id="m-toggle" aria-expanded="false" aria-controls="m-types" style="border-top:0;padding:8px 0;min-height:44px"><span>View details</span>${svgSm(I.down, 16)}</button>
    <div id="m-types" hidden><table class="wtable" aria-label="Sample vessel types">${MARINE_SAMPLE.types.map(([n, v]) => `<tr><td style="text-align:left">${n}</td><td style="text-align:right;font-weight:600">${v}</td></tr>`).join('')}</table></div>
    <p class="note">Based on available reports. Not all vessels are represented.</p>`;
}

// ---------------- Nearby & sources ----------------
function nearbyHTML(p) {
  const near = PLACES.map((x) => ({ x, d: nm(p, x) })).filter((o) => o.x.id !== p.id).sort((a, b) => a.d - b.d).slice(0, 4);
  return `<div class="ghead"><h2>Nearby launches & landings</h2></div>${near.map(({ x, d }) => `<button class="linkrow" data-place="${x.id}"><span><strong>${esc(x.name)}</strong><span class="sub">${x.type === 'launch' ? 'Launch' : x.type === 'pullin' ? 'Pull-in' : 'Landing'} · ${fmtDist(d)} straight line</span></span>${svgSm(I.chev, 18)}</button>`).join('')}`;
}
function sourcesHTML(p, st, nt, w, wv) {
  const li = [];
  if (st) li.push(`Current: NOAA CO-OPS current predictions, ${esc(st.name)} (${st.id}${st.bin != null ? ', bin ' + st.bin : ''}). ${st.type === 'H' ? 'Six-minute harmonic predictions; values between samples are estimated (≈).' : 'Subordinate station: event times only.'}`);
  if (S.model) li.push(`Harbor model: NOAA NYOFS surface currents, about 300 × 392 m cells at 4.5 m depth, run issued ${esc(String(S.model.meta.issue).slice(0, 16).replace('T', ' '))} UTC.`);
  if (nt) li.push(`Tide Height: NOAA CO-OPS predictions, ${esc(nt.s.name)} (${nt.s.id}), MLLW.`);
  if (w) li.push(`Wind, weather, rain, visibility: NWS forecast grid ${esc(w.g.cell)}, updated ${timeLabel(Date.parse(w.g.updated))}.`);
  if (wv) li.push(`Waves: NWS grid wave fields at ${esc(wv.at.name)}.`);
  if (S.buoy) li.push('Observed waves: NDBC 44065 via NERACOOS ERDDAP.');
  if (S.water) li.push(`Water temperature: NOAA ${esc(S.water.name)} (${S.water.id}), measured ${timeLabel(S.water.t)}.`);
  li.push('Sunset: calculated from the sun position.');
  li.push('Places: 2023 NYC Parks paddling map, with My Water Trails type corrections.');
  return `<div class="ghead"><h2>Data & sources</h2></div><ul class="srclist">${li.map((x) => `<li>${x}</li>`).join('')}</ul><p class="note">Testing prototype. Conditions inform your decision; they do not say whether a trip is safe. Not for navigation.</p>`;
}

// ---------------- charts ----------------
function mountCharts(p, st, nt, w, wv, d0, d1) {
  const now = S.day === 0 ? Date.now() : null;
  // current
  const cc = $('#p-current .ch');
  if (cc && st) {
    const pr = pred(st);
    if (pr && st.type === 'H' && pr.series.some((e) => e.t >= d0 && e.t <= d1)) {
      const pts = pr.series.filter((e) => e.t >= d0 - 6 * 60e3 && e.t <= d1 + 6 * 60e3);
      const mx = Math.max(1, Math.ceil(Math.max(...pts.map((e) => Math.abs(e.v)))));
      timeChart(cc, { t0: d0, t1: d1, yMin: -mx, yMax: mx, yStep: mx > 2 ? 1 : 0.5, yFmt: (v) => Math.abs(v), unit: 'kt', height: 180, nowT: now,
        topLabel: ['FLOOD', 'var(--line)'], botLabel: ['EBB', 'var(--ebb)'],
        lines: [{ pts, color: 'var(--line)', color2: 'var(--ebb)', split0: true, fill: true }],
        dots: pr.events.filter((e) => e.t >= d0 && e.t < d1).map((e) => ({ t: e.t, v: e.v, color: e.ty === 'slack' ? 'var(--slack)' : e.ty === 'ebb' ? 'var(--ebb)' : 'var(--line)', label: `${timeLabel(e.t)} ${e.ty}` })),
        aria: 'Current through the day. Use arrow keys to inspect by hour.', initial: null,
        summary: () => { const fl = pr.events.filter((e) => e.t >= d0 && e.t < d1 && e.ty === 'flood').sort((a, b) => b.v - a.v)[0], eb = pr.events.filter((e) => e.t >= d0 && e.t < d1 && e.ty === 'ebb').sort((a, b) => a.v - b.v)[0]; return `<strong>${fl ? 'Peak Flood ' + fl.v.toFixed(1) + ' kt' : ''}</strong><span>${eb ? 'Peak Ebb ' + Math.abs(eb.v).toFixed(1) + ' kt at ' + timeLabel(eb.t) : ''}</span>`; },
        readout: (t) => { const c = currentAt(st, pr, t); if (!c) return { a: '—' }; return { v: c.type === 'ebb' ? -c.kt : c.kt, a: c.type === 'slack' ? slackName(pr.events, c.event) : `${c.type === 'flood' ? 'Flood' : 'Ebb'} ${c.estimated ? '≈' : ''}${c.kt.toFixed(1)} kt`, b: c.dir != null ? `toward ${card(c.dir)} ${deg3(c.dir)}` : '' }; } });
    } else if (pr && pr.events.length) {
      const ev = pr.events.filter((e) => e.t >= d0 && e.t < d1);
      const mx = Math.max(1, Math.ceil(Math.max(1, ...ev.map((e) => Math.abs(e.v)))));
      timeChart(cc, { t0: d0, t1: d1, yMin: -mx, yMax: mx, yStep: mx > 2 ? 1 : 0.5, yFmt: (v) => Math.abs(v), unit: 'kt', height: 150, nowT: now, topLabel: ['FLOOD', 'var(--line)'], botLabel: ['EBB', 'var(--ebb)'],
        dots: ev.map((e) => ({ t: e.t, v: e.v, r: 4, color: e.ty === 'slack' ? 'var(--slack)' : e.ty === 'ebb' ? 'var(--ebb)' : 'var(--line)', label: `${timeLabel(e.t)} ${e.ty}` })),
        snap: 60e3, readout: (t) => { const e = ev.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), ev[0]); return e ? { v: e.v, a: e.ty === 'slack' ? slackName(ev, e) : `Max ${e.ty === 'flood' ? 'Flood' : 'Ebb'} ${Math.abs(e.v).toFixed(1)} kt`, b: 'published event ' + timeLabel(e.t) } : { a: '—' }; },
        summary: () => '<strong>Event times only</strong><span>NOAA publishes events, not a curve, here</span>' });
    } else cc.innerHTML = `<p class="note">${S.net.noaa === 'error' ? 'NOAA current predictions could not be loaded.' : 'Loading NOAA current predictions…'}</p>`;
    const ctx = $('#slack-ctx');
    if (ctx && pr) { const ref = S.day === 0 ? Date.now() : d0; const ns = pr.events.find((e) => e.ty === 'slack' && e.t > ref); ctx.innerHTML = ns ? `Next slack <button class="go" style="border:0;background:none;padding:0 2px;color:var(--label);text-decoration:underline;min-height:32px" data-event="${ns.t}">${timeLabel(ns.t)}${ns.t >= d1 ? ' ' + weekday(ns.t) : ''}</button>, ${Math.round((ns.t - ref) / 6e4 / 60 * 10) / 10} hr from ${S.day === 0 ? 'now' : 'midnight'}. Tap to show it on the map.` : ''; }
  }
  // tide
  const tc = $('#p-tide .ch');
  if (tc && nt) {
    const tp = tidePred(nt.s.id);
    if (tp) {
      const ser = tp.series.filter((e) => e.t >= d0 - 6 * 60e3 && e.t <= d1 + 6 * 60e3);
      const hl = tp.hilo.filter((e) => e.t >= d0 && e.t < d1);
      const pts = ser.length > 10 ? ser : (() => { const a = []; for (let t = d0; t <= d1; t += 15 * 60e3) { const v = tideAt(tp, t); if (v) a.push({ t, v: v.h }); } return a; })();
      const vals = [...pts.map((e) => e.v), ...hl.map((e) => e.v)], lo = Math.min(0, Math.floor(Math.min(...vals))), hi = Math.ceil(Math.max(...vals)) + 1;
      timeChart(tc, { t0: d0, t1: d1, yMin: lo, yMax: hi, yStep: hi - lo > 6 ? 2 : 1, unit: 'ft', height: 170, nowT: now, lines: [{ pts, color: 'var(--line)', fill: true }],
        dots: hl.map((e) => ({ t: e.t, v: e.v, color: 'var(--line)', label: `${e.type === 'H' ? 'High' : 'Low'} ${e.v.toFixed(1)} ft ${timeLabel(e.t)}` })), aria: 'Tide Height through the day',
        summary: () => hl.length ? `<strong>${hl.map((e) => `${e.type === 'H' ? 'High' : 'Low'} ${e.v.toFixed(1)} ft ${timeLabel(e.t)}`).slice(0, 2).join(' · ')}</strong><span>${hl.length > 2 ? '+' + (hl.length - 2) + ' more in List' : ''}</span>` : '',
        readout: (t) => { const v = tideAt(tp, t); return v ? { v: v.h, a: `${v.estimated ? '≈ ' : ''}${v.h.toFixed(1)} ft`, b: v.rising ? 'rising' : 'falling' } : { a: '—' }; } });
    } else tc.innerHTML = `<p class="note">${S.net.noaa === 'error' ? 'NOAA tide predictions could not be loaded.' : 'Loading NOAA tide predictions…'}</p>`;
  }
  // NWS forecasts start at the issue hour, so weather charts begin at the first forecast hour instead of leaving the morning empty
  const from = (m) => { for (let t = d0; t < d1; t += HOUR) if (valueAt(m, t) != null) return t; return d0; };
  // wind
  const wc = $('#ch-wind');
  if (wc && w) {
    const g = w.g, hrs = dayHrs(), ws = hrs.map((t) => ({ t, v: windV(valueAt(g.wind, t)) })), gs = hrs.map((t) => ({ t, v: windV(valueAt(g.gust, t)) }));
    const mx = Math.max(10, Math.ceil(Math.max(0, ...gs.map((x) => x.v ?? 0), ...ws.map((x) => x.v ?? 0)) / 5) * 5);
    const w0 = from(g.wind); const ch = timeChart(wc, { t0: w0, t1: d1, yMin: 0, yMax: mx, yStep: mx > 25 ? 10 : 5, unit: windU(), height: 200, nowT: now, snap: HOUR,
      lines: [{ pts: ws, color: 'var(--line)', fill: true, width: 2.4 }, { pts: gs, color: 'var(--gust)', dash: '4 3', width: 1.7 }],
      summary: () => `<strong>${esc(wc.previousElementSibling.dataset.sum)}</strong><span>${esc(wc.previousElementSibling.dataset.gust)}</span>`,
      readout: (t) => { const v = windV(valueAt(g.wind, t)), gu = windV(valueAt(g.gust, t)), dd = valueAt(g.dir, t); return v == null ? { a: '—' } : { v, a: `${Math.round(v)} ${windU()}${dd != null ? ' from ' + card(dd) + ' ' + Math.round(dd) + '°' : ''}`, b: gu != null ? 'gusts ' + Math.round(gu) + ' ' + windU() : '' }; } });
    const svg = wc.querySelector('svg'), NS = 'http://www.w3.org/2000/svg';
    for (let t = Math.ceil(w0 / (3 * HOUR)) * 3 * HOUR; t < d1; t += 3 * HOUR) { const dd = valueAt(g.dir, t); if (dd == null) continue; const x = 28 + ((t - w0) / (d1 - w0)) * (344 - 38); const a = document.createElementNS(NS, 'path'); a.setAttribute('d', 'M-5 0H5M1 -4L5 0L1 4'); a.setAttribute('transform', `translate(${x} 18) rotate(${(dd + 90) % 360})`); a.setAttribute('fill', 'none'); a.setAttribute('stroke', 'var(--muted)'); a.setAttribute('stroke-width', '1.5'); a.setAttribute('stroke-linecap', 'round'); svg.append(a); }
  }
  const rc = $('#ch-rain');
  if (rc && w) {
    const g = w.g, hrs = dayHrs(), qm = Math.max(0.1, Math.ceil(Math.max(0, ...hrs.map((t) => valueAt(g.qpf, t) ?? 0)) * 20) / 20);
    timeChart(rc, { t0: from(g.pop), t1: d1, yMin: 0, yMax: 100, yStep: 50, yFmt: (v) => v + '%', height: 170, nowT: now, snap: HOUR,
      bars: [{ pts: hrs.map((t) => ({ t, v: valueAt(g.qpf, t) != null ? (valueAt(g.qpf, t) / qm) * 100 : null })), color: 'var(--line)', opacity: 0.85 }],
      lines: [{ pts: hrs.map((t) => ({ t, v: valueAt(g.pop, t) })), color: 'var(--gust)', width: 1.8 }],
      summary: () => `<strong>Rain chance and amount</strong><span>bar height up to ${qm.toFixed(2)} in/h</span>`,
      readout: (t) => { const pp = valueAt(g.pop, t), q = valueAt(g.qpf, t); return { v: pp, a: pp != null ? Math.round(pp) + '% chance' : '—', b: q != null ? q.toFixed(2) + ' in expected' : '' }; } });
  }
  const sc = $('#ch-swell');
  if (sc && wv) {
    const g = wv.g, hrs = dayHrs(), mx = Math.max(2, Math.ceil(Math.max(0, ...hrs.map((t) => valueAt(g.waveH, t) ?? 0))));
    timeChart(sc, { t0: from(g.waveH), t1: d1, yMin: 0, yMax: mx, yStep: mx > 4 ? 2 : 1, unit: 'ft', height: 150, nowT: now, snap: HOUR,
      bars: [{ pts: hrs.filter((t, i) => i % 3 === 0).map((t) => ({ t, v: valueAt(g.waveH, t), w: 3 * HOUR })), color: 'var(--line)', opacity: 0.55 }],
      summary: () => '<strong>Wave height</strong><span>3-hour steps</span>',
      readout: (t) => { const H = valueAt(g.waveH, t), T = valueAt(g.waveP, t), D = valueAt(g.swellD, t) ?? valueAt(g.waveD, t); return H == null ? { a: '—' } : { v: H, a: `${H.toFixed(1)} ft${T != null ? ', ' + Math.round(T) + ' s' : ''}`, b: D != null ? 'from ' + card(D) : '' }; } });
  }
}

/** Scroll to a section after a dock shortcut. */
export function scrollToSection(k) {
  const id = k === 'current' ? '#p-current' : k === 'tide' ? '#p-tide' : '#g-weather';
  const el = $(id) || $('#g-tidal'); if (el) el.scrollIntoView({ block: 'start' });
  $('#exp').scrollTop -= 150;
}
