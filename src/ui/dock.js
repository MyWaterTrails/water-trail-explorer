// The dock: location header (Return to Reference lives on the map controls and the Expanded header, not here),
// the time row (live time label, desktop Play, date button, Now), a DeepZoom-style slider over the whole selected day
// in 15-minute steps with published Slack, Max Flood and Max Ebb marks, and the four readings.
import { S, set, loc, viewT, dayStart, primaryStation, pred, tidalOnly } from '../store.js';
import { currentReading, tideReading, wxReading } from '../reading.js';
import { slackName } from '../data/noaa.js';
import { I, wxIcon } from '../icons.js';
import { $, esc, timeLabel, dateLabel, card, clamp, HOUR, parts, wv, windU } from '../util.js';

let playTimer = null;
const dash = '—';

export const STEP = 15 * 60e3; // DeepZoom-style 15-minute steps
const SNAP = 7.5 * 60e3; // a published event within half a step wins over the step time
const EV_NAME = { slack: 'Slack', flood: 'Max Flood', ebb: 'Max Ebb' };
const EV_SHORT = { slack: 'Slack', flood: 'Flood', ebb: 'Ebb' };
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export const dateShort = (t) => { const p = parts(t); return `${MONTHS[p.month - 1]} ${ordinal(p.day)}`; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Published current events (Slack, Max Flood, Max Ebb) of the primary station within the selected day. */
function dayEvents() {
  const st = primaryStation(loc()), pr = st && pred(st);
  if (!pr) return { st, pr, evs: [] };
  const a = dayStart(), b = dayStart(S.day + 1);
  return { st, pr, evs: pr.events.filter((e) => e.t >= a && e.t < b) };
}

export function initDock(actions) {
  const d = $('#dock');
  d.innerHTML = `
  <div class="locrow"><div class="nm"><h1 id="loc-name"></h1><p id="loc-sub"></p></div></div>
  <div class="timerow"><output id="t-label" class="num" aria-live="polite"></output><span class="grow"></span>
    <button class="pill" id="play" aria-label="Play through the day">${I.play}</button>
    <button class="pill" id="t-date" aria-haspopup="dialog"><span></span></button>
    <button class="pill" id="t-now">Now</button></div>
  <div class="scrub" id="scrub"><div class="track"></div><div class="evs"></div><div class="thumb"></div>
    <input type="range" id="t-range" min="0" max="95" step="1" aria-label="Time of day"></div>
  <div class="evlabels" id="evlabels" aria-hidden="true"></div>
  <div class="readings partial-only" id="readings">
    <button class="reading" data-go="current"></button><button class="reading" data-go="wind"></button>
    <button class="reading" data-go="tide"></button><button class="reading" data-go="weather"></button></div>`;
  $('#t-now').onclick = () => { stopPlay(); set({ t: null, exact: false, day: 0 }); };
  $('#t-date').onclick = () => actions.openDate();
  $('#play').onclick = () => (playTimer ? stopPlay() : startPlay());
  for (const b of d.querySelectorAll('[data-go]')) b.onclick = () => actions.expandTo(b.dataset.go);
  const range = $('#t-range');
  range.addEventListener('input', () => { stopPlay(); toTime(dayStart() + +range.value * STEP, false); });
  const scrub = $('#scrub');
  let drag = false;
  const at = (e) => { const r = scrub.getBoundingClientRect(), f = clamp((e.clientX - r.left) / r.width, 0, 1); toTime(dayStart() + f * (dayStart(S.day + 1) - dayStart()), true); };
  scrub.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ev')) return; // a mark is an explicit event inspection
    drag = true; scrub.classList.add('drag'); scrub.setPointerCapture(e.pointerId); stopPlay(); at(e); e.preventDefault(); e.stopPropagation();
  });
  scrub.addEventListener('pointermove', (e) => { if (drag) at(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) scrub.addEventListener(n, () => { drag = false; scrub.classList.remove('drag'); });
  scrub.addEventListener('click', (e) => { const b = e.target.closest('.ev'); if (b) actions.inspectEvent(+b.dataset.t); });
}

/** Move to time t (raw ms). Snaps to a published Slack, Max Flood or Max Ebb within half a step, else to the 15-minute step. */
function toTime(raw, snap) {
  const a = dayStart(), b = dayStart(S.day + 1) - STEP;
  let t = clamp(Math.round((raw - a) / STEP) * STEP + a, a, b), exact = false;
  if (snap) { const e = dayEvents().evs.filter((x) => Math.abs(x.t - raw) <= SNAP).sort((x, y) => Math.abs(x.t - raw) - Math.abs(y.t - raw))[0]; if (e) { t = e.t; exact = e.ty; } }
  if (t !== S.t || exact !== S.exact) set({ t, exact });
}
function startPlay() {
  $('#play').innerHTML = I.pause;
  playTimer = setInterval(() => { const a = dayStart(), cur = viewT(), next = (Math.floor((cur - a) / STEP) + 1) * STEP + a; if (next >= dayStart(S.day + 1)) return stopPlay(); set({ t: next, exact: false }); }, 250);
}
function stopPlay() { clearInterval(playTimer); playTimer = null; const p = $('#play'); if (p) p.innerHTML = I.play; }

export function renderDock() {
  const p = loc(), T = viewT();
  $('#loc-name').textContent = p.name; $('#loc-sub').textContent = p.sub || '';
  // time row: live time label, date button, Now
  const now = S.t == null && S.day === 0, ex = S.exact && EV_NAME[S.exact];
  $('#t-label').textContent = (ex ? ex + ' ' : '') + timeLabel(T);
  $('#t-label').setAttribute('aria-label', (now ? 'Now, ' : ex ? 'Published ' + ex + ', ' : 'Showing ') + timeLabel(T));
  $('#t-now').setAttribute('aria-pressed', String(now)); $('#t-now').setAttribute('aria-label', now ? 'Showing now' : 'Return to now');
  $('#t-date span').textContent = dateShort(dayStart() + 12 * HOUR);
  $('#t-date').setAttribute('aria-label', 'Choose date, ' + (S.day === 0 ? 'today, ' : '') + dateLabel(dayStart() + 12 * HOUR));
  // slider: whole selected day, 15-minute steps
  const a = dayStart(), span = dayStart(S.day + 1) - a, range = $('#t-range');
  const frac = clamp((T - a) / span, 0, 1);
  range.value = Math.round(clamp((T - a) / STEP, 0, 95));
  range.setAttribute('aria-valuetext', `${dateLabel(a + 12 * HOUR)} ${timeLabel(T)}${ex ? ', published ' + ex : ''}`);
  $('#scrub .thumb').style.left = frac * 100 + '%';
  // published Slack, Max Flood and Max Ebb marks with short labels
  const { st, pr, evs } = dayEvents();
  const name = (e) => (e.ty === 'slack' ? slackName(pr.events, e) : EV_NAME[e.ty]);
  const html = evs.map((e) => `<button class="ev ${e.ty}" data-t="${e.t}" style="left:${((e.t - a) / span) * 100}%" aria-label="Show published ${name(e)} at ${timeLabel(e.t)}, ${esc(st.name)}"><i></i></button>`).join('');
  const box = $('#scrub .evs'); if (box.innerHTML !== html) box.innerHTML = html;
  const w = $('#scrub').clientWidth || 340; let last = -1e9;
  const lab = evs.map((e) => { const x = ((e.t - a) / span) * w; const txt = EV_SHORT[e.ty], need = txt.length * 6 + 8; if (x - last < need) return ''; last = x; return `<span class="${e.ty}" style="left:${(x / w) * 100}%">${txt}</span>`; }).join('');
  const lb = $('#evlabels'); if (lb.innerHTML !== lab) lb.innerHTML = lab;
  renderReadings(T);
}

function renderReadings(T) {
  const cr = currentReading(T), tr = tideReading(T), wr = wxReading(T), far = tidalOnly();
  const put = (k, label, icon, v, c) => { const b = $(`#readings [data-go=${k}]`); const html = `<span class="lb">${icon}${label}</span><span class="v">${v}</span><span class="c">${c}</span>`; if (b.innerHTML !== html) b.innerHTML = html; b.setAttribute('aria-label', `${label} ${b.querySelector('.v').textContent}, ${b.querySelector('.c').textContent}. Open details`); };
  // Current
  const c = cr.primary;
  if (c) {
    const sp = (c.kt < 0.05 ? '&lt;0.1' : c.kt.toFixed(1));
    const ph = c.type === 'slack' ? slackName(cr.pred && cr.pred.events, c.event).replace(/^Slack/, '<b>Slack</b>') : c.type ? `<b>${c.type === 'flood' ? 'Flood' : 'Ebb'}</b> · ${card(c.dir)}` : `Toward ${card(c.dir)} · model`;
    put('current', 'Current', I.current, c.type === 'slack' ? '0 <small>kt</small>' : `${c.estimated ? '≈ ' : ''}${sp} <small>kt</small>`, ph);
  } else put('current', 'Current', I.current, dash, cr.loading ? 'Loading' : cr.station && cr.station.type === 'S' ? 'Event times only' : 'No prediction');
  // Wind
  if (far) put('wind', 'Wind', I.wind, dash, 'Forecast to 7 days');
  else if (wr.wind != null) put('wind', 'Wind', I.wind, `${Math.round(wv(wr.wind))} <small>${windU()}</small>`, `From ${card(wr.dir)}${wr.gust != null && wr.gust > wr.wind + 1 ? ` · G${Math.round(wv(wr.gust))}` : ''}`);
  else put('wind', 'Wind', I.wind, dash, wr.loading ? 'Loading' : 'No forecast');
  // Tide Height
  if (tr.v) put('tide', 'Tide Height', I.tide, `${tr.v.estimated ? '≈ ' : ''}${tr.v.h.toFixed(1)} <small>ft</small>`, tr.v.rising ? 'Rising' : 'Falling');
  else put('tide', 'Tide Height', I.tide, dash, tr.loading ? 'Loading' : 'No prediction');
  // Weather
  if (far) put('weather', 'Weather', I.weather, dash, 'Forecast to 7 days');
  else if (wr.temp != null) put('weather', 'Weather', wxIcon(wr.text, wr.day).replace('class="i"', 'class="i" style="width:14px;height:14px"'), `${Math.round(wr.temp)}° <small>F</small>`, esc(wr.text || (wr.pop != null ? `Rain ${Math.round(wr.pop)}%` : '')));
  else put('weather', 'Weather', I.weather, dash, wr.loading ? 'Loading' : 'No forecast');
}
