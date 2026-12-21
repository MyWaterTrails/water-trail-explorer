// The dock: location header (Return to Reference lives on the map controls and the Expanded header, not here),
// the time row (live time label, desktop Play, date button, Now), a DeepZoom-style slider (today: now to 24 hours
// ahead with a midnight tick; other days: the whole day) in 15-minute steps, and the four readings.
import { S, set, loc, viewT, dayStart, pred, tidalOnly } from '../store.js';
import { currentReading, tideReading, wxReading } from '../reading.js';
import { slackName } from '../data/noaa.js';
import { I, wxIcon } from '../icons.js';
import { $, esc, timeLabel, dateLabel, card, clamp, HOUR, parts, wv, windU } from '../util.js';

let playTimer = null;
const dash = '—';

export const STEP = 15 * 60e3; // DeepZoom-style 15-minute steps
const EV_NAME = { slack: 'Slack', flood: 'Max Flood', ebb: 'Max Ebb' };
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export const dateShort = (t) => { const p = parts(t); return `${MONTHS[p.month - 1]} ${ordinal(p.day)}`; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function initDock(actions) {
  const d = $('#dock');
  d.innerHTML = `
  <div class="locrow"><div class="nm"><h1 id="loc-name"></h1><p id="loc-sub"></p></div></div>
  <div class="timerow"><output id="t-label" class="num" aria-live="polite"></output><span class="grow"></span>
    <button class="pill" id="play" aria-label="Play through the day">${I.play}</button>
    <button class="pill" id="t-date" aria-haspopup="dialog"><span></span></button>
    <button class="pill" id="t-now">Now</button></div>
  <div class="scrub" id="scrub"><div class="track"></div><div class="tick" aria-hidden="true" hidden></div><div class="thumb"></div>
    <input type="range" id="t-range" min="0" max="95" step="1" aria-label="Time of day"></div>
  <div class="readings partial-only" id="readings">
    <button class="reading" data-go="current"></button><button class="reading" data-go="wind"></button>
    <button class="reading" data-go="tide"></button><button class="reading" data-go="weather"></button></div>`;
  $('#t-now').onclick = () => { stopPlay(); set({ t: null, exact: false, day: 0 }); };
  $('#t-date').onclick = () => actions.openDate();
  $('#play').onclick = () => (playTimer ? stopPlay() : startPlay());
  for (const b of d.querySelectorAll('[data-go]')) b.onclick = () => actions.expandTo(b.dataset.go);
  const range = $('#t-range');
  range.addEventListener('input', () => { stopPlay(); toTime(sliderSpan().a + +range.value * STEP); });
  const scrub = $('#scrub');
  let drag = false;
  const at = (e) => { const r = scrub.getBoundingClientRect(), f = clamp((e.clientX - r.left) / r.width, 0, 1), w = sliderSpan(); toTime(w.a + f * (w.b - w.a)); };
  scrub.addEventListener('pointerdown', (e) => {
    drag = true; scrub.classList.add('drag'); scrub.setPointerCapture(e.pointerId); stopPlay(); at(e); e.preventDefault(); e.stopPropagation();
  });
  scrub.addEventListener('pointermove', (e) => { if (drag) at(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) scrub.addEventListener(n, () => { drag = false; scrub.classList.remove('drag'); });
}

/** The slider's span. Today: from now (far left) to 24 hours ahead, so an evening look still reaches tomorrow
 *  morning (owner decision, Dec 17, option B). Other days: midnight to midnight. */
export function sliderSpan() {
  if (S.day === 0) { const a = Math.floor(Date.now() / STEP) * STEP; return { a, b: a + 24 * HOUR, today: true }; }
  const a = dayStart(); return { a, b: dayStart(S.day + 1) - STEP, today: false };
}
/** Move to time t (raw ms), on the 15-minute step. (Owner decision, Dec 16: no event marks or snapping on the slider.)
 *  On today's slider the far left is Now. */
function toTime(raw) {
  const { a, b, today } = sliderSpan();
  const t = clamp(Math.round((raw - a) / STEP) * STEP + a, a, b);
  if (today && t <= a) { if (S.t != null || S.exact) set({ t: null, exact: false }); return; }
  if (t !== S.t || S.exact) set({ t, exact: false });
}
function startPlay() {
  $('#play').innerHTML = I.pause;
  playTimer = setInterval(() => { const { a, b } = sliderSpan(), cur = viewT(), next = (Math.floor((cur - a) / STEP) + 1) * STEP + a; if (next > b) return stopPlay(); set({ t: next, exact: false }); }, 250);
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
  // the date button follows the time shown, so it reads Dec 18th once today's slider passes midnight
  const shownDay = S.day === 0 && T >= dayStart(1) ? dayStart(1) : dayStart();
  $('#t-date span').textContent = dateShort(shownDay + 12 * HOUR);
  $('#t-date').setAttribute('aria-label', 'Choose date, ' + (S.day === 0 && shownDay === dayStart() ? 'today, ' : '') + dateLabel(shownDay + 12 * HOUR));
  // slider: today from now to 24 hours ahead, other days midnight to midnight; 15-minute steps
  const w = sliderSpan(), steps = Math.round((w.b - w.a) / STEP), range = $('#t-range');
  range.max = String(steps);
  const atNow = w.today && S.t == null; // Now is always the far left of today's slider
  const frac = atNow ? 0 : clamp((T - w.a) / (w.b - w.a), 0, 1);
  range.value = atNow ? 0 : Math.round(clamp((T - w.a) / STEP, 0, steps));
  range.setAttribute('aria-valuetext', `${dateLabel(T)} ${timeLabel(T)}${ex ? ', published ' + ex : ''}`);
  $('#scrub .thumb').style.left = frac * 100 + '%';
  const tick = $('#scrub .tick'), mid = dayStart(1);
  tick.hidden = !w.today; if (w.today) tick.style.left = clamp((mid - w.a) / (w.b - w.a), 0, 1) * 100 + '%';
  renderReadings(T);
}

function renderReadings(T) {
  const cr = currentReading(T), tr = tideReading(T), wr = wxReading(T), far = tidalOnly();
  const put = (k, label, icon, v, c) => { const b = $(`#readings [data-go=${k}]`); const html = `<span class="lb">${icon}${label}</span><span class="v">${v}</span><span class="c">${c}</span>`; if (b.innerHTML !== html) b.innerHTML = html; b.setAttribute('aria-label', `${label} ${b.querySelector('.v').textContent}, ${b.querySelector('.c').textContent}. Open details`); };
  // Current
  const c = cr.primary;
  if (c) {
    const sp = (c.kt < 0.05 ? '&lt;0.1' : c.kt.toFixed(1));
    const ph = c.type === 'slack' ? slackName(cr.pred && cr.pred.events, c.event).replace(/^Slack/, '<b>Slack</b>') : c.type ? `<b>${c.type === 'flood' ? 'Flood' : 'Ebb'}</b> · ${card(c.dir)}` : `Toward ${card(c.dir)} · harbor model`;
    put('current', 'Current', I.current, c.type === 'slack' ? '0 <small>kt</small>' : `${c.estimated ? '≈ ' : ''}${sp} <small>kt</small>`, ph);
  } else put('current', 'Current', I.current, dash, cr.loading ? 'Loading' : 'No prediction');
  // Wind
  if (far) put('wind', 'Wind', I.wind, dash, 'Forecast to 7 days');
  else if (wr.wind != null) put('wind', 'Wind', I.wind, `${Math.round(wv(wr.wind))} <small>${windU()}</small>`, `<span class="wdir"><svg viewBox="0 0 24 24" style="transform:rotate(${(wr.dir + 180) % 360}deg)" aria-hidden="true"><path d="M12 20V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>${card(wr.dir)}</span>${wr.gust != null && wr.gust > wr.wind + 1 ? ` · G${Math.round(wv(wr.gust))}` : ''}`);
  else put('wind', 'Wind', I.wind, dash, wr.loading ? 'Loading' : 'No forecast');
  // Tide Height
  if (tr.v) put('tide', 'Tide Height', I.tide, `${tr.v.estimated ? '≈ ' : ''}${tr.v.h.toFixed(1)} <small>ft</small>`, tr.v.rising ? 'Rising' : 'Falling');
  else put('tide', 'Tide Height', I.tide, dash, tr.loading ? 'Loading' : 'No prediction');
  // Weather
  if (far) put('weather', 'Weather', I.weather, dash, 'Forecast to 7 days');
  else if (wr.temp != null) put('weather', 'Weather', wxIcon(wr.text, wr.day).replace('class="i"', 'class="i" style="width:14px;height:14px"'), `${Math.round(wr.temp)}° <small>F</small>`, esc(wr.text || (wr.pop != null ? `Rain ${Math.round(wr.pop)}%` : '')));
  else put('weather', 'Weather', I.weather, dash, wr.loading ? 'Loading' : 'No forecast');
}
