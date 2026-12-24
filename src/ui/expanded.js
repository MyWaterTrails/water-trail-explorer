// Expanded sheet (Explore spec v1.2 architecture): day selector, Tidal Conditions (stacked Current and Tide Height
// charts or one event list), Weather Conditions (Wind / Weather / Precipitation tabs or the Across list),
// Visibility / Sunset / Water temp, Swell & Wave Energy, Marine activity, nearby places, and sources.
import { S, placeCat, placeTypeName, loadState, set, loc, isAway, dayStart, primaryStation, pred, tidePred, nearestTide, wxFor, wavesFor, ensureWaves, marineFor, ensureMarine, HARBOR_ENTRANCE, PLACES, tidalOnly, viewT } from '../store.js';
import { currentReading } from '../reading.js';
import { timeChart } from './charts.js';
import { I, wxIcon, arrowG, slackBar, SPATIAL_ICON, DATA_ICON, tideSquare } from '../icons.js';
import { currentAt, tideAt, slackName } from '../data/noaa.js';
import { valueAt, isMarineAlert } from '../data/nws.js';
import { waveEnergyKJ, bearing as bearingTo } from '../data/waves.js';
import { parseMarinePeriod, periodDay } from '../data/marine.js';
import { sunTimes } from '../data/sun.js';
import { moonPhase, nextFullOrNew, moonIcon } from '../data/moon.js';
import { $, $$, esc, timeLabel, hourLabel, dateLabel, weekday, card, deg3, nm, fmtDist, HOUR, DAY, localMidnight, clamp, parts, wv as windV, windU, visV, distU, shortName } from '../util.js';

let sig = '', A = null;
const svgSm = (icon, px = 18) => icon.replace('class="i"', `class="i" style="width:${px}px;height:${px}px"`);

/** Wind for one day, observed then forecast (owner decisions, Dec 19). On today every hour up to the last observation
 *  has a value, with no gaps: wind and gust measured at the station where it reported them; where it did not (a missing
 *  hour, or an NWS airport hour with no gust reported), the NWS forecast for that hour, marked as an estimate. A
 *  measured value is never replaced by a forecast one, and a gust is never shown below the wind. Values in mph (windV
 *  converts). Returns the hour the forecast starts and the filled rows before it: {t, w, gu, dir, estW, estG}. */
function windSplit(g, hrs, d0) {
  const fF = hrs.find((t) => valueAt(g.wind, t) != null) ?? Infinity, KTM = 1.15078;
  const raw = S.day === 0 && S.windObs && S.windObs.rows ? S.windObs.rows.filter((o) => o.t >= d0 && o.t <= Date.now()) : [];
  if (!raw.length) return { cut: fF, obs: [] };
  const cut = Math.max(fF === Infinity ? 0 : fF, raw[raw.length - 1].t + HOUR), by = new Map(raw.map((o) => [o.t, o])), obs = [];
  for (let t = d0; t < cut; t += HOUR) {
    const o = by.get(t), fw = valueAt(g.wind, t), fg = valueAt(g.gust, t), fd = valueAt(g.dir, t);
    const w = o ? o.kt * KTM : fw, estW = !o; if (w == null) continue;
    let gu = o && o.gust != null ? o.gust * KTM : fg, estG = !(o && o.gust != null);
    if (gu == null) { gu = w; estG = true; }
    if (gu < w) gu = w; // a gust is never below the wind
    obs.push({ t, w, gu, dir: o && o.dir != null ? o.dir : fd, estW, estG });
  }
  return { cut, obs };
}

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
    else if (b.id === 'm-info') actions.marineInfo();
    else if (d.info) actions.sectionInfo(d.info);
    else if (b.id === 'g-open') actions.openGlossary();
    else if (b.id === 'm-notices') actions.openNotices();
    else if (b.id === 'm-toggle') { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); $('#m-types').hidden = !o; b.querySelector('span').textContent = o ? 'Hide details' : 'View details'; b.querySelector('svg').style.transform = o ? 'rotate(180deg)' : ''; }
  });
}

export function renderExpanded(force) {
  if (S.sheet !== 'expanded' && innerWidth < 900) return;
  const p = loc(), st = primaryStation(p), nt = nearestTide(p), w = wxFor(p), wv = wavesFor(p);
  if (wv === undefined) ensureWaves(p);
  const mz = marineFor(p), ov = wavesFor(HARBOR_ENTRANCE);
  if (mz === undefined) ensureMarine(p);
  if (ov === undefined) ensureWaves(HARBOR_ENTRANCE, false);
  const s2 = [mz === undefined ? -1 : mz === null ? 0 : mz.zone ? mz.fc.updated : 'none', ov ? 1 : ov === null ? 0 : -1, swellTab, p.kind, p.id || p.lat, S.day, S.tideView, S.weatherView, S.atmoTab, isAway(), st && (S.cev[st.id] || []).length, st && (S.cser[st.id] || []).length, nt && (S.thl[nt.s.id] || []).length, nt && (S.tser[nt.s.id] || []).length, w?.at, S.day === 0 ? Math.floor(Date.now() / HOUR) : null, wv ? 1 : wv === null ? 0 : -1, !!S.model, S.buoy ? 1 : 0, S.water ? 1 : 0, S.tempObs ? S.tempObs.rows.length : 0, S.ref.id, Array.isArray(S.alerts) ? S.alerts.filter(isMarineAlert).length : String(S.alerts), !!S.cst, !!S.tst, S.currentIndexFailed, S.tideIndexFailed, S.net.noaa, S.net.nws, !!S.zone, S.net.offline, st && loadState('c', st.id, dayStart()), nt && loadState('t', nt.s.id, dayStart()), S.wavesAt[p.lat.toFixed(3) + ',' + p.lon.toFixed(3)], S.wavesAt[HARBOR_ENTRANCE.lat.toFixed(3) + ',' + HARBOR_ENTRANCE.lon.toFixed(3)]].join('|');
  if (!force && s2 === sig) return; sig = s2;
  const panel = innerWidth >= 900 ? $('#sheet') : $('#exp');
  const scroll = panel.scrollTop;
  // Keep a shortcut aligned through late data, but leave manual scrolling alone.
  const anchor = scroll > 0 && ['#p-current', '#p-tide', '#g-weather']
    .find(id => $(id) && Math.abs(sectionGap($(id), panel)) < 2);
  const d0 = dayStart(), d1 = dayStart(S.day + 1), today = S.day === 0;
  $('#exp').innerHTML = `
    <div class="exp-head">
      <div class="locrow"><div class="nm"><h1>${esc(p.name)}</h1><p>${esc(p.sub || '')}</p></div><button class="retbtn" id="x-ret" data-state="${isAway() ? 'away' : 'at'}" aria-disabled="${!isAway()}" aria-label="${isAway() ? 'Return to ' + esc(S.ref.name) : 'At reference: ' + esc(S.ref.name)}">${I.ret}</button></div>
      ${daysHTML()}
    </div>
    <div class="datectx"><strong>${today ? 'Today' : dateLabel(d0)}</strong> · ${tidalOnly() ? 'Tidal predictions only. Weather forecasts reach 7 days.' : 'Local time'}</div>
    <article class="card" id="g-tidal">${safe('Tidal Conditions', () => tidalHTML(p, st, nt))}</article>
    <article class="card" id="g-weather">${safe('Weather Conditions', () => weatherHTML(p, w))}</article>
    ${safe('', () => secondaryHTML(p, w))}
    <article class="card" id="g-swell">${safe('Swell & Wave Energy', () => swellHTML(p, wv, mz, ov))}</article>
    <article class="card" id="g-marine">${safe('Marine Activity', () => marineHTML(p))}</article>
    <article class="card">${safe('Nearby launches & landings', () => nearbyHTML(p))}</article>
    <article class="card" id="g-sources">${safe('Data, Sources & Glossary', () => sourcesHTML(p, st, nt, w, wv))}</article>`;
  try { mountCharts(p, st, nt, w, wv, d0, d1); } catch (e) { console.error('[MWT] charts', e); }
  // Restoring before the charts have height lets scroll anchoring push the target down the sheet.
  panel.scrollTop = scroll;
  if (anchor && $(anchor)) panel.scrollTop += sectionGap($(anchor), panel);
}

/** One section failing (unexpected live data) must not take the rest of the sheet with it. */
function safe(title, fn) {
  try { return fn(); } catch (e) { console.error('[MWT] section', title, e); return title ? `<div class="ghead"><h2>${esc(title)}</h2></div><p class="note">This section could not be drawn from the data received.</p>` : ''; }
}

function daysHTML() {
  const q = [0, 1, 2, 3, 4].map((i) => { const t = dayStart(i) + 12 * HOUR; return `<button data-day="${i}" aria-pressed="${S.day === i}" aria-label="${i === 0 ? 'Today' : dateLabel(t)}">${i === 0 ? 'Today' : weekday(t)}<br>${parts(t).day}</button>`; }).join('');
  return `<div class="days"><div class="q" role="group" aria-label="Forecast date">${q}</div><button class="cal" id="x-cal" aria-label="Choose another date, up to 12 months ahead" aria-pressed="${S.day > 4}">${svgSm(I.cal, 19)}</button></div>`;
}

// ---------------- Tidal Conditions ----------------
function tidalHTML(p, st, nt) {
  const seg = `<div class="seg" role="group" aria-label="Tidal conditions display"><button data-group="tidal" data-mode="charts" aria-pressed="${S.tideView === 'charts'}">Chart</button><button data-group="tidal" data-mode="list" aria-pressed="${S.tideView === 'list'}">List</button></div>`;
  return tidalBody(p, st, nt, seg);
}
/** Station lines: shown under Data & sources (owner decision, Dec 16), not under each chart. */
function stationLines(p, st, nt) {
  const curSrc = st ? `NOAA ${esc(shortName(st.name))} (${st.id})${nm(p, st) > 0.05 ? ' · ' + fmtDist(nm(p, st)) : ''} · Predicted · Point${st.type === 'S' ? ' · event times only' : ''}` : 'No NOAA current station nearby';
  const tideSrc = nt ? `NOAA ${esc(shortName(nt.s.name))} (${nt.s.id})${nt.d > 0.05 ? ' · ' + fmtDist(nt.d) : ''} · Predicted · Point · MLLW` : 'No NOAA tide station nearby';
  return { curSrc, tideSrc };
}
/** When the current reading in the sheet is the harbor model and the chart and list are a NOAA station somewhere else,
 *  say so where the numbers sit (tester feedback, Dec 19: "peak ebb 0.3 kt at 9:33 PM, but 1.4 kt at 9:30 PM"). */
const CUR_NOTE_ON = true; // awaiting owner approval of the wording (Dec 19)
function curSourceNote(p, st) {
  if (!st || !CUR_NOTE_ON) return '';
  const cr = currentReading(viewT(), p), k = cr.primary && cr.primary.src && cr.primary.src.kind;
  if (k !== 'model') return '';
  // below the chart or list, like every note (owner decision, Dec 19)
  return `<p class="note srcdiff">This ${S.tideView === 'list' ? 'list' : 'chart'} is NOAA ${esc(shortName(st.name))} station, ${fmtDist(nm(p, st))} away. The current in the summary is the NOAA harbor model at this point, so the two can differ.</p>`;
}
function tidalBody(p, st, nt, seg) {
  if (S.tideView === 'list') return `<div class="ghead"><div class="gh"><h2>Tidal Conditions</h2><button class="iconbtn" data-info="tidal" aria-label="About Tidal Conditions">${I.info}</button></div>${seg}</div>${eventList(st, nt)}${curSourceNote(p, st)}`;
  return `<div class="ghead"><div class="gh"><h2>Tidal Conditions</h2><button class="iconbtn" data-info="tidal" aria-label="About Tidal Conditions">${I.info}</button></div>${seg}</div>
    <section class="part" id="p-current"><div class="phead">${svgSm(I.current)}<h3>Current</h3></div><div class="readout"></div><div class="ch"></div>
      <div class="readout2 sub" id="slack-ctx"></div>${curSourceNote(p, st)}</section>
    <section class="part" id="p-tide"><div class="phead">${svgSm(I.tide)}<h3>Tide Height</h3></div><div class="readout"></div><div class="ch"></div></section>`;
}

function eventList(st, nt) {
  const d1 = dayStart(S.day + 1), now = Date.now();
  // Today: start at the last current event before now, so the next transition reads in context (owner decision, Dec 17).
  // Falls back to the last High or Low when no current station is loaded. Other days show the whole day.
  let d0 = dayStart();
  if (S.day === 0) {
    const lastCur = st && S.cev[st.id] ? S.cev[st.id].filter((e) => e.t <= now).pop() : null;
    const lastTide = nt && S.thl[nt.s.id] ? S.thl[nt.s.id].filter((e) => e.t <= now).pop() : null;
    const last = lastCur || lastTide;
    if (last) d0 = last.t;
  }
  const cur = st && S.cev[st.id] ? S.cev[st.id].filter((e) => e.t >= d0 && e.t < d1).map((e) => ({ t: e.t, kind: e.ty, label: e.ty === 'slack' ? slackName(S.cev[st.id], e) : e.ty === 'flood' ? 'Max Flood' : 'Max Ebb', v: e.ty === 'slack' ? '0.0 kt' : Math.abs(e.v).toFixed(1) + ' kt', go: true, dir: e.ty === 'flood' ? e.fd : e.ty === 'ebb' ? e.ed : null })) : [];
  const tid = nt && S.thl[nt.s.id] ? S.thl[nt.s.id].filter((e) => e.t >= d0 && e.t < d1).map((e) => ({ t: e.t, kind: 'tide', label: e.type === 'H' ? 'High' : 'Low', v: e.v.toFixed(1) + ' ft', go: true, hl: e.type })) : [];
  const rows = [...cur, ...tid].sort((a, b) => a.t - b.t);
  if (!rows.length) return `<p class="note">${S.net.noaa === 'error' ? 'NOAA predictions could not be loaded.' : 'Loading NOAA events…'}</p>`;
  const ic = (r) => r.kind === 'slack' ? '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4.5"/><path d="M2 12h3M19 12h3"/></svg>'
    : r.kind === 'tide' ? (r.hl === 'H' ? '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 19q4.5-4 9 0t9 0M12 15V4m-4 4 4-4 4 4"/></svg>' : '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 19q4.5-4 9 0t9 0M12 3v11m-4-4 4 4 4-4"/></svg>')
    : r.kind === 'ebb' ? `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15M6 13l6 6 6-6"/></svg>`
    : `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M6 11l6-6 6 6"/></svg>`;
  let html = '', placedNow = false;
  for (const r of rows) {
    if (S.day === 0 && !placedNow && r.t > now) { html += `<tr class="nowrow"><td colspan="4">Now · ${timeLabel(now)}</td></tr>`; placedNow = true; }
    const cls = (r.kind === 'slack' ? 'slackr' : r.kind) + (S.day === 0 && r.t < now ? ' past' : '');
    html += `<tr class="${cls}"><td>${r.t < dayStart() ? 'Yesterday ' : ''}${timeLabel(r.t)}</td><td><button class="go lab" data-event="${r.t}" aria-label="Show map at ${r.label}, ${timeLabel(r.t)}">${ic(r)}<span>${r.label}</span></button></td><td class="tw">${Number.isFinite(r.dir) ? `${card(r.dir)} ${String(Math.round(r.dir)).padStart(3, '0')}°` : ''}</td><td>${r.v}</td></tr>`;
  }
  if (S.day === 0 && !placedNow) html += `<tr class="nowrow"><td colspan="4">Now · ${timeLabel(now)}</td></tr>`; // late in the day: Now after the last event
  return `<table class="evlist"><thead><tr><th>Time</th><th>Event</th><th class="tw">Toward</th><th>Value</th></tr></thead><tbody>${html}</tbody></table>`;
}

// ---------------- Weather Conditions ----------------
function weatherHTML(p, w) {
  const seg = `<div class="seg" role="group" aria-label="Weather conditions display"><button data-group="weather" data-mode="charts" aria-pressed="${S.weatherView === 'charts'}">Chart</button><button data-group="weather" data-mode="list" aria-pressed="${S.weatherView === 'list'}">List</button></div>`;
  const head = `<div class="ghead"><div class="gh"><h2>Weather Conditions</h2><button class="iconbtn" data-info="weather" aria-label="About Weather Conditions">${I.info}</button></div>${tidalOnly() ? '' : seg}</div>`;
  if (tidalOnly()) return head + `<p class="note">NWS forecasts reach 7 days. Wind, weather and precipitation for ${dateLabel(dayStart())} are not published yet.</p>`;
  if (!w) return head + (S.net.nws === 'error' ? `<p class="note">The NWS forecast could not be loaded.</p><button class="retry" data-retry="nws">Try again</button>` : `<p class="note">Loading the NWS forecast…</p>`);
  const src = `<p class="note">NWS forecast grid ${esc(w.g.cell)} · Forecast · Area · updated ${timeLabel(Date.parse(w.g.updated))} · Wind is named by the direction it comes from.</p>`;
  if (S.weatherView === 'list') return head + acrossHTML(w);
  const tabs = ['wind', 'weather', 'precip'].map((k) => `<button role="tab" data-tab="${k}" aria-selected="${S.atmoTab === k}">${k === 'wind' ? 'Wind' : k === 'weather' ? 'Weather' : 'Precipitation'}</button>`).join('');
  let panel = '';
  const hrs = dayHrs(), g = w.g;
  if (S.atmoTab === 'wind') {
    // the summary covers everything the chart shows: today's observed hours before the forecast, then the forecast
    const { cut: ff, obs: ob } = windSplit(g, hrs, dayStart());
    const ws = [...ob.map((o) => windV(o.w)), ...hrs.filter((t) => t >= ff).map((t) => windV(valueAt(g.wind, t)))].filter((v) => v != null);
    const gs = [...ob.map((o) => windV(o.gu)), ...hrs.filter((t) => t >= ff).map((t) => windV(valueAt(g.gust, t)))].filter((v) => v != null);
    const sum = ws.length ? `${Math.round(Math.min(...ws))}–${Math.round(Math.max(...ws))} ${windU()}` : 'No wind forecast for this day';
    const gsum = gs.length ? `Gusts up to ${Math.round(Math.max(...gs))} ${windU()}` : '';
    panel = `<div class="readout wsum" data-sum="${esc(sum)}" data-gust="${esc(gsum)}"></div><div class="ch" id="ch-wind"></div><div class="legend"><span><i class="ln"></i>Wind</span><span><i class="ln dash"></i>Gusts</span><span class="grow"></span><span class="sub">Arrows: where the wind blows</span></div><p class="wline" hidden></p>`;
  } else if (S.atmoTab === 'weather') {
    const t = S.day === 0 ? Math.floor(Date.now() / HOUR) * HOUR : dayStart() + 12 * HOUR;
    const temps = hrs.map((h) => tempAt(g, h)).filter((v) => v != null), tx = textAt(w, t), fl = valueAt(g.feels, t);
    panel = `<div style="display:flex;justify-content:space-between;align-items:flex-end;margin:6px 0 4px"><div><div class="big">${valueAt(g.temp, t) != null ? Math.round(valueAt(g.temp, t)) + '<small>°F</small>' : '—'}</div><div style="font-weight:600;margin-top:4px">${esc(tx?.text || 'Description not available')}</div>${fl != null ? `<div class="sub" style="margin-top:2px">Feels like ${Math.round(fl)}°F</div>` : ''}</div><div class="sub" style="text-align:right">${temps.length ? `H ${Math.round(Math.max(...temps))}° · L ${Math.round(Math.min(...temps))}°` : ''}<br>${S.day === 0 ? 'Today' : esc(weekday(dayStart()))}</div></div>
      <div class="hstrip" tabindex="0" aria-label="Hourly temperature and chance of rain, scroll sideways">${[...hrs, dayStart(S.day + 1)].filter((h) => S.day > 0 || h >= Math.floor(Date.now() / HOUR) * HOUR).map((h) => { const x = textAt(w, h); return `<div class="${S.day === 0 && h === Math.floor(Date.now() / HOUR) * HOUR ? 'now' : ''}"><span class="t">${hourLabel(h)}</span>${svgSm(wxIcon(x?.text, isDayAt(h)), 24)}<span class="m">${valueAt(g.temp, h) != null ? Math.round(valueAt(g.temp, h)) + '°' : '—'}</span><span class="p">${valueAt(g.pop, h) != null ? Math.round(valueAt(g.pop, h)) + '%' : ''}</span>${(valueAt(g.qpf, h) ?? 0) >= 0.01 ? `<span class="q" aria-label="about ${valueAt(g.qpf, h).toFixed(2)} inches expected">${valueAt(g.qpf, h).toFixed(2)} in</span>` : ''}</div>`; }).join('')}</div>${wxSummary(w)}`;
  } else {
    panel = `<div class="readout"></div><div class="ch" id="ch-rain"></div><div class="legend"><span><i class="bar"></i>Expected rain</span><span class="sub">chance of rain under each time</span></div>${rainSummary(w)}`;
  }
  return head + `<div class="tabs-in" role="tablist" aria-label="Weather">${tabs}</div><section role="tabpanel">${panel}</section>`;
}
// Summaries compare the current reading with subsequent hours on the selected date.
const nowHr = () => Math.floor(Date.now() / HOUR) * HOUR;
const aheadHrs = () => dayHrs().filter(h => S.day > 0 || h > nowHr());
const sentence = x => x ? x.toLowerCase() : '';
const sumHTML = parts => parts.length ? `<p class="wline">${parts.join('<span class="wsep"> · </span>')}</p>` : '';
const spanText = (lo, hi) => lo === hi ? String(lo) : `${lo}–${hi}`;
function forecastLead(current, lo, hi, down, up) {
  if (S.day > 0) return esc(weekday(dayStart())) + ' ';
  if (current == null) return 'Forecast ';
  if (hi < current) return down + ' to ';
  if (lo > current) return up + ' to ';
  return lo === hi ? 'steady at ' : 'expected range ';
}
function windSummary(lt, hours, g) {
  const lines = [], unit = windU(), speed = mph => Math.round(windV(mph));
  const current = lt?.kt == null ? null : speed(lt.kt * 1.150779);
  if (current != null) {
    const dir = lt.dir == null ? '' : ` ${card(lt.dir)} (${deg3(lt.dir)})`;
    const gust = lt.gust > lt.kt ? `, gusting to ${speed(lt.gust * 1.150779)} ${unit}` : '';
    lines.push(`${current} ${unit}${dir}${gust}`);
  }
  if (hours.length) {
    const speeds = hours.map(h => speed(valueAt(g.wind,h)));
    const lo = Math.min(...speeds), hi = Math.max(...speeds);
    const dirs = hours.map(h => valueAt(g.dir,h)).filter(d => d != null).map(card);
    const changes = dirs.filter((d,i) => d !== dirs[i-1]);
    const range = spanText(lo,hi);
    let phrase = forecastLead(current,lo,hi,'easing','increasing') + range + ' ' + unit;
    if (changes.length === 1) phrase += ' ' + changes[0];
    if (changes.length === 2) phrase += `, shifting from ${changes[0]} to ${changes[1]}`;
    if (changes.length > 2) phrase += ' with variable direction';
    const peaks = hours.filter(h => valueAt(g.gust,h) != null && valueAt(g.gust,h) > valueAt(g.wind,h));
    if (peaks.length) {
      const top = peaks.reduce((a,b) => valueAt(g.gust,b) > valueAt(g.gust,a) ? b : a);
      phrase += `. Gusts may reach ${speed(valueAt(g.gust,top))} ${unit} around ${hourLabel(top)}.`;
    }
    lines.push(phrase);
  }
  return lines;
}
const SIG = [[/thunder|t-storm/, 'thunderstorms'], [/freezing|sleet|ice pellet|wintry mix/, null], [/snow|flurr|blizzard/, null], [/rain|shower|drizzle/, null], [/fog|mist/, null], [/haze|smoke/, null]];
const lower = (x) => sentence(x).toLowerCase();
const withPhrase = (raw) => {
  let t = lower(raw);
  t = t.replace(/^slight chance (of )?/, 'a slight chance of ').replace(/^chance (of )?/, 'a chance of ').replace(/^isolated /, 'isolated ').replace(/^scattered /, 'scattered ');
  return t;
};
const nowPhrase = (raw) => { const t = withPhrase(raw); return /^(a |rain|snow|showers|thunder|drizzle|scattered|isolated)/.test(t) || /^(patchy |areas of |dense )?(fog|haze|smoke|mist)/.test(t) ? `with ${t}` : `and ${t}`; };
const SKY = ['sunny', 'mostly sunny', 'partly sunny', 'clear', 'mostly clear', 'partly cloudy', 'mostly cloudy', 'cloudy'];
const skyRank = (t) => (/^(sunny|clear)$/.test(t) ? 0 : /^mostly (sunny|clear)$/.test(t) ? 1 : /^partly/.test(t) ? 2 : /^mostly cloudy$/.test(t) ? 3 : /^cloudy$/.test(t) ? 4 : null);
function wxSummary(w) {
  const g = w.g, ah = aheadHrs(), out = [];
  const t = S.day === 0 ? tempAt(g,nowHr()) : null;
  const sky = t == null ? '' : textAt(w,nowHr())?.text;
  if (t != null) out.push(`${Math.round(t)}°F${sky ? ' ' + esc(nowPhrase(sky)) : ''}`);
  const ts = ah.map((h) => valueAt(g.temp, h)).filter((v) => v != null);
  if (ts.length) {
    const lo = Math.round(Math.min(...ts)), hi = Math.round(Math.max(...ts)), range = lo === hi ? `${lo}°F` : `${lo}–${hi}°F`;
    const tx = ah.map((h) => ({ h, t: textAt(w, h)?.text })).filter((x) => x.t);
    let tail = '';
    for (const [re, fixed] of SIG) { // most significant first
      const hit = tx.find((x) => re.test(x.t.toLowerCase()));
      if (hit) { const name = fixed ? (/chance|slight|isolated|scattered/i.test(hit.t) ? 'thunderstorms possible' : 'thunderstorms') : withPhrase(hit.t); tail = ` with ${name}${hit.h > (S.day === 0 ? nowHr() : ah[0]) ? ' around ' + hourLabel(hit.h) : ''}`; break; }
    }
    if (!tail && tx.length) {
      const sk = tx.map((x) => lower(x.t)).filter((t) => skyRank(t) != null);
      if (sk.length) {
        const cnt = {}; sk.forEach((t) => (cnt[t] = (cnt[t] || 0) + 1));
        const mode = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
        const first = skyRank(sk[0]), last = skyRank(sk[sk.length - 1]);
        tail = first - last >= 2 ? ' with clearing skies' : last - first >= 2 ? ` and turning ${sk[sk.length - 1]}` : ` and ${mode}`;
      }
    }
    if (tail === ' and ' + lower(sky)) tail = '';
    const cur = t == null ? null : Math.round(t);
    if (cur !== lo || cur !== hi || tail) out.push(forecastLead(cur,lo,hi,'cooling','warming') + range + esc(tail));
  }
  return sumHTML(out);
}
function rainWindows(hours) {
  const groups = [];
  for (const t of hours) {
    const last = groups[groups.length - 1];
    if (last && last.end === t) last.end += HOUR;
    else groups.push({start: t, end: t + HOUR});
  }
  if (groups.length > 3) return 'at several times';
  return groups.map(({start,end}) => end - start === HOUR
    ? 'around ' + hourLabel(start)
    : 'from ' + hourLabel(start) + ' to ' + (end === dayStart(S.day+1) ? 'midnight' : hourLabel(end))).join(' and ');
}
// Rain intensity by rate, as defined for weather observing (NWS Federal Meteorological Handbook No. 1; AMS glossary):
// light up to 0.10 in/h, moderate 0.11 to 0.30, heavy over 0.30. Owner decision, Dec 24: the chart names the intensity.
export const RAIN_BANDS = [{ from: 0, to: 1, label: 'Light', cls: 'b-light' }, { from: 1, to: 2, label: 'Moderate', cls: 'b-mod' }, { from: 2, to: 3, label: 'Heavy', cls: 'b-heavy' }];
// Equal height for each band, as in Apple Weather (owner decision, Dec 24): a rate is placed within its own band, so
// light rain is not squeezed into a thin strip. Heavy runs from 0.30 to 1.00 in/h; anything above sits at the top.
export function rainBandPos(q) {
  if (q == null) return null;
  return q <= 0.10 ? Math.max(0, q) / 0.10 : q <= 0.30 ? 1 + (q - 0.10) / 0.20 : 2 + Math.min(1, (q - 0.30) / 0.70);
}
export function rainIntensity(q) {
  if (q == null) return null;
  const r = Math.round(q * 100) / 100;
  return q < 0.005 ? 'No rain' : r <= 0.10 ? 'Light' : r <= 0.30 ? 'Moderate' : 'Heavy';
}
function rainSummary(w) {
  const g = w.g, ah = aheadHrs(), out = [];
  const pp = S.day === 0 ? valueAt(g.pop,nowHr()) : null;
  const q = S.day === 0 ? valueAt(g.qpf,nowHr()) : null;
  if (pp != null) out.push(q > 0.004 ? `${rainIntensity(q)} rain this hour, ${Math.round(pp)}% chance, about ${q.toFixed(2)} in` : `${Math.round(pp)}% chance of rain`);
  else if (q > 0.004) out.push(`${rainIntensity(q)} rain this hour, about ${q.toFixed(2)} in`);
  if (!ah.length) return sumHTML(out);
  const pops = ah.map((h) => valueAt(g.pop, h)).filter((v) => v != null);
  // Missing amounts stay missing (review finding, Dec 19): a total only when NWS gives an amount for every hour ahead;
  // otherwise the known part is "at least", and with no amounts at all, "amount not available". Never 0.00 for missing.
  const qs = ah.map((h) => valueAt(g.qpf, h)), known = qs.filter((v) => v != null), sum = known.reduce((a, v) => a + v, 0);
  const amt = !known.length ? 'amount not available' : known.length < qs.length ? `at least ${sum.toFixed(2)} in (amount not given for ${qs.length - known.length} h)` : `${sum.toFixed(2)} in`;
  const rainMentioned = ah.some(h => /rain|shower|drizzle|thunder/i.test(textAt(w,h)?.text || ''));
  const wet = ah.filter((h) => (valueAt(g.qpf, h) ?? 0) > 0.004 || (valueAt(g.pop, h) ?? 0) >= 30), peak = pops.length ? Math.round(Math.max(...pops)) : null;
  const prefix = S.day > 0 ? esc(weekday(dayStart())) + ' · ' : '';
  let phrase;
  if (!pops.length && !known.length) phrase = 'rain forecast unavailable';
  else if (peak === 0 && pops.length === ah.length && known.length === ah.length && !sum)
    phrase = rainMentioned ? 'no measurable rain in the hourly forecast' : S.day > 0 ? 'no rain expected' : 'no rain expected through midnight';
  else {
    const chance = peak == null ? 'chance unavailable' : `up to ${peak}% chance of rain`;
    phrase = (wet.length ? 'rain possible ' + rainWindows(wet) + ', ' + chance.replace(' of rain','') : chance)
      + ', ' + amt + (known.length ? (S.day ? ' for the day' : ' through midnight') : '');
  }
  if (pp === 0 && !(q > 0) && phrase.startsWith('no rain expected')) out.length = 0;
  out.push(prefix + (!out.length && !prefix ? phrase[0].toUpperCase()+phrase.slice(1) : phrase));
  return sumHTML(out);
}
// Day or night icon from this place's own sunrise and sunset, not NWS's fixed 6 AM to 6 PM split (owner request, Dec 19)
const isDayAt = (h) => { const p = loc(), su = sunTimes(Math.floor(h / 864e5) * 864e5 + 17 * HOUR, p.lat, p.lon); return h + HOUR / 2 >= su.rise && h + HOUR / 2 < su.set; };
// Air temperature for an hour: the NWS forecast, or for today's early hours that the forecast no longer carries, the
// temperature measured at the nearest NWS station (owner request, Dec 19: the day's high and low cover the whole day)
const tempAt = (g, h) => valueAt(g.temp, h) ?? (S.tempObs && S.day === 0 ? (S.tempObs.rows.find((r) => r.t === h) || {}).f ?? null : null);
const dayHrs = () => { const a = dayStart(), b = dayStart(S.day + 1), out = []; for (let t = a; t < b; t += HOUR) out.push(t); return out; };
const textAt = (w, t) => (w.text || []).filter((x) => x.t <= t).pop() || null;
// Hourly table: today starts one hour before now (owner decision, Dec 17)
function acrossHTML(w) {
  const g = w.g, hrs = [...dayHrs(), dayStart(S.day + 1)].filter((h) => S.day > 0 || h >= Math.floor(Date.now() / HOUR) * HOUR - HOUR), nowH = Math.floor(Date.now() / HOUR) * HOUR;
  const c = (h) => (h === nowH ? ' class="nowc"' : '');
  const f = (m, h, fn) => { const v = valueAt(m, h); return v == null ? '<span aria-label="no value">–</span>' : fn(v); };
  // stronger rules between the Weather, Wind and Precipitation groups, no headings (owner request, Dec 19)
  const row = (label, fn, aria, grp) => `<tr${grp ? ' class="grp"' : ''}><th scope="row"${aria ? ` aria-label="${aria}"` : ''}>${label}</th>${hrs.map((h) => `<td${c(h)}>${fn(h)}</td>`).join('')}</tr>`;
  const z = (v, txt) => (v === 0 ? `<span class="zero">${txt}</span>` : txt); // zeros quieter, still readable
  return `<div class="across" tabindex="0" aria-label="Hourly forecast table, scroll sideways"><table><thead><tr><th>Time</th>${hrs.map((h) => `<th${c(h)}>${h === nowH ? 'Now<br>' : ''}${hourLabel(h)}</th>`).join('')}</tr></thead><tbody>
    ${row('Weather', (h) => { const x = textAt(w, h); return svgSm(wxIcon(x?.text, isDayAt(h)), 20); })}
    ${row('Air temp (°F)', (h) => f(g.temp, h, (v) => Math.round(v) + '°'))}
    ${row('Feels like (°F)', (h) => f(g.feels, h, (v) => Math.round(v) + '°'), 'Feels like, degrees Fahrenheit')}
    ${row('Wind', (h) => f(g.dir, h, (v) => `<span class="wdir"><svg viewBox="0 0 24 24" style="transform:rotate(${(v + 180) % 360}deg)" aria-hidden="true"><path d="M12 20V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>${card(v)}</span>`), 'Wind from, compass point, with arrow showing where it blows', true)}
    ${row('Bearing (°)', (h) => f(g.dir, h, (v) => Math.round(v) + '°'), 'Wind from, degrees')}
    ${row(`Speed (${windU()})`, (h) => f(g.wind, h, (v) => Math.round(windV(v))))}
    ${row(`Gust (${windU()})`, (h) => f(g.gust, h, (v) => Math.round(windV(v))))}
    ${row('Rain chance', (h) => f(g.pop, h, (v) => z(Math.round(v), Math.round(v) + '%')), 'Chance of rain, percent', true)}
    ${row('Rain (in)', (h) => f(g.qpf, h, (v) => z(v < 0.005 ? 0 : v, v < 0.005 ? '0' : v.toFixed(2))), 'Expected rain in the hour, inches, estimated from multi-hour totals')}
  </tbody></table></div>`;
}

// ---------------- Secondary row ----------------
/** Moon tile (owner decision, Dec 19, from tester feedback): phase and the next full or new moon, when the month's
 *  biggest tides and strongest currents come. Calculated, no data source. */
function moonTile(t) {
  const m = moonPhase(t), nx = nextFullOrNew(t), soon = nx.t - t < 6.5 * 864e5;
  const when = `${nx.kind} ${soon ? esc(weekday(nx.t)) : esc(dateLabel(nx.t))} ${timeLabel(nx.t)}`;
  return `<div class="moon"><span class="lb">${moonIcon(m)}Moon</span><strong>${Math.round(m.illum * 100)}<small>%</small></strong><span class="s">${m.name}<br>${when}</span></div>`;
}
function secondaryHTML(p, w) {
  const t = S.t ?? (S.day === 0 ? Date.now() : dayStart() + 12 * HOUR), h = Math.floor(t / HOUR) * HOUR;
  const vis = w && !tidalOnly() ? valueAt(w.g.vis, h) : null;
  const sun = sunTimes(dayStart() + 12 * HOUR, p.lat, p.lon);
  const wt = S.water;
  return `<div class="sec">
    <div><span class="lb">${svgSm(I.eye, 15)}Visibility</span><strong>${vis != null ? (vis >= 10 ? Math.round(visV(10)) + '+' : visV(vis) < 1 ? visV(vis).toFixed(1) : Math.round(visV(vis))) + ` <small>${distU()}</small>` : '—'}</strong><span class="s">${vis != null ? 'NWS forecast' : tidalOnly() ? 'Forecast to 7 days' : w ? 'No forecast value' : 'Loading'}</span></div>
    <div><span class="lb">${svgSm(I.sunset, 15)}Sunset</span><strong>${timeLabel(sun.set).replace(/ ?([AP]M)/, ' <small>$1</small>')}</strong><span class="s">Sunrise ${timeLabel(sun.rise)}</span></div>
    ${moonTile(t)}
    <div><span class="lb">${svgSm(I.therm, 15)}Water temp</span><strong>${wt ? Math.round(wt.f) + '<small>°F</small>' : '—'}</strong><span class="s">${wt ? `NOAA ${esc(wt.name)}, ${timeLabel(wt.t)}` : wt === false ? 'No recent reading' : 'Loading'}</span></div></div>`;
}

// ---------------- Swell & Wave Energy ----------------
// Owner decisions (Dec 16, Dec 19): Swell & Wave Energy follows the Figma frame (dark · Expanded · Weather), with real
// data only (no demo values): the NWS wave forecast for the place's own water cell, every 3 hours, and the latest
// measured ocean swell at the harbor entrance (NDBC buoy 44065) as context, never as the conditions at the place.
let swellSel = null;
const ARR = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const travel = (from) => ARR[Math.round((((from + 180) % 360) / 45)) % 8];
function swellRows(wv) {
  const d0 = dayStart(), rows = [];
  if (!wv || !wv.g) return { rows, unit: 'kJ' };
  const g = wv.g;
  for (let hr = 0; hr < 24; hr += 3) {
    // height, period and direction all describe the same combined sea (NWS waveHeight, wavePeriod, waveDirection); primary
    // swell and secondary-wave fields describe other wave systems and are never mixed in (review finding 4.2, Dec 19)
    const h = d0 + hr * HOUR, H = valueAt(g.waveH, h), T0 = valueAt(g.waveP, h), D = valueAt(g.waveD, h);
    const T = H != null && T0 > 0 ? T0 : null; // NWS gives a period even under 1 ft (short wind chop)
    rows.push({ h, H, T, D: H > 0 ? D : null, E: waveEnergyKJ(H, T) });
  }
  return { rows: rows.some((r) => r.H != null) ? rows : [], unit: 'kJ' };
}
/** Latest measured ocean swell at the harbor entrance (today only): "2.3 ft, 9 s from SE 139° · buoy 44065, 9:50 AM". */
function buoyLine(label = 'Ocean swell at the harbor entrance') {
  const b = S.buoy; if (S.day !== 0 || !b || Date.now() - b.t > 3 * HOUR) return '';
  const dir = b.from != null ? ` from ${card(b.from)} ${deg3(b.from)}` : '';
  const ek = waveEnergyKJ(b.hFt, b.dpd);
  return `<div class="swbuoy"><span class="sub">${label}</span><span>${b.hFt.toFixed(1)} ft${b.dpd != null ? ', ' + Math.round(b.dpd) + ' s' : ''}${dir}${ek != null ? ', ' + Math.round(ek) + ' kJ' : ''} <span class="sub">· buoy 44065, ${timeLabel(b.t)}</span></span></div>`;
}

function swellSummary(rows) {
  const whole = rows.every((x) => x.H == null || Math.abs(x.H - Math.round(x.H)) < 0.02), ft = (v) => (whole ? (v < 0.5 ? 'under 1' : String(Math.round(v))) : v < 0.05 ? 'under 0.1' : v.toFixed(1)), now = Date.now(), out = [];
  const cur = S.day === 0 ? rows.filter((r) => r.h <= now).pop() : null;
  if (cur && cur.H != null) out.push(`${ft(cur.H)} ft${cur.T ? ', ' + Math.round(cur.T) + ' s' : ''}`);
  const later = rows.filter((r) => (S.day === 0 ? r.h > now : true) && r.H != null);
  if (later.length) {
    const hs = later.map((r) => r.H), lo = Math.min(...hs), hi = Math.max(...hs), ts = later.map((r) => r.T).filter(Boolean);
    const per = ts.length ? ', ' + spanText(Math.round(Math.min(...ts)), Math.round(Math.max(...ts))) + ' s' : '';
    const low = ft(lo), high = ft(hi);
    const range = low.startsWith('under') && low !== high ? low + ' to ' + high : spanText(low,high);
    const height = cur?.H == null ? null : Math.round(cur.H*10);
    const phrase = forecastLead(height, Math.round(lo*10), Math.round(hi*10), 'subsiding', 'building') + range + ' ft' + per;
    if (out[0] !== range + ' ft' + per) out.push(phrase);
  }
  return out.length ? `<p class="wline">${out.join('<span class="wsep"> · </span>')}</p>` : '';
}
// Here (owner decision, Dec 19): the NWS Coastal Waters Forecast for the marine zone that covers the place, by period.
// Outside the harbor: the NWS gridded wave forecast at the harbor entrance (buoy 44065), every 3 hours, with the
// buoy's latest measurement. Ocean swell is context there, never shown as conditions at the place.
let swellTab = 'here', swellTabFor = null;
const FULLDAY = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
const periodLabel = (n) => { const x = String(n).trim(), k = x.slice(0, 3).toLowerCase(); if (/^rest of today$/i.test(x)) return 'Rest of today';
  const full = FULLDAY[k] && /^[A-Za-z]{3,9}( night)?$/i.test(x) ? FULLDAY[k] + (/night$/i.test(x) ? ' night' : '') : x; return full.charAt(0) + full.slice(1).toLowerCase(); };
function swellHTML(p, wv, mz, ov) {
  const key = p.id || p.lat + ',' + p.lon;
  if (swellTabFor !== key) { swellTab = 'here'; swellTabFor = key; swellSel = null; }
  const head = () => `<div class="ghead swh"><div class="gh"><h2>${svgSm(I.wave || I.tide, 20)}Swell &amp; Wave Energy</h2><button class="iconbtn" data-info="swell" aria-label="About Swell and Wave Energy">${I.info}</button></div></div>
    <div class="seg wide swtabs" role="tablist" aria-label="Where the forecast is for"><button role="tab" data-swtab="here" aria-selected="${swellTab === 'here'}">Here</button><button role="tab" data-swtab="out" aria-selected="${swellTab === 'out'}">Outside the harbor</button></div>`;
  return swellTab === 'out' ? gridSwellHTML(p, ov, head, 'out') : gridSwellHTML(p, wv, head, 'here', mz);
}
/** For the model: the chosen interval split into ocean swell and local wind waves (owner: the harbor has swell). */
function splitLine(wv, r) {
  if (!wv || wv.src !== 'om' || !r) return '';
  const g = wv.g, sh = valueAt(g.swellH, r.h), sp = valueAt(g.swellP, r.h), sd = valueAt(g.swellD, r.h), wh = valueAt(g.windH, r.h);
  if (sh == null && wh == null) return '';
  const f = (v) => (v < 0.05 ? '<0.1' : v.toFixed(1));
  const sw = sh != null ? `Swell ${f(sh)} ft${sp ? ` at ${Math.round(sp)} s` : ''}${sd != null ? ` from ${card(sd)}` : ''}${sh > 0 && sp ? `, ${Math.round(waveEnergyKJ(sh, sp)) || '<1'} kJ` : ''}` : '';
  return `<p class="note msplit">${hourLabel(r.h)} · ${[sw, wh != null ? `wind waves ${f(wh)} ft` : ''].filter(Boolean).join(' · ')}</p>`;
}
/** The NWS marine forecast for the place's zone, as a short line under the chart: the next two periods from the day in
 *  view, with the wave detail and its energy when NWS gives one (owner decision, Dec 19: chart first, forecast beside it). */
function marineLine(p, mz) {
  if (!mz || !mz.zone || !mz.fc) return '';
  const fc = mz.fc, issued = Date.parse(fc.updated), off = Math.round((localMidnight(issued) - dayStart(0)) / DAY);
  const late = S.day === 0 && new Date().getHours() >= 18; // "Rest of today" is over in the evening, before NWS reissues
  const rows = (fc.periods || []).map((x) => ({ name: x.name, ...parseMarinePeriod(x.text), ...periodDay(x.name, issued) }))
    .map((r) => ({ ...r, day: r.day == null ? null : r.day + off })).filter((r) => r.day != null && r.day >= S.day && r.waves && !(late && r.day === 0 && !r.night));
  if (!rows.length) return '';
  const ocean = rows.some((r) => r.kind === 'Seas'), word = ocean ? 'seas' : 'waves';
  const e1 = (v) => (v < 0.05 ? '<0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v)));
  const zoneName = /^ANZ338$/.test(mz.zone.id) ? 'New York Harbor' : mz.zone.name;
  const one = (r) => `<span>${esc(periodLabel(r.name))}: ${word} ${esc(r.waves)}${r.detail.length ? ', ' + esc(r.detail.map((d) => `${d.dir} ${d.ft} ft at ${d.s} s`).join(' and ')) : ''}${r.energy != null ? ', ' + e1(r.energy) + ' kJ' : ''}</span>`;
  return `<div class="swbuoy mline"><span class="sub">NWS marine forecast · ${esc(zoneName)}${ocean ? ' (open ocean)' : ''}, issued ${Number.isFinite(issued) ? timeLabel(issued) : ''}</span>${rows.slice(0, 2).map(one).join('')}</div>`;
}
function gridSwellHTML(p, wv, head, mode, mz) {
  const out = mode === 'out', tail = () => (out ? buoyLine('Measured at the buoy') : marineLine(p, mz) + buoyLine());
  if (tidalOnly()) return head() + `<p class="note">NWS wave forecasts reach about 7 days; ${dateLabel(dayStart())} is not published yet.</p>`;
  if (wv === undefined) return head() + `<p class="note">Loading the NWS wave forecast…</p>`;
  const { rows, unit } = swellRows(wv);
  if (!rows.length) return head() + `<p class="note">No NWS wave forecast is available ${out ? 'at the harbor entrance' : 'for this place'}.</p>` + tail();
  const T = viewT();
  let si = swellSel != null ? swellSel : Math.max(0, rows.findLastIndex((x) => x.h <= T)); // the interval that contains the time in view
  si = clamp(si, 0, rows.length - 1);
  // NWS publishes harbor waves in whole feet: no decimal unless the source has one (no false precision)
  // NWS grid waves are whole feet, so 0 means under half a foot: "<1 ft", never "0 ft" (owner report, Dec 19)
  const whole = rows.every((x) => x.H == null || Math.abs(x.H - Math.round(x.H)) < 0.02), hv = (v) => (whole ? (v < 0.5 ? '<1' : String(Math.round(v))) : v < 0.05 ? '<0.1' : v.toFixed(1));
  const hasDir = rows.some((x) => x.D != null); // NWS gives no wave direction for many harbor cells: hide the row rather than show dashes
  const r = rows[si], fH = (v) => (v == null ? '–' : hv(v) + ' ft'), fT = (v) => (v == null ? '–' : Math.round(v) + ' s');
  const e1 = (v) => (v < 0.05 ? '<0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v))), fE = (v) => (v == null ? '–' : e1(v) + ' ' + unit);
  const Es = rows.map((x) => x.E).filter((v) => v != null), lo = Es.length ? Math.min(...Es) : 0, hi = Es.length ? Math.max(...Es) : 0;
  const shade = (v) => { if (v == null) return 'transparent'; const k = hi > lo ? (v - lo) / (hi - lo) : 1; return ['#24576f', '#337f9c', '#52b4d0', '#79d1ff'][Math.min(3, Math.round(k * 3))]; };
  // Whole day in 3-hour intervals, scrolling sideways; the height scale and row labels stay put (owner decision, Dec 17)
  const cw = 72, W = rows.length * cw, Hh = 200, base = 168, top = 44, AX = 63;
  // Fixed 0-10 ft scale so the same height always looks the same; extends in 5 ft steps for bigger swells (owner decision, Dec 17)
  const hmax = Math.max(0, ...rows.map((x) => x.H || 0));
  const ymax = hmax <= 10 ? 10 : Math.ceil(hmax / 5) * 5, ystep = ymax <= 10 ? 2 : 5;
  const yv = (v) => base - (v / ymax) * (base - top);
  let axis = `<svg class="swaxis" viewBox="0 0 ${AX} ${Hh}" aria-hidden="true">`;
  for (let v = 0; v <= ymax; v += ystep) axis += `<text x="27" y="${yv(v) + 4}" class="ax">${v}</text>`;
  axis += `<text x="27" y="${top - 18}" class="ax">ft</text></svg>`;
  let svg = `<svg class="swchart" viewBox="0 0 ${W} ${Hh}" style="width:${W}px" role="img" aria-label="Wave height every 3 hours"><defs><linearGradient id="swg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#79D1FF" stop-opacity=".55"/><stop offset="1" stop-color="#79D1FF" stop-opacity=".08"/></linearGradient></defs>`;
  svg += `<rect x="${si * cw + 2}" y="${top - 30}" width="${cw - 4}" height="${base - top + 30}" rx="6" fill="#244739"/>`;
  for (let v = 0; v <= ymax; v += ystep) svg += `<line x1="0" x2="${W}" y1="${yv(v)}" y2="${yv(v)}" stroke="#365364" stroke-dasharray="3 4"/>`;
  rows.forEach((x, k) => {
    const cx = k * cw + cw / 2, hw = cw / 2 - 3;
    if (x.H != null) {
      const yt = yv(x.H);
      svg += `<path d="M${cx - hw},${base} C${cx - hw * 0.45},${base} ${cx - hw * 0.55},${yt} ${cx},${yt} C${cx + hw * 0.55},${yt} ${cx + hw * 0.45},${base} ${cx + hw},${base} Z" fill="url(#swg)" stroke="#79D1FF" stroke-width="2"/>`;
      if (k !== si) svg += `<text x="${cx}" y="${yt - 8}" text-anchor="middle" class="sv">${hv(x.H)}</text>`;
    }
    svg += `<text x="${cx}" y="${base + 20}" text-anchor="middle" class="ax">${hourLabel(x.h)}</text>`;
  });
  if (r.H != null) { const cx = si * cw + cw / 2, yt = yv(r.H), bx = clamp(cx - 34, 1, W - 69);
    svg += `<line x1="${cx}" x2="${cx}" y1="${top - 4}" y2="${base}" stroke="#F3F7F8" stroke-width="1.5"/><circle cx="${cx}" cy="${yt}" r="5" fill="#B8F35D" stroke="#0B2230" stroke-width="1.5"/>`;
    svg += `<rect x="${bx}" y="0" width="68" height="${top - 6}" rx="5" fill="#E7F6F8"/><text x="${bx + 34}" y="13" text-anchor="middle" class="tt1">${hourLabel(r.h)}</text><text x="${bx + 34}" y="30" text-anchor="middle" class="tt2">${hv(r.H)} ft</text>`; }
  svg += '</svg>';
  const cols = (f, cls = '') => rows.map((x, k) => `<td class="${k === si ? 'sel' : ''} ${cls}">${f(x, k)}</td>`).join('');
  const where = out ? ` · NWS forecast at the harbor entrance, buoy 44065, ${nm(p, HARBOR_ENTRANCE).toFixed(0)} nmi ${card(bearingTo(p, HARBOR_ENTRANCE))}`
    : wv.src === 'om' ? ` · Open-Meteo wave model${wv.at.here ? '' : `, sea cell ${wv.at.dist.toFixed(1)} nmi ${card(wv.at.dir)}`}`
    : wv.at && !wv.at.here ? ` · ${esc(wv.at.name)}${wv.at.dist != null ? `, ${wv.at.dist.toFixed(1)} nmi ${card(wv.at.dir)}` : ''}` : '';
  return head() + `<div class="swsub"><span>${S.day === 0 ? 'Today' : esc(dateLabel(dayStart()))}${where}</span><span>3-hour intervals · ET</span></div>
    <div class="swm"><div><span>Height</span><strong>${fH(r.H)}</strong></div><div><span>Period</span><strong>${fT(r.T)}</strong></div>
      ${hasDir ? `<div><span>From</span><strong>${r.D != null ? `${travel(r.D)} ${card(r.D)}` : '–'}</strong>${r.D != null ? `<span>${deg3(r.D)}</span>` : ''}</div>` : ''}<div><span>Energy</span><strong>${fE(r.E)}</strong></div></div>
    <div class="swgrid"><div class="swfix">${axis}<table class="swt swth"><tbody><tr><th scope="row">Time</th></tr><tr><th scope="row">Height</th></tr>${hasDir ? '<tr class="two"><th scope="row">From</th></tr>' : ''}<tr><th scope="row">Period</th></tr><tr><th scope="row">Energy</th></tr></tbody></table></div>
    <div class="swscroll" tabindex="0" aria-label="Swell by 3-hour interval, scroll sideways"><div style="width:${W}px">
    <div class="swwrap">${svg}<div class="swhit">${rows.map((x, k) => `<button data-swi="${k}" aria-pressed="${k === si}" aria-label="${hourLabel(x.h)}: ${fH(x.H)}, ${fT(x.T)}"></button>`).join('')}</div></div>
    <table class="swt swtd" style="width:${W}px"><tbody>
      <tr>${cols((x) => hourLabel(x.h))}</tr>
      <tr>${cols((x) => fH(x.H))}</tr>
      ${hasDir ? `<tr class="two">${cols((x) => (x.D != null ? `${travel(x.D)} ${card(x.D)}<br>${deg3(x.D)}` : '–'))}</tr>` : ''}
      <tr>${cols((x) => fT(x.T))}</tr>
      <tr>${cols((x) => `${x.E != null ? e1(x.E) : '–'}<i class="eb" style="background:${shade(x.E)}"></i>`)}</tr>
    </tbody></table></div></div></div>${swellSummary(rows)}${splitLine(wv, r)}${tail()}`;
}
/** Scroll cue (owner request, Dec 19): a soft fade on the right edge while more columns sit off screen; none at the end. */
export function placeScrollCues() {
  for (const el of document.querySelectorAll('#exp .hstrip, #exp .across, #exp .swscroll')) {
    const upd = () => el.classList.toggle('more', el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    upd(); el.addEventListener('scroll', upd, { passive: true });
  }
}
/** Keep the swell strip where the paddler left it across re-renders; on first view, show the interval nearest now. */
let swellScroll = null;
export function placeSwellScroll() {
  const sc = document.querySelector('#g-swell .swscroll'); if (!sc) return;
  if (swellScroll == null) { const sel = sc.querySelector('td.sel'); if (sel) sc.scrollLeft = Math.max(0, sel.offsetLeft - sc.clientWidth / 2 + sel.offsetWidth / 2); }
  else sc.scrollLeft = swellScroll;
  sc.onscroll = () => { swellScroll = sc.scrollLeft; };
}
// ---------------- Marine activity ----------------
// Owner decision (Dec 15): placeholder numbers demonstrate the card where no live source is connected yet.
// Labeled Sample on screen (owner decision, Dec 19: no accurate live vessel source without an AIS relay). Active notices stay live (NWS).
// Explained in the info popover and in docs/explore-v14.md.
// Sample values and categories from the Marine Activity spec (Dec 19): ferries are a subset of vessels reported.
const MARINE_SAMPLE = { total: 18, ferries: 6, types: [['Ferries', 6], ['Tugs and towing vessels', 4], ['Cargo vessels', 3], ['Pleasure craft', 3], ['Other known vessels', 1], ['Unclassified', 1]] };
function marineHTML(p) {
  const marine = (S.alerts || []).filter(isMarineAlert); // same filter as the Marine notices view it opens
  const nState = S.alerts == null ? ['…', 'Marine notices loading'] : S.alerts === false ? ['—', 'Marine notices could not be loaded'] : [String(marine.length), `${marine.length} active marine notice${marine.length === 1 ? '' : 's'}, live from NWS`];
  return `<div class="ghead"><h2>Marine Activity</h2><button class="iconbtn" id="m-info" aria-label="About Marine Activity">${I.info}</button></div>
    <div class="mctx"><b>${esc(p.kind === 'place' && p.sub ? p.sub.split(' · ')[0] : p.name)}</b><span>Last 15 minutes</span></div>
    <div class="counts"><div><strong>${MARINE_SAMPLE.total}</strong><span>Vessels reported</span><span class="badge smp">Sample</span></div><div><strong>${MARINE_SAMPLE.ferries}</strong><span>Ferries</span><span class="badge smp">Sample</span></div>
      <button id="m-notices" aria-label="${nState[1]}. Open marine notices"><strong>${nState[0]}</strong><span>Active notices ›</span></button></div>
    <button class="linkrow" id="m-toggle" aria-expanded="false" aria-controls="m-types" style="border-top:0;padding:8px 0;min-height:44px"><span>View details</span>${svgSm(I.down, 16)}</button>
    <div id="m-types" hidden><table class="wtable mtypes" aria-label="Vessel types, sample numbers"><thead><tr><th scope="col" style="text-align:left">Vessel type</th><th scope="col" style="text-align:right">Reported</th></tr></thead><tbody>${MARINE_SAMPLE.types.map(([n, v]) => `<tr><td style="text-align:left">${n}</td><td style="text-align:right;font-weight:600">${v}</td></tr>`).join('')}<tr class="tot"><td style="text-align:left">Total</td><td style="text-align:right;font-weight:700">${MARINE_SAMPLE.types.reduce((a, [, v]) => a + v, 0)}</td></tr></tbody></table></div>
    <p class="note">Based on available AIS reports. Not all vessels are represented.</p>
    <p class="note"><span class="badge smp">Sample</span> Vessel numbers are sample values for testing, not live traffic, so no update time is shown. Active notices are live from NWS.</p>`;
}

// ---------------- Nearby & sources ----------------
function nearbyHTML(p) {
  const near = PLACES.map((x) => ({ x, d: nm(p, x) })).filter((o) => o.x.id !== p.id).sort((a, b) => a.d - b.d).slice(0, 4);
  return `<div class="ghead"><h2>Nearby launches & landings</h2></div>${near.map(({ x, d }) => `<button class="linkrow" data-place="${x.id}"><span><strong>${esc(x.name)}</strong><span class="sub">${placeTypeName(x)} · ${fmtDist(d)} straight line</span></span>${svgSm(I.chev, 18)}</button>`).join('')}`;
}
function sourcesHTML(p, st, nt, w, wv) {
  const li = [], sl = stationLines(p, st, nt);
  li.push(`<b>Current station:</b> ${sl.curSrc}`, `<b>Tide station:</b> ${sl.tideSrc}`);
  if (st) li.push(`Current: NOAA CO-OPS current predictions, ${esc(st.name)} (${st.id}), ${st.depth != null && (st.dt === 'B' || st.dt === 'S') ? `prediction depth ${Math.round(st.depth)} ft below ${st.dt === 'S' ? 'surface' : 'chart datum'}` : 'depth unavailable'}. ${st.type === 'H' ? 'Six-minute harmonic predictions.' : 'NOAA six-minute predictions where offered; otherwise estimated between published Slack and Max times by the method of NOAA Tidal Current Tables, Table 3.'}`);
  if (S.model) li.push(`Harbor model: NOAA NYOFS surface currents, about 300 × 392 m cells at 4.5 m depth, run issued ${esc(String(S.model.meta.issue).slice(0, 16).replace('T', ' '))} UTC.`);
  if (nt) li.push(`Tide Height: NOAA CO-OPS predictions, ${esc(nt.s.name)} (${nt.s.id}), MLLW.`);
  if (w) li.push(`Wind, weather, rain, visibility: NWS forecast grid ${esc(w.g.cell)}, updated ${timeLabel(Date.parse(w.g.updated))}.`);
  if (w && S.tempObs && S.day === 0) li.push(`Today's high and low: hours before the NWS forecast begins use air temperature measured at NWS ${esc(S.tempObs.name)} (${S.tempObs.id}), ${S.tempObs.dist.toFixed(1)} nmi away. Feels like is the NWS apparent temperature.`);
  if (w) li.push('Rain amounts: NWS forecasts rain for periods of several hours (often 6). Hourly amounts here are the period total shared evenly across its hours, so they are estimates; the day total adds them up. A dash means NWS gave no amount, which is not the same as no rain.');
  if (S.windObs && S.windObs.rows) {
    const o = S.windObs, who = o.kind === 'nws' ? `NWS ${o.name} (${o.id})` : `NOAA ${o.name}`, far = Number.isFinite(o.dist) ? `, ${o.dist.toFixed(1)} nmi from ${esc(S.ref.name)}` : '';
    li.push(`Wind before now (today): measured at ${esc(who)}${far}${o.latest ? ', last reading ' + timeLabel(o.latest.t) : ''}. Hourly averages; gusts are the strongest in each hour.${o.notReporting && o.notReporting.length ? ` Not reporting wind now: ${esc(o.notReporting.join(', '))}.` : ''}${o.forced ? ' (Test: NOAA stations skipped.)' : ''}`);
    li.push(`Hours or gusts the station did not measure use the NWS forecast for that hour. ${o.kind === 'nws' ? 'NWS reports a gust only when the wind varies 10 kt or more between peaks and lulls.' : ''}`.trim());
  }
  const mz = marineFor(p), ov = wavesFor(HARBOR_ENTRANCE);
  if (mz && mz.zone) li.push(`Waves here: NWS Coastal Waters Forecast for ${esc(mz.zone.name)} (${esc(mz.zone.id)}), issued ${timeLabel(Date.parse(mz.fc.updated))}, written by the NWS office in Upton, NY. One range covers the whole zone. Period and energy come from the forecast's wave detail when it gives one.`);
  else if (mz && !mz.zone) li.push(`Waves here: no NWS marine zone covers the water at ${esc(p.name)}.`);
  const wh = wavesFor(p);
  if (wh && wh.src === 'om') li.push(`Waves here (chart): Open-Meteo Marine API, best-match wave models (NOAA GFS-Wave, DWD, ECMWF and others), the nearest sea cell (${wh.at.lat.toFixed(3)}, ${wh.at.lon.toFixed(3)}), ${wh.at.dist.toFixed(1)} nmi ${card(wh.at.dir)}. Model values on a grid of several kilometres, so narrow waterways and sheltered shore are not resolved. Swell and wind waves are shown separately. Weather data by Open-Meteo.com (CC BY 4.0), free for non-commercial use.`);
  if (ov) li.push(`Outside the harbor: NWS gridded wave forecast at the harbor entrance (near buoy 44065), every 3 hours. Height is the significant wave height. Wave Energy (kJ) is 1.962 × height² (m) × period² (s), the convention Surf-Forecast uses; it is a deep-water figure.`);
  if (S.buoy) li.push(`Ocean swell at the harbor entrance: measured at NDBC buoy 44065 (New York Harbor Entrance, 15 nmi SE of Breezy Point), ${nm(S.ref, { lat: S.buoy.lat, lon: S.buoy.lon }).toFixed(0)} nmi from ${esc(S.ref.name)}, last reading ${timeLabel(S.buoy.t)}. Period is the dominant period. Ocean swell does not reach sheltered harbor waters in the same way.`);
  if (S.water) li.push(`Water temperature: NOAA ${esc(S.water.name)} (${S.water.id}), measured ${timeLabel(S.water.t)}.`);
  li.push('Slack, maximum Flood and maximum Ebb come from the NOAA current station; High and Low from the NOAA tide station, MLLW. Slack is never inferred from High or Low.');
  li.push('Between stations, arrows show the NOAA harbor model. Some station speeds are estimated between published events.');
  if (w) li.push('Wind is named by the direction it comes from. Rain (in) is the NWS amount per forecast period, spread evenly by hour; a dash means no forecast value, not zero.');
  li.push('Sunset and sunrise: calculated from the sun position.');
  li.push('Moon: calculated (Meeus, Astronomical Algorithms), about a minute from the U.S. Naval Observatory. Full and new moon bring the month\'s largest tides and strongest currents (spring tides), most of all when the moon is also closest to Earth.');
  // Data, Sources & Glossary (owner request, Dec 19): map key, sources and terms in one place; collapsed by default and
  // the safety line stays visible (owner decision, Dec 17). The map key moved here from the Layers panel.
  const place = (k, n) => `<span><span class="pmk place ${k}"><i></i></span>${n}</span>`;
  const key = `<div class="key" aria-label="Map key"><span>${arrowG}Flood</span><span class="kdown">${arrowG}Ebb</span><span>${slackBar}Slack</span><span>${SPATIAL_ICON}Spatial currents</span><span><span class="pmk data">${DATA_ICON}</span>Data station</span><span>${tideSquare}Tide station</span>${place('launch', 'Launch & Landing')}${place('landing', 'Shore Stop')}</div>`;
  const G = [
    ['Flood', 'Current flowing in from the sea, up the harbor and rivers.'], ['Ebb', 'Current flowing out toward the sea.'],
    ['Slack', 'The turn between Flood and Ebb, when the current is weakest. Slack before Flood and Slack before Ebb name which way it turns next.'],
    ['Max Flood, Max Ebb', 'The strongest predicted flow of the day in each direction.'],
    ['Spring tide', 'The larger tides and stronger currents around each full and new moon. Not about the season.'],
    ['Moon %', 'How much of the moon is lit. Waxing grows toward full; waning shrinks toward new.'],
    ['Tide Height', 'Water level above MLLW, the average of the lower low tides. High and Low are the turning points.'],
    ['Predicted', 'Calculated by NOAA from the tide cycle at a station. Wind and river flow can change the day itself.'],
    ['Forecast', 'An NWS or NOAA model estimate for an area, updated through the day.'],
    ['Measured', 'Observed at a station at the time shown.'], ['Estimate', 'Filled from a model or between published times, not measured or predicted directly.'],
    ['Area reading', 'Conditions for a point you tapped on the water, from the nearest sources, each named.'],
    ['Wind from', 'Wind is named by the direction it comes from. G13 kt is the strongest gust.'],
    ['Significant wave height', 'The average of the highest third of waves. Some waves are taller.'],
    ['Period', 'Seconds between wave crests. Longer periods carry more energy.'],
    ['Wave Energy (kJ)', 'The energy in one wavelength per metre of wave crest. It grows with height squared and period squared, so a long-period swell carries far more energy than a short chop of the same height. Same convention as Surf-Forecast.'],
    ['Warning, Watch, Advisory, Statement', 'NWS alert types. A Warning is the most serious, a Statement is information.'],
  ];
  return `<details class="srcacc" id="srcacc"><summary><h2>Data, Sources &amp; Glossary</h2><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>
    <h3 class="acch">Map key</h3>${key}
    <h3 class="acch">Sources</h3><ul class="srclist">${li.map((x) => `<li>${x}</li>`).join('')}</ul>
    <h3 class="acch">Glossary</h3><dl class="gloss">${G.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl></details><p class="note">Testing prototype. Conditions inform your decision; they do not say whether a trip is safe. Not for navigation.</p>`;
}

// ---------------- charts ----------------
const shortTime = (t) => timeLabel(t).replace(/\s?AM$/i, 'a').replace(/\s?PM$/i, 'p');
// current event dot: time at the dot, speed on the other side; Slack shows time only
const evDot = (e) => ({ t: e.t, v: e.v, color: e.ty === 'slack' ? 'var(--slack)' : e.ty === 'ebb' ? 'var(--ebb)' : 'var(--line)', up: e.ty === 'flood', time: shortTime(e.t), val: e.ty === 'slack' ? '' : Math.abs(e.v).toFixed(1), label: `${timeLabel(e.t)} ${e.ty}` });
const peakSummary = (ev) => { const fl = ev.filter((e) => e.ty === 'flood').sort((a, b) => b.v - a.v)[0], eb = ev.filter((e) => e.ty === 'ebb').sort((a, b) => a.v - b.v)[0]; return `<strong>${fl ? 'Max Flood ' + fl.v.toFixed(1) + ' kt' : ''}</strong><span>${eb ? 'Max Ebb ' + Math.abs(eb.v).toFixed(1) + ' kt at ' + timeLabel(eb.t) : ''}</span>`; };
function mountCharts(p, st, nt, w, wv, d0, d1) {
  placeSwellScroll(); placeScrollCues();
  const now = S.day === 0 ? Date.now() : null;
  // current
  const cc = $('#p-current .ch');
  if (cc && !st) cc.innerHTML = '<p class="note" role="status">' + (S.currentIndexFailed ? 'Current stations unavailable.' : S.cst ? 'No nearby current station.' : 'Loading current stations…') + '</p>';
  if (cc && st) {
    const pr = pred(st);
    if (pr && st.type === 'H' && pr.series.some((e) => e.t >= d0 && e.t <= d1)) {
      const pts = pr.series.filter((e) => e.t >= d0 - 6 * 60e3 && e.t <= d1 + 6 * 60e3);
      const mx = Math.max(1, Math.ceil(Math.max(...pts.map((e) => Math.abs(e.v)))));
      timeChart(cc, { t0: d0, t1: d1, yMin: -mx, yMax: mx, yStep: mx > 2 ? 1 : 0.5, yFmt: (v) => Math.abs(v), unit: 'kt', height: 180, nowT: now,
        topLabel: ['FLOOD', 'var(--line)'], botLabel: ['EBB', 'var(--ebb)'],
        lines: [{ pts, color: 'var(--line)', color2: 'var(--ebb)', split0: true, fill: true }],
        eventTimes: true, dots: pr.events.filter((e) => e.t >= d0 && e.t < d1).map(evDot),
        aria: 'Current through the day. Use arrow keys to inspect by hour.', initial: null,
        summary: () => { const fl = pr.events.filter((e) => e.t >= d0 && e.t < d1 && e.ty === 'flood').sort((a, b) => b.v - a.v)[0], eb = pr.events.filter((e) => e.t >= d0 && e.t < d1 && e.ty === 'ebb').sort((a, b) => a.v - b.v)[0]; return `<strong>${fl ? 'Max Flood ' + fl.v.toFixed(1) + ' kt' : ''}</strong><span>${eb ? 'Max Ebb ' + Math.abs(eb.v).toFixed(1) + ' kt at ' + timeLabel(eb.t) : ''}</span>`; },
        readout: (t) => { const c = currentAt(st, pr, t); if (!c) return { a: '—' }; return { v: c.type === 'ebb' ? -c.kt : c.kt, a: c.type === 'slack' ? slackName(pr.events, c.event) : `${c.type === 'flood' ? 'Flood' : 'Ebb'} ${c.kt.toFixed(1)} kt`, b: c.dir != null ? `toward ${card(c.dir)} ${deg3(c.dir)}` : '' }; } });
    } else if (pr && pr.events.some(e => e.t >= d0 && e.t < d1)) {
      const ev = pr.events.filter((e) => e.t >= d0 && e.t < d1);
      const mx = Math.max(1, Math.ceil(Math.max(1, ...ev.map((e) => Math.abs(e.v)))));
      timeChart(cc, { t0: d0, t1: d1, yMin: -mx, yMax: mx, yStep: mx > 2 ? 1 : 0.5, yFmt: (v) => Math.abs(v), unit: 'kt', height: 150, nowT: now, topLabel: ['FLOOD', 'var(--line)'], botLabel: ['EBB', 'var(--ebb)'],
        eventTimes: true, dots: ev.map((e) => ({ ...evDot(e), r: 4 })),
        snap: 60e3, readout: (t) => { const e = ev.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), ev[0]); return e ? { v: e.v, a: e.ty === 'slack' ? slackName(ev, e) : `Max ${e.ty === 'flood' ? 'Flood' : 'Ebb'} ${Math.abs(e.v).toFixed(1)} kt`, b: 'published event ' + timeLabel(e.t) } : { a: '—' }; },
        summary: () => peakSummary(ev) });
    } else { const ls = loadState('c', st.id, d0); cc.innerHTML = `<p class="note" role="status">${ls === 'error' || (!pr && S.net.noaa === 'error') ? 'NOAA current predictions could not be loaded.' : ls === 'ok' && pr ? 'No current predictions for this date.' : 'Loading NOAA current predictions…'}</p>`; }
    const ctx = $('#slack-ctx');
    if (ctx && pr) { const ref = S.day === 0 ? Date.now() : d0; const ns = pr.events.find((e) => e.ty === 'slack' && e.t > ref); ctx.innerHTML = ns ? `Next slack <button class="go" style="border:0;background:none;padding:0 2px;color:var(--label);text-decoration:underline;min-height:32px" data-event="${ns.t}">${timeLabel(ns.t)}${ns.t >= d1 ? ' ' + weekday(ns.t) : ''}</button>, ${(ns.t - ref) < HOUR ? Math.max(1, Math.round((ns.t - ref) / 6e4)) + ' min' : Math.round((ns.t - ref) / HOUR * 10) / 10 + ' hr'} from ${S.day === 0 ? 'now' : 'midnight'}. Tap to show it on the map.` : ''; }
  }
  // tide
  const tc = $('#p-tide .ch');
  if (tc && !nt) tc.innerHTML = '<p class="note" role="status">' + (S.tideIndexFailed ? 'Tide stations unavailable.' : S.tst ? 'No tide station available.' : 'Loading tide stations…') + '</p>';
  if (tc && nt) {
    const tp = tidePred(nt.s.id);
    if (tp) {
      const ser = tp.series.filter((e) => e.t >= d0 - 6 * 60e3 && e.t <= d1 + 6 * 60e3);
      const hl = tp.hilo.filter((e) => e.t >= d0 && e.t < d1);
      const pts = ser.length > 10 ? ser : (() => { const a = []; for (let t = d0; t <= d1; t += 15 * 60e3) { const v = tideAt(tp, t); if (v) a.push({ t, v: v.h }); } return a; })();
      const vals = [...pts.map((e) => e.v), ...hl.map((e) => e.v)], lo = Math.min(0, Math.floor(Math.min(...vals))), hi = Math.ceil(Math.max(...vals)) + 1;
      const ls = loadState('t', nt.s.id, d0);
      if (!pts.length && !hl.length) tc.innerHTML = `<p class="note" role="status">${ls === 'error' ? 'NOAA tide predictions could not be loaded.' : ls === 'ok' ? 'No tide predictions for this date.' : 'Loading NOAA tide predictions…'}</p>`;
      else timeChart(tc, { t0: d0, t1: d1, yMin: lo, yMax: hi, yStep: hi - lo > 6 ? 2 : 1, unit: 'ft', height: 170, nowT: now, lines: [{ pts, color: 'var(--line)', fill: true }],
        eventTimes: true, dots: hl.map((e) => ({ t: e.t, v: e.v, color: 'var(--line)', up: e.type === 'H', time: shortTime(e.t), val: e.v.toFixed(1), label: `${e.type === 'H' ? 'High' : 'Low'} ${e.v.toFixed(1)} ft ${timeLabel(e.t)}` })), aria: 'Tide Height through the day',
        summary: () => hl.length ? `<strong>${hl.map((e) => `${e.type === 'H' ? 'High' : 'Low'} ${e.v.toFixed(1)} ft ${timeLabel(e.t)}`).slice(0, 2).join(' · ')}</strong><span>${hl.length > 2 ? '+' + (hl.length - 2) + ' more in List' : ''}</span>` : '',
        readout: (t) => { const v = tideAt(tp, t); return v ? { v: v.h, a: `${v.h.toFixed(1)} ft`, b: v.rising ? 'rising' : 'falling' } : { a: '—' }; } });
    } else tc.innerHTML = `<p class="note">${S.net.noaa === 'error' ? 'NOAA tide predictions could not be loaded.' : 'Loading NOAA tide predictions…'}</p>`;
  }
  // Details charts show the whole selected day; on today the hours before NWS's forecast begins stay empty under the hatching
  // wind
  const wc = $('#ch-wind');
  if (wc && w) {
    const g = w.g, hrs = dayHrs();
    // Earlier hours of today: NWS does not forecast the past, so NOAA's observed wind (The Battery, else Robbins Reef) fills them
    const sp = windSplit(g, hrs, d0), firstF = Math.min(sp.cut, d1), obs = sp.obs;
    const obsAt = (t) => obs.find((o) => o.t === Math.floor(t / HOUR) * HOUR) || null, KT = 1.15078; // knots to mph (windV takes mph)
    const windAt = (t) => { if (t < firstF) { const o = obsAt(t); return o ? { v: windV(o.w), gu: windV(o.gu), dd: o.dir, est: o.estW, estG: o.estG } : null; }
      const v = valueAt(g.wind, t); return v == null ? null : { v: windV(v), gu: windV(valueAt(g.gust, t)), dd: valueAt(g.dir, t) }; };
    // Flowing curves: one point per NWS forecast period (runs of equal hourly values), so the curve passes through every
    // forecast value without the stepped look of hourly repeats (owner decision, Dec 17)
    const mids = (pts) => { const out = []; for (let i = 0; i < pts.length; ) { if (pts[i].v == null) { i++; continue; } let j = i; while (j + 1 < pts.length && pts[j + 1].v === pts[i].v) j++; out.push({ t: (pts[i].t + pts[j].t) / 2, v: pts[i].v }); i = j + 1; } return out; };
    const fh = hrs.filter((t) => t >= firstF);
    // One continuous line for the whole day (owner feedback, Dec 18: the chart broke at 12 PM and stopped before
    // midnight): observed hours, then the forecast periods; the line reaches the start and end of what it covers.
    const span = (key) => { const pts = fh.map((t) => ({ t, v: windV(valueAt(g[key], t)) })), m = mids(pts), real = pts.filter((x) => x.v != null);
      if (!m.length) return m;
      return [{ t: real[0].t, v: m[0].v }, ...m, { t: Math.min(d1, real[real.length - 1].t + HOUR), v: m[m.length - 1].v }]; };
    const ow = obs.map((o) => ({ t: o.t + HOUR / 2, v: windV(o.w) })), og = obs.map((o) => ({ t: o.t + HOUR / 2, v: windV(o.gu) }));
    const join = (o, f) => { if (!o.length) return f; const out = [{ t: Math.max(d0, o[0].t - HOUR / 2), v: o[0].v }, ...o]; return f.length ? [...out, ...f.slice(1)] : out; }; // observed runs straight into the forecast
    const ws = join(ow, span('wind')), gs = join(og, span('gust'));
    const lerp = (pts, t) => { for (let i = 1; i < pts.length; i++) if (pts[i].t >= t) { const a = pts[i - 1], b = pts[i]; return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t); } return pts.length ? pts[pts.length - 1].v : null; };
    const all = [...ws, ...gs, ...ow, ...og].map((x) => x.v ?? 0);
    const mx = Math.max(10, Math.ceil(Math.max(0, ...all) / 5) * 5);
    const w0 = d0; timeChart(wc, { t0: w0, t1: d1, yMin: 0, yMax: mx, yStep: mx > 25 ? 10 : 5, unit: windU(), height: 200, nowT: now, snap: HOUR,
      lines: [{ pts: ws, color: 'var(--line)', fill: true, width: 2.4, smooth: true }, { pts: gs, color: 'var(--gust)', dash: '4 3', width: 1.7, smooth: true }],
      summary: () => `<strong>${esc(wc.previousElementSibling.dataset.sum)}</strong><span>${esc(wc.previousElementSibling.dataset.gust)}</span>`,
      // bubble: time and value only, e.g. "5 kt SSW 210° G9 kt" (owner decisions, Dec 17 and 19)
      readout: (t) => { const x = windAt(t); if (!x) return { a: '—' }; const curve = lerp(ws, t);
        // gust in the G form (owner decision, Dec 19); fallback for an hour the station did not measure (NWS forecast)
        const gtx = x.gu != null && x.gu > x.v ? ` G${Math.round(Math.max(x.gu, x.v))} ${windU()}` : '';
        return { v: curve ?? x.v, a: `${Math.round(x.v)} ${windU()}${x.dd != null ? ' ' + card(x.dd) + ' ' + String(Math.round(x.dd)).padStart(3, '0') + '°' : ''}${gtx}` }; } });
    const svg = wc.querySelector('svg'), NS = 'http://www.w3.org/2000/svg';
    for (let t = Math.ceil(w0 / (3 * HOUR)) * 3 * HOUR; t < d1; t += 3 * HOUR) { const x0 = windAt(t), dd = x0 && x0.dd; if (dd == null) continue; const x = 28 + ((t - w0) / (d1 - w0)) * (344 - 38); const a = document.createElementNS(NS, 'path'); a.setAttribute('d', 'M-5 0H5M1 -4L5 0L1 4'); a.setAttribute('transform', `translate(${x} ${44 + 18}) rotate(${(dd + 90) % 360})`); a.setAttribute('fill', 'none'); a.setAttribute('stroke', 'var(--muted)'); a.setAttribute('stroke-width', '1.5'); a.setAttribute('stroke-linecap', 'round'); svg.append(a); }
    const latest = S.day === 0 && S.windObs?.latest;
    const row = latest && S.windObs.rows?.[S.windObs.rows.length - 1];
    const lt = row && Date.now() - latest.t < 2 * HOUR ? { ...row, dir: latest.dir ?? row.dir } : null;
    const fhrs = hrs.filter(h => h >= firstF && (S.day > 0 || h >= nowHr() + (lt ? HOUR : 0)) && valueAt(g.wind,h) != null);
    const lines = windSummary(lt, fhrs, g);
    const wl = wc.parentElement.querySelector('.wline'); if (wl) { wl.hidden = !lines.length; wl.innerHTML = lines.join('<span class="wsep"> · </span>'); }

  }
  const rc = $('#ch-rain');
  if (rc && w) {
    // One fixed scale every day: Light, Moderate and Heavy bands of equal height; chance moves under the time axis so the
    // bars are not read as percentages (owner decision, Dec 24). Tap label: "5 PM · 93%" over "Moderate", no rate.
    const g = w.g, hrs = dayHrs(), cap = rainBandPos;
    timeChart(rc, { t0: d0, t1: d1, yMin: 0, yMax: 3, yStep: 1, height: 150, nowT: now, snap: HOUR, padL: 58, bands: RAIN_BANDS,
      aria: 'Expected rain by hour, in light, moderate and heavy bands',
      bars: [{ pts: hrs.map((t) => ({ t, v: cap(valueAt(g.qpf, t)) })), color: 'var(--line)', opacity: 0.85 }],
      foot: hrs.filter((t) => (t - d0) % (3 * HOUR) === 0).map((t) => { const pp = valueAt(g.pop, t); return { t: t + HOUR / 2, text: pp == null ? '' : Math.round(pp) + '%' }; }),
      summary: () => '',
      readout: (t) => { const pp = valueAt(g.pop, t), q = valueAt(g.qpf, t), name = rainIntensity(q);
        return { v: cap(q), top: hourLabel(t) + (pp != null ? ' · ' + Math.round(pp) + '%' : ''), a: name ?? 'Not available', text: name ? `${name}${pp != null ? ', ' + Math.round(pp) + '% chance' : ''}` : 'rain not available' }; } });
  }
  const swc = $('#g-swell');
  if (swc) swc.querySelectorAll('[data-swi]').forEach((btn) => (btn.onclick = () => { swellSel = +btn.dataset.swi; swc.innerHTML = safe('Swell & Wave Energy', () => swellHTML(p, wavesFor(p), marineFor(p), wavesFor(HARBOR_ENTRANCE))); mountCharts(p, st, nt, w, wv, d0, d1); }));
  if (swc) swc.querySelectorAll('[data-swtab]').forEach((btn) => (btn.onclick = () => { if (swellTab === btn.dataset.swtab) return; swellTab = btn.dataset.swtab; swellSel = null; swellScroll = null; swc.innerHTML = safe('Swell & Wave Energy', () => swellHTML(p, wavesFor(p), marineFor(p), wavesFor(HARBOR_ENTRANCE))); mountCharts(p, st, nt, w, wv, d0, d1); swc.querySelector(`[data-swtab="${swellTab}"]`)?.focus(); }));
}

/** Scroll to a section after a dock shortcut. */
export function scrollToSection(k) {
  const id = k === 'current' ? '#p-current' : k === 'tide' ? '#p-tide' : '#g-weather';
  const el = $(id) || $('#g-tidal');
  if (!el) return;
  const panel = innerWidth >= 900 ? $('#sheet') : $('#exp');
  panel.scrollTop += sectionGap(el, panel);
}

function sectionGap(el, panel) {
  const sticky = $('.exp-head').offsetHeight + (panel.id === 'sheet' ? $('.sheet-acts').offsetHeight : 0);
  return el.getBoundingClientRect().top - panel.getBoundingClientRect().top - sticky - 8;
}
